/**
 * Online play. The host runs the normal game store and broadcasts its state over
 * one room channel; guests mirror that state and send intents. No backend state.
 */
import { defineStore } from 'pinia'
import { ref, computed, shallowRef, watch } from 'vue'
import type { Game, TurnOutcome } from '~/core/game/types'
import type { Player } from '~/types/player'
import type { Intent, RoomConfig, RoomConfigPatch, RoomPhase, RoomState } from '~/types/online'
import { DEFAULT_ROOM_CONFIG, MAX_ROOM_PLAYERS } from '~/types/online'
import { createBotPlayer } from '~/types/bot'
import { createRoomChannel, type PresenceMeta, type RoomChannel } from '~/composables/useRoomChannel'
import { useSupabase } from '~/composables/useSupabase'
import { useGameStore } from '~/stores/game'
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
    game: gameStore.currentGame ? toPlain(gameStore.currentGame) : null,
    pendingDarts: toPlain(gameStore.pendingDarts),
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
        const last = game.turns[game.turns.length - 1]
        if (last && intent.from === last.playerId) await gameStore.undoLastTurn()
      }
    }
  }

  const attachHostHandlers = (ch: RoomChannel) => {
    ch.on('intent', payload => void handleIntent(payload as Intent))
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
  }
})
