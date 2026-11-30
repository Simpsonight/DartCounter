import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Game, GameMode, GameSettings, Dart, Turn, TurnOutcome } from '~/core/game/types'
import {
  createGame as buildGame,
  applyTurn,
  undoLastTurn as reduceUndoTurn,
  undoLastDart as reduceUndoDart,
  replay,
  legsWonFromTurns,
} from '~/core/game/reducer'
import type { Player } from '~/types/player'
import type { Match, MatchPlayer } from '~/types/match'
import { isBotPlayerId, getBotDifficultyFromId } from '~/types/bot'
import { useIndexedDB } from '~/composables/useIndexedDB'
import { isTurnComplete } from '~/core/game/display'
import { toEpochMs } from '~/utils/time'
import { DARTS_PER_TURN } from '~/utils/constants'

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

const buildMatch = (game: Game): Match => {
  if (game.completedAt === undefined || !game.winnerId) {
    throw new Error('Game is not completed')
  }

  const highestTurnScores = new Map<string, number>()
  for (const turn of game.turns) {
    highestTurnScores.set(turn.playerId, Math.max(highestTurnScores.get(turn.playerId) ?? 0, turn.totalScore))
  }

  const players: MatchPlayer[] = game.players.map(player => ({
    playerId: player.playerId,
    playerName: player.playerName,
    playerAvatar: player.playerAvatar,
    finalScore: player.remainingScore,
    turnCount: player.turnCount,
    dartCount: player.dartCount,
    averageScore: player.averageScore,
    highestTurnScore: highestTurnScores.get(player.playerId) ?? 0,
    checkoutAttempts: player.checkoutAttempts,
    successfulCheckouts: player.successfulCheckouts,
  }))

  const winnerSetsWon = game.setsWon[game.winnerId] ?? 0
  const opponentSetsWon = Math.max(
    0,
    ...Object.entries(game.setsWon)
      .filter(([id]) => id !== game.winnerId)
      .map(([, count]) => count),
  )

  return {
    id: game.id,
    gameMode: game.mode,
    players,
    winnerId: game.winnerId,
    turns: game.turns,
    duration: game.completedAt - game.startedAt,
    startedAt: game.startedAt,
    completedAt: game.completedAt,
    syncedToSupabase: false,
    totalSets: game.settings.sets,
    totalLegs: game.settings.legs,
    finalSetScore: `${winnerSetsWon}-${opponentSetsWon}`,
    setsWon: game.setsWon,
    legsWon: legsWonFromTurns(game.turns),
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
  const lastTurnsInCurrentLeg = computed(() => {
    const game = currentGame.value
    const map = new Map<string, Turn>()
    if (!game) return map
    for (const turn of game.turns) {
      if (turn.setNumber === game.currentSet && turn.legNumber === game.currentLeg) {
        map.set(turn.playerId, turn)
      }
    }
    return map
  })

  // Actions
  const createGame = async (mode: GameMode, players: Player[], settings: GameSettings): Promise<Game> => {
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
    submitTurn,
    undoLastTurn,
    undoLastDart,
    abandonGame,
  }
})
