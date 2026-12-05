/**
 * Online play. The host runs the normal game store and broadcasts its state over
 * one room channel; guests mirror that state and send intents. No backend state.
 */
import { defineStore } from 'pinia'
import { ref, computed, shallowRef, watch } from 'vue'
import type { Dart, Game, TurnOutcome } from '~/core/game/types'
import { applyTurn } from '~/core/game/reducer'
import { isValidDartScore, calculateDartValue, getDartSegment } from '~/core/game/validation'
import type { Player } from '~/types/player'
import type { Intent, RoomConfig, RoomConfigPatch, RoomPhase, RoomState } from '~/types/online'
import { DEFAULT_ROOM_CONFIG, MAX_ROOM_PLAYERS } from '~/types/online'
import { createBotPlayer } from '~/types/bot'
import { createRoomChannel, type PresenceMeta, type RoomChannel } from '~/composables/useRoomChannel'
import { useSupabase } from '~/composables/useSupabase'
import { useGameStore } from '~/stores/game'
import { useIndexedDB } from '~/composables/useIndexedDB'
import { buildMatch } from '~/utils/match'
import { generateRoomCode } from '~/utils/roomCode'

const toPlain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const metaFor = (player: Player, role: PresenceMeta['role']): PresenceMeta => ({
  playerId: player.id,
  name: player.name,
  ...(player.avatar ? { avatar: player.avatar } : {}),
  role,
})

/** A game-store compatible Player for a remote human (only id/name/avatar are used). */
const playerFromMeta = (meta: PresenceMeta): Player => ({
  id: meta.playerId,
  name: meta.name,
  avatar: meta.avatar,
  createdAt: new Date(),
  updatedAt: new Date(),
  stats: { gamesPlayed: 0, gamesWon: 0, totalDarts: 0, totalScore: 0, averageScore: 0, highestCheckout: 0, checkoutPercentage: 0 },
})

export const useOnlineStore = defineStore('online', () => {
  const gameStore = useGameStore()

  const room = shallowRef<RoomChannel | null>(null)
  const role = ref<PresenceMeta['role'] | null>(null)
  const code = ref<string | null>(null)
  const me = ref<PresenceMeta | null>(null)
  const phase = ref<RoomPhase>('lobby')
  const config = ref<RoomConfig>(toPlain(DEFAULT_ROOM_CONFIG))
  /** Outcome of a turn a guest submitted (host side), for toasts/sounds. */
  const lastRemoteOutcome = ref<TurnOutcome | null>(null)

  const status = computed(() => room.value?.status.value ?? 'idle')
  const presence = computed(() => room.value?.presence.value ?? [])
  const hostPresent = computed(() => presence.value.some(p => p.role === 'host'))
  const isConfigured = computed(() => useSupabase().isConfigured)

  /** Humans in seat order: host first, then guests as they appear in the presence list. */
  const humans = computed<PresenceMeta[]>(() => {
    const host = presence.value.find(p => p.role === 'host') ?? (me.value?.role === 'host' ? me.value : null)
    const guests = presence.value.filter(p => p.role === 'guest' && p.playerId !== host?.playerId)
    return host ? [host, ...guests] : guests
  })
  const seatsFree = computed(() => Math.max(0, MAX_ROOM_PLAYERS - humans.value.length - config.value.bots.length))

  // ---- room lifecycle ------------------------------------------------------
  let stopBroadcasting: (() => void) | null = null

  const closeRoom = async (): Promise<void> => {
    stopBroadcasting?.()
    stopBroadcasting = null
    const ch = room.value
    room.value = null
    role.value = null
    code.value = null
    me.value = null
    if (ch) await ch.leave()
  }

  const openRoom = async (roomCode: string, meta: PresenceMeta): Promise<RoomChannel> => {
    await closeRoom()
    const ch = createRoomChannel(useSupabase().getClient(), roomCode)
    room.value = ch
    code.value = roomCode
    me.value = meta
    role.value = meta.role
    return ch
  }

  // ---- host ----------------------------------------------------------------
  const currentState = (): RoomState => ({
    phase: phase.value,
    config: toPlain(config.value),
    game: phase.value !== 'lobby' && gameStore.currentGame ? toPlain(gameStore.currentGame) : null,
    pendingDarts: phase.value !== 'lobby' ? toPlain(gameStore.pendingDarts) : [],
  })

  const broadcastState = async (): Promise<void> => {
    await room.value?.send('state', currentState())
  }

  /** Mirror every game-store change to the room while the game runs. */
  const bindToGameStore = () => {
    stopBroadcasting?.()
    stopBroadcasting = watch(
      [() => gameStore.currentGame, () => gameStore.pendingDarts],
      () => {
        if (gameStore.currentGame?.status === 'completed') phase.value = 'completed'
        void broadcastState()
      },
      { deep: true },
    )
  }

  /** Rebuild a dart from the wire: only score and multiplier are trusted. */
  const sanitizeDart = (raw: unknown): Dart | null => {
    if (!raw || typeof raw !== 'object') return null
    const { score, multiplier } = raw as { score?: unknown; multiplier?: unknown }
    if (typeof score !== 'number' || (multiplier !== 1 && multiplier !== 2 && multiplier !== 3)) return null
    if (!isValidDartScore(score, multiplier)) return null
    return { score, multiplier, totalValue: calculateDartValue(score, multiplier), segment: getDartSegment(score, multiplier) }
  }

  const parseIntent = (raw: unknown): Intent | null => {
    if (!raw || typeof raw !== 'object') return null
    const { from, type, dart } = raw as { from?: unknown; type?: unknown; dart?: unknown }
    if (typeof from !== 'string') return null
    if (type === 'submit' || type === 'undo') return { from, type }
    if (type === 'dart') {
      const clean = sanitizeDart(dart)
      return clean ? { from, type, dart: clean } : null
    }
    return null
  }

  const handleIntent = async (intent: Intent): Promise<void> => {
    if (role.value !== 'host' || phase.value !== 'active') return
    const game = gameStore.currentGame
    const current = gameStore.currentPlayer
    if (!game || !current || current.isBot) return

    switch (intent.type) {
      case 'dart':
        if (intent.from === current.playerId) gameStore.addDart(intent.dart)
        return
      case 'submit':
        if (intent.from === current.playerId) {
          const outcome = await gameStore.submitTurn()
          if (outcome) lastRemoteOutcome.value = outcome
        }
        return
      case 'undo': {
        if (gameStore.pendingDarts.length > 0) {
          if (intent.from === current.playerId) gameStore.removeLastPendingDart()
          return
        }
        // Like the local Delete button: take the last turn back and hand its darts
        // (minus the last one) to the thrower as pending, so only one dart is re-entered.
        const last = game.turns[game.turns.length - 1]
        if (last && intent.from === last.playerId) await gameStore.undoLastDart()
      }
    }
  }

  const attachHostHandlers = (ch: RoomChannel) => {
    ch.on('intent', (payload) => {
      const intent = parseIntent(payload)
      if (intent) void handleIntent(intent)
    })
    ch.on('sync', () => void broadcastState())
    ch.onConnected(() => void broadcastState())
  }

  /** Open a new lobby. Returns the room code. */
  const createRoom = async (player: Player, initial: RoomConfigPatch = {}): Promise<string> => {
    const roomCode = generateRoomCode()
    phase.value = 'lobby'
    config.value = toPlain(DEFAULT_ROOM_CONFIG)
    applyConfigPatch(initial)
    lastRemoteOutcome.value = null
    const ch = await openRoom(roomCode, metaFor(player, 'host'))
    attachHostHandlers(ch)
    await ch.join(me.value!)
    return roomCode
  }

  /** Host reloaded the game page: rejoin the room of the game that is in the game store. */
  const rehost = async (roomCode: string, player: Player): Promise<void> => {
    const ch = await openRoom(roomCode, metaFor(player, 'host'))
    attachHostHandlers(ch)
    phase.value = gameStore.currentGame?.status === 'completed' ? 'completed' : 'active'
    bindToGameStore()
    await ch.join(me.value!)
  }

  const applyConfigPatch = (patch: RoomConfigPatch): void => {
    config.value = {
      ...config.value,
      ...toPlain(patch),
      settings: { ...config.value.settings, ...(patch.settings ?? {}) },
    }
  }

  const updateConfig = (patch: RoomConfigPatch): void => {
    applyConfigPatch(patch)
    void broadcastState()
  }

  /** Create the game from the lobby (host only). */
  const start = async (): Promise<Game> => {
    if (role.value !== 'host' || !me.value || !code.value) throw new Error('Nur der Host kann starten')
    const players = [
      ...humans.value.map(playerFromMeta),
      ...config.value.bots.map(createBotPlayer),
    ]
    if (players.length < 2) throw new Error('Mindestens zwei Spieler nötig')
    const game = await gameStore.createGame(config.value.mode, players, config.value.settings, {
      code: code.value,
      hostPlayerId: me.value.playerId,
    })
    phase.value = 'active'
    bindToGameStore()
    await broadcastState()
    return game
  }

  // ---- guest ---------------------------------------------------------------
  const { put } = useIndexedDB()
  /** The host's game as last broadcast. */
  const mirrorGame = ref<Game | null>(null)
  /** Pending darts as last broadcast, plus the guest's own taps until the host echoes them. */
  const guestPending = ref<Dart[]>([])
  /** Outcome of the one turn that was appended by the latest `state` (null otherwise). */
  const lastMirrorOutcome = ref<TurnOutcome | null>(null)
  let savedMatchId: string | null = null

  const mirrorCurrentPlayer = computed(() => {
    const game = mirrorGame.value
    return game ? game.players[game.currentPlayerIndex] ?? null : null
  })
  const isMyTurn = computed(
    () => mirrorGame.value?.status === 'active' && !!me.value && mirrorCurrentPlayer.value?.playerId === me.value.playerId,
  )

  /** Outcome of the newly appended turn, if `next` is `prev` plus exactly one turn. */
  const deriveOutcome = (prev: Game | null, next: Game | null): TurnOutcome | null => {
    if (!prev || !next || prev.id !== next.id || next.turns.length !== prev.turns.length + 1) return null
    const turn = next.turns[next.turns.length - 1]!
    if (turn.playerId !== prev.players[prev.currentPlayerIndex]?.playerId) return null
    try {
      return applyTurn(prev, turn.darts, { now: turn.timestamp, id: () => turn.id }).outcome
    } catch {
      return null
    }
  }

  const sameDart = (a: Dart, b: Dart) => a.score === b.score && a.multiplier === b.multiplier
  const isStrictPrefix = (shorter: Dart[], longer: Dart[]) =>
    shorter.length < longer.length && shorter.every((dart, i) => sameDart(dart, longer[i]!))

  /** When the guest last tapped a dart; echoes older than this window no longer protect local taps. */
  let lastTapAt = 0
  const TAP_ECHO_WINDOW_MS = 1500

  /**
   * Echoes of my own taps can arrive after I already tapped again. Such an echo
   * is a strict prefix of what I have locally and must not shrink it, otherwise a
   * fast third dart never completes the turn. The protection only lasts a short
   * window after my last tap, so a host that really cleared my darts wins soon.
   */
  const reconcilePending = (prev: Game | null, state: RoomState): Dart[] => {
    const echo = state.pendingDarts
    const local = guestPending.value
    const game = state.game
    const sameTurn = !!prev && !!game && prev.id === game.id && prev.turns.length === game.turns.length
    const stillMe = !!game && !!me.value && game.players[game.currentPlayerIndex]?.playerId === me.value.playerId
    const recentlyTapped = Date.now() - lastTapAt < TAP_ECHO_WINDOW_MS
    return sameTurn && stillMe && recentlyTapped && isStrictPrefix(echo, local) ? local : echo
  }

  const applyState = (state: RoomState): void => {
    const prev = mirrorGame.value
    phase.value = state.phase
    config.value = state.config
    guestPending.value = reconcilePending(prev, state)
    mirrorGame.value = state.game
    lastMirrorOutcome.value = deriveOutcome(prev, state.game)

    const game = state.game
    if (state.phase === 'completed' && game?.status === 'completed' && savedMatchId !== game.id) {
      savedMatchId = game.id
      void put('matches', buildMatch(game)).catch((e: unknown) => console.error('Failed to save online match', e))
    }
  }

  /** Join an existing room as guest. Check `hostPresent`/`status` afterwards. */
  const join = async (roomCode: string, player: Player): Promise<void> => {
    const ch = await openRoom(roomCode, metaFor(player, 'guest'))
    phase.value = 'lobby'
    mirrorGame.value = null
    guestPending.value = []
    lastMirrorOutcome.value = null
    savedMatchId = null
    ch.on('state', payload => applyState(payload as RoomState))
    ch.onConnected(() => void ch.send('sync', { from: player.id }))
    await ch.join(me.value!)
  }

  const sendIntent = (intent: Intent) => void room.value?.send('intent', intent)

  const sendDart = (dart: Dart): void => {
    if (!me.value) return
    lastTapAt = Date.now()
    guestPending.value.push({ ...dart })
    sendIntent({ from: me.value.playerId, type: 'dart', dart })
  }

  const sendSubmit = (): void => {
    if (me.value) sendIntent({ from: me.value.playerId, type: 'submit' })
  }

  const sendUndo = (): void => {
    if (!me.value) return
    guestPending.value.pop()
    sendIntent({ from: me.value.playerId, type: 'undo' })
  }

  /** Guest leaves the room (the match keeps running for the others). */
  const leave = async (): Promise<void> => {
    await closeRoom()
    mirrorGame.value = null
    guestPending.value = []
    lastMirrorOutcome.value = null
  }

  /** Host ends the match for everyone. The caller abandons the local game afterwards. */
  const abandon = async (): Promise<void> => {
    phase.value = 'abandoned'
    await broadcastState()
    await closeRoom()
  }

  return {
    // state
    role,
    code,
    me,
    phase,
    config,
    lastRemoteOutcome,
    // computed
    status,
    presence,
    hostPresent,
    humans,
    seatsFree,
    isConfigured,
    // host actions
    createRoom,
    rehost,
    updateConfig,
    start,
    abandon,
    closeRoom,
    // guest state and actions
    mirrorGame,
    mirrorCurrentPlayer,
    guestPending,
    lastMirrorOutcome,
    isMyTurn,
    join,
    sendDart,
    sendSubmit,
    sendUndo,
    leave,
  }
})
