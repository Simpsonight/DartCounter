/**
 * Pure game reducer. The only place game state is derived.
 *
 * - `createGame` builds the initial state.
 * - `applyTurnToState` applies one recorded Turn (used for live play and replay).
 * - `replay` rebuilds the full state from the turn list; undo is replay minus the last turn.
 *
 * Inputs must be plain objects (no Vue proxies). The reducer copies what it changes
 * (players, legsWon, setsWon, turns) and never mutates its arguments; turn objects
 * themselves are shared, not copied.
 */
import type { Dart, Game, GameContext, GameMode, GamePlayer, GameSettings, OnlineInfo, PlayerInit, Turn, TurnOutcome } from './types'
import { isImpossibleCheckout, validateScoreEntry } from './validation'
import { GAME_MODES, MAX_CHECKOUT } from '~/utils/constants'

export interface CreateGameInput {
  id: string
  mode: GameMode
  settings: Partial<GameSettings> & { doubleIn: boolean; doubleOut: boolean }
  players: PlayerInit[]
  startedAt: number
  startingPlayerIndex?: number
  online?: OnlineInfo
}

const winsNeeded = (bestOf: number): number => Math.ceil(bestOf / 2)

const freshPlayer = (p: PlayerInit, startingScore: number, doubleIn: boolean): GamePlayer => ({
  playerId: p.playerId,
  playerName: p.playerName,
  playerAvatar: p.playerAvatar,
  remainingScore: startingScore,
  turnCount: 0,
  dartCount: 0,
  pointsScored: 0,
  averageScore: 0,
  checkoutAttempts: 0,
  successfulCheckouts: 0,
  hasStarted: !doubleIn,
  isBot: p.isBot,
  botDifficulty: p.botDifficulty,
})

export function createGame(input: CreateGameInput): Game {
  const settings: GameSettings = {
    doubleIn: input.settings.doubleIn,
    doubleOut: input.settings.doubleOut,
    sets: input.settings.sets || 1,
    legs: input.settings.legs || 1,
  }
  const startingScore = GAME_MODES[input.mode]
  const zero = (): Record<string, number> => Object.fromEntries(input.players.map(p => [p.playerId, 0]))
  const startingPlayerIndex = input.startingPlayerIndex ?? 0

  return {
    id: input.id,
    mode: input.mode,
    status: 'active',
    players: input.players.map(p => freshPlayer(p, startingScore, settings.doubleIn)),
    currentPlayerIndex: startingPlayerIndex,
    startingPlayerIndex,
    turns: [],
    settings,
    startedAt: input.startedAt,
    currentSet: 1,
    currentLeg: 1,
    setsWon: zero(),
    legsWon: zero(),
    online: input.online,
  }
}

/** The state of `game` before any turn was played. */
export function initialState(game: Game): Game {
  return createGame({
    id: game.id,
    mode: game.mode,
    settings: game.settings,
    players: game.players,
    startedAt: game.startedAt,
    startingPlayerIndex: game.startingPlayerIndex ?? 0,
    online: game.online,
  })
}

/** Apply one recorded turn. Pure: returns a new Game. */
export function applyTurnToState(game: Game, turn: Turn): Game {
  const idx = game.players.findIndex(p => p.playerId === turn.playerId)
  if (idx === -1) return game

  const g: Game = {
    ...game,
    players: game.players.map(p => ({ ...p })),
    legsWon: { ...game.legsWon },
    setsWon: { ...game.setsWon },
    turns: [...game.turns, turn],
  }

  const player = g.players[idx]
  const startedBefore = player.hasStarted
  const n = g.players.length

  player.turnCount += 1
  player.dartCount += turn.darts.length
  if (!turn.isBust) {
    player.remainingScore = turn.scoreAfterTurn
    player.pointsScored += turn.totalScore
    player.hasStarted = true
  }
  const impossible = g.settings.doubleOut && isImpossibleCheckout(turn.scoreBeforeTurn)
  if (startedBefore && turn.scoreBeforeTurn <= MAX_CHECKOUT && !impossible) {
    player.checkoutAttempts += 1
    if (turn.isCheckout) player.successfulCheckouts += 1
  }
  player.averageScore = player.dartCount > 0 ? (player.pointsScored / player.dartCount) * 3 : 0

  if (!turn.isCheckout) {
    g.currentPlayerIndex = (idx + 1) % n
    return g
  }

  // Leg won
  const pid = player.playerId
  g.legsWon[pid] = (g.legsWon[pid] ?? 0) + 1
  const legsCompleted = g.turns.filter(t => t.isCheckout).length

  if (g.legsWon[pid] >= winsNeeded(g.settings.legs)) {
    // Set won
    g.setsWon[pid] = (g.setsWon[pid] ?? 0) + 1
    if (g.setsWon[pid] >= winsNeeded(g.settings.sets)) {
      g.status = 'completed'
      g.completedAt = turn.timestamp
      g.winnerId = pid
      return g
    }
    g.currentSet += 1
    g.currentLeg = 1
    for (const key of Object.keys(g.legsWon)) g.legsWon[key] = 0
  } else {
    g.currentLeg += 1
  }

  const startingScore = GAME_MODES[g.mode]
  for (const p of g.players) {
    p.remainingScore = startingScore
    p.hasStarted = !g.settings.doubleIn
  }
  g.currentPlayerIndex = (g.startingPlayerIndex + legsCompleted) % n
  return g
}

/** Rebuild the state from scratch by folding `turns` over the initial state. */
export function replay(game: Game, turns: Turn[] = game.turns): Game {
  return turns.reduce(applyTurnToState, initialState(game))
}

/** Validate and apply the current player's darts as a new turn. Throws on invalid input. */
export function applyTurn(game: Game, darts: Dart[], ctx: GameContext): { game: Game; outcome: TurnOutcome } {
  if (game.status !== 'active') throw new Error('Game is not active')

  const player = game.players[game.currentPlayerIndex]
  const result = validateScoreEntry(darts, player.remainingScore, game.settings, player.hasStarted)
  if (!result.isValid) throw new Error(result.errorMessage ?? 'Invalid turn')

  const turnNumber =
    game.turns.filter(t => t.playerId === player.playerId && t.setNumber === game.currentSet && t.legNumber === game.currentLeg).length + 1

  const turn: Turn = {
    id: ctx.id(),
    gameId: game.id,
    playerId: player.playerId,
    turnNumber,
    setNumber: game.currentSet,
    legNumber: game.currentLeg,
    darts: darts.map(d => ({ ...d })),
    scoreBeforeTurn: player.remainingScore,
    scoreAfterTurn: result.isBust ? player.remainingScore : player.remainingScore - result.totalScore,
    totalScore: result.totalScore,
    isBust: result.isBust,
    isCheckout: result.isCheckout,
    timestamp: ctx.now,
  }

  const after = applyTurnToState(game, turn)
  const pid = player.playerId
  const matchWon = after.status === 'completed'
  const setWon = matchWon || (after.setsWon[pid] ?? 0) > (game.setsWon[pid] ?? 0)

  const outcome: TurnOutcome = {
    turn,
    isBust: turn.isBust,
    isCheckout: turn.isCheckout,
    legWon: turn.isCheckout,
    setWon,
    matchWon,
    legNumber: game.currentLeg,
    setNumber: game.currentSet,
  }
  if (setWon) outcome.setScore = { winner: after.setsWon[pid] ?? 0, best: game.settings.sets }

  return { game: after, outcome }
}

const canUndo = (game: Game): boolean => game.status === 'active' && game.turns.length > 0

/** Remove the last turn by replaying everything before it. No-op when not active or empty. */
export function undoLastTurn(game: Game): Game {
  if (!canUndo(game)) return game
  return replay(game, game.turns.slice(0, -1))
}

/**
 * Remove the last turn and hand back its darts minus the last one as pending input.
 * A bot's turn is dropped entirely (the bot throws again).
 */
export function undoLastDart(game: Game): { game: Game; pendingDarts: Dart[] } {
  if (!canUndo(game)) return { game, pendingDarts: [] }
  const last = game.turns[game.turns.length - 1]
  const thrower = game.players.find(p => p.playerId === last.playerId)
  const pendingDarts = thrower?.isBot ? [] : last.darts.slice(0, -1).map(d => ({ ...d }))
  return { game: undoLastTurn(game), pendingDarts }
}

/** Legs won per player over the whole match (one per checkout turn). */
export function legsWonFromTurns(turns: Turn[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const t of turns) {
    if (t.isCheckout) out[t.playerId] = (out[t.playerId] ?? 0) + 1
  }
  return out
}
