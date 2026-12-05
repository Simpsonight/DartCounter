/**
 * Pure helpers for the score-entry UI: provisional score while a turn is in
 * progress and the rule for when a turn is complete.
 */
import type { Dart, Game, GameSettings, Turn } from './types'
import { validateScoreEntry } from './validation'
import { DARTS_PER_TURN, SEGMENTS } from '~/utils/constants'

const isScoringDouble = (dart: Dart): boolean => dart.multiplier === SEGMENTS.DOUBLE && dart.totalValue > 0

/** Darts that actually score given the double-in rule. */
const scoringDarts = (darts: Dart[], settings: GameSettings, hasStarted: boolean): Dart[] => {
  if (!settings.doubleIn || hasStarted) return darts
  const firstDouble = darts.findIndex(isScoringDouble)
  return firstDouble === -1 ? [] : darts.slice(firstDouble)
}

/** Total of the darts thrown so far in this turn, honoring double-in. */
export const turnTotal = (darts: Dart[], settings: GameSettings, hasStarted: boolean): number =>
  scoringDarts(darts, settings, hasStarted).reduce((sum, dart) => sum + dart.totalValue, 0)

/** Remaining score to display while the turn is in progress (never below 0). */
export const provisionalScore = (remaining: number, darts: Dart[], settings: GameSettings, hasStarted: boolean): number =>
  Math.max(0, remaining - turnTotal(darts, settings, hasStarted))

/**
 * A turn is complete after 3 darts, or as soon as the darts thrown so far
 * already bust or check out. Before the first double in double-in mode a
 * turn can only complete by throwing all 3 darts.
 */
export const isTurnComplete = (remaining: number, darts: Dart[], settings: GameSettings, hasStarted: boolean): boolean => {
  if (darts.length === 0) return false
  if (darts.length >= DARTS_PER_TURN) return true
  if (settings.doubleIn && !hasStarted && !darts.some(isScoringDouble)) return false
  const result = validateScoreEntry(darts, remaining, settings, hasStarted)
  return result.isValid && (result.isBust || result.isCheckout)
}

/** Best sets-won count among all players except `playerId`; 0 in a solo game. */
export const setsWonByOthers = (setsWon: Record<string, number>, playerId: string): number =>
  Math.max(
    0,
    ...Object.entries(setsWon)
      .filter(([id]) => id !== playerId)
      .map(([, count]) => count),
  )

/** Last turn of each player in the current set and leg (for the "last darts" display). */
export const lastTurnsInLeg = (game: Pick<Game, 'turns' | 'currentSet' | 'currentLeg'>): Map<string, Turn> => {
  const map = new Map<string, Turn>()
  for (const turn of game.turns) {
    if (turn.setNumber === game.currentSet && turn.legNumber === game.currentLeg) {
      map.set(turn.playerId, turn)
    }
  }
  return map
}
