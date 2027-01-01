import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Game, GameMode, GameSettings, Dart, Turn, TurnOutcome, OnlineInfo } from '~/core/game/types'
import {
  createGame as buildGame,
  applyTurn,
  undoLastTurn as reduceUndoTurn,
  undoLastDart as reduceUndoDart,
  replay,
} from '~/core/game/reducer'
import type { Player } from '~/types/player'
import { isBotPlayerId, getBotDifficultyFromId } from '~/types/bot'
import { useIndexedDB } from '~/composables/useIndexedDB'
import { buildMatch } from '~/utils/match'
import { isTurnComplete, lastTurnsInLeg } from '~/core/game/display'
import { toEpochMs } from '~/utils/time'
import { DARTS_PER_TURN } from '~/utils/constants'
import { replaceDart } from '~/core/vision/turn'
import { MISS } from '~/core/vision/board'

/** Strip Vue reactivity and guarantee a JSON-safe plain object. */
const toPlain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/** Bring a record from IndexedDB (possibly written by an older app version) into the current shape. */
const normalizeGame = (raw: Game): Game => {
  const game = toPlain(raw) as Game & { settings: Partial<GameSettings> }
  return {
    ...game,
    startedAt: toEpochMs(raw.startedAt),
    completedAt: raw.completedAt === undefined ? undefined : toEpochMs(raw.completedAt),
    startingPlayerIndex: game.startingPlayerIndex ?? 0,
    settings: {
      doubleIn: game.settings.doubleIn ?? false,
      doubleOut: game.settings.doubleOut ?? true,
      sets: game.settings.sets || 1,
      legs: game.settings.legs || 1,
    },
    players: game.players.map(p => ({ ...p, pointsScored: p.pointsScored ?? 0 })),
    turns: game.turns.map((t, i) => ({ ...t, timestamp: toEpochMs(raw.turns[i]?.timestamp) })),
  }
}

export const useGameStore = defineStore('game', () => {
  const currentGame = ref<Game | null>(null)
  const pendingDarts = ref<Dart[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  const isSubmitting = ref(false)

  const { put, get, remove, archiveMatch } = useIndexedDB()

  const ctx = () => ({ now: Date.now(), id: () => crypto.randomUUID() })

  const persist = async (game: Game): Promise<void> => {
    await put('activeGames', toPlain(game))
  }

  // Computed
  const currentPlayer = computed(() => {
    if (!currentGame.value) return null
    return currentGame.value.players[currentGame.value.currentPlayerIndex] ?? null
  })
  const isCurrentPlayerBot = computed(() => currentPlayer.value?.isBot ?? false)
  const isGameActive = computed(() => currentGame.value?.status === 'active')
  const canUndo = computed(
    () => isGameActive.value && (pendingDarts.value.length > 0 || (currentGame.value?.turns.length ?? 0) > 0),
  )
  const winner = computed(() => {
    const game = currentGame.value
    if (!game?.winnerId) return null
    return game.players.find(p => p.playerId === game.winnerId) ?? null
  })

  /** Last turn of each player in the current leg (for the "last darts" display). */
  const lastTurnsInCurrentLeg = computed(() =>
    currentGame.value ? lastTurnsInLeg(currentGame.value) : new Map<string, Turn>(),
  )

  // Actions
  const createGame = async (mode: GameMode, players: Player[], settings: GameSettings, online?: OnlineInfo): Promise<Game> => {
    loading.value = true
    error.value = null
    try {
      const game = buildGame({
        id: crypto.randomUUID(),
        mode,
        settings: toPlain(settings),
        players: players.map((player) => {
          const isBot = player.isBot ?? isBotPlayerId(player.id)
          return {
            playerId: player.id,
            playerName: player.name,
            playerAvatar: player.avatar,
            isBot: isBot || undefined,
            botDifficulty: isBot ? (player.botDifficulty ?? getBotDifficultyFromId(player.id) ?? undefined) : undefined,
          }
        }),
        startedAt: Date.now(),
        online: online ? toPlain(online) : undefined,
      })
      await persist(game)
      currentGame.value = game
      pendingDarts.value = []
      return game
    } catch (e) {
      error.value = 'Failed to create game'
      throw e
    } finally {
      loading.value = false
    }
  }

  const loadGame = async (gameId: string): Promise<Game | undefined> => {
    loading.value = true
    error.value = null
    try {
      const raw = await get('activeGames', gameId)
      if (!raw) return undefined
      const game = replay(normalizeGame(raw))
      currentGame.value = game
      pendingDarts.value = []
      return game
    } catch (e) {
      error.value = 'Failed to load game'
      throw e
    } finally {
      loading.value = false
    }
  }

  const addDart = (dart: Dart): void => {
    const game = currentGame.value
    const player = currentPlayer.value
    if (!game || !player || !isGameActive.value || isSubmitting.value) return
    if (pendingDarts.value.length >= DARTS_PER_TURN) return
    // A bust or checkout ends the turn; taps during the auto-submit delay are ignored
    if (isTurnComplete(player.remainingScore, pendingDarts.value, game.settings, player.hasStarted)) return
    pendingDarts.value.push({ ...dart })
  }

  const removeLastPendingDart = (): void => {
    pendingDarts.value.pop()
  }

  /** Correct one dart of the turn in progress (camera mode). Darts after a bust/checkout it causes are dropped. */
  const replacePendingDart = (index: number, dart: Dart): void => {
    const game = currentGame.value
    const player = currentPlayer.value
    if (!game || !player || !isGameActive.value || isSubmitting.value) return
    pendingDarts.value = replaceDart(
      { remainingScore: player.remainingScore, hasStarted: player.hasStarted, settings: game.settings, pendingDarts: pendingDarts.value },
      index,
      dart,
    )
  }

  /** Fill the turn in progress up to three darts with misses (darts the camera did not see). */
  const fillWithMisses = (): void => {
    // addDart refuses once the turn is complete
    for (let i = pendingDarts.value.length; i < DARTS_PER_TURN; i++) addDart(MISS)
  }

  const submitTurn = async (): Promise<TurnOutcome | null> => {
    const game = currentGame.value
    if (!game || !isGameActive.value || isSubmitting.value || pendingDarts.value.length === 0) return null

    isSubmitting.value = true
    try {
      const { game: next, outcome } = applyTurn(toPlain(game), toPlain(pendingDarts.value), ctx())
      if (outcome.matchWon) {
        await archiveMatch(toPlain(buildMatch(next)), next.id)
      } else {
        await persist(next)
      }
      currentGame.value = next
      pendingDarts.value = []
      return outcome
    } finally {
      isSubmitting.value = false
    }
  }

  const undoLastTurn = async (): Promise<void> => {
    const game = currentGame.value
    if (!game || !isGameActive.value || isSubmitting.value || game.turns.length === 0) return
    const next = reduceUndoTurn(toPlain(game))
    await persist(next)
    currentGame.value = next
    pendingDarts.value = []
  }

  const undoLastDart = async (): Promise<void> => {
    const game = currentGame.value
    if (!game || !isGameActive.value || isSubmitting.value) return
    if (pendingDarts.value.length > 0) {
      removeLastPendingDart()
      return
    }
    if (game.turns.length === 0) return
    const result = reduceUndoDart(toPlain(game))
    await persist(result.game)
    currentGame.value = result.game
    pendingDarts.value = result.pendingDarts
  }

  const abandonGame = async (): Promise<void> => {
    if (!currentGame.value) return
    await remove('activeGames', currentGame.value.id)
    currentGame.value = null
    pendingDarts.value = []
  }

  return {
    // State
    currentGame,
    pendingDarts,
    loading,
    error,
    isSubmitting,

    // Computed
    currentPlayer,
    isCurrentPlayerBot,
    isGameActive,
    canUndo,
    winner,
    lastTurnsInCurrentLeg,

    // Actions
    createGame,
    loadGame,
    addDart,
    removeLastPendingDart,
    replacePendingDart,
    fillWithMisses,
    submitTurn,
    undoLastTurn,
    undoLastDart,
    abandonGame,
  }
})
