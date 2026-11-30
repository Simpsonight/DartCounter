/**
 * Pure score validation rules. The single source of truth for bust,
 * checkout and double-in/double-out logic.
 */
import type { Dart, GameSettings, ScoreEntryResult } from './types'
import {
  VALID_SINGLE_SCORES,
  MAX_DART_SCORE,
  SEGMENTS,
  BULL_SINGLE,
  BULL_DOUBLE,
  DARTS_PER_TURN,
  IMPOSSIBLE_CHECKOUTS,
} from '~/utils/constants'

const sum = (darts: Dart[]): number => darts.reduce((acc, dart) => acc + dart.totalValue, 0)

const isScoringDouble = (dart: Dart): boolean => dart.multiplier === SEGMENTS.DOUBLE && dart.totalValue > 0

/** Scores that cannot be finished with double-out (169, 168, 166, 165, 163, 162, 159). */
export const isImpossibleCheckout = (score: number): boolean => IMPOSSIBLE_CHECKOUTS.includes(score)

export const isValidDartScore = (score: number, multiplier: 1 | 2 | 3): boolean => {
  if (score === BULL_SINGLE && multiplier === SEGMENTS.DOUBLE) return true
  if (score === BULL_SINGLE && multiplier === SEGMENTS.SINGLE) return true
  if (VALID_SINGLE_SCORES.includes(score) && score !== BULL_SINGLE) {
    const totalValue = score * multiplier
    return totalValue >= 0 && totalValue <= MAX_DART_SCORE
  }
  return false
}

export const calculateDartValue = (score: number, multiplier: 1 | 2 | 3): number => {
  if (score === BULL_SINGLE && multiplier === SEGMENTS.DOUBLE) return BULL_DOUBLE
  if (score === BULL_SINGLE) return BULL_SINGLE
  return score * multiplier
}

export const getDartSegment = (score: number, multiplier: 1 | 2 | 3): string => {
  if (score === BULL_SINGLE && multiplier === SEGMENTS.DOUBLE) return 'Bull'
  if (score === BULL_SINGLE) return '25'
  if (score === 0) return 'Miss'
  const prefix = multiplier === SEGMENTS.TRIPLE ? 'T' : multiplier === SEGMENTS.DOUBLE ? 'D' : ''
  return `${prefix}${score}`
}

/**
 * Bust conditions for a set of scoring darts against `remainingBefore`:
 * below 0; exactly 1 with double-out; exactly 0 without finishing on a double (double-out).
 */
export const isBust = (darts: Dart[], remainingBefore: number, settings: GameSettings): boolean => {
  const remainingAfter = remainingBefore - sum(darts)
  if (remainingAfter < 0) return true
  if (remainingAfter === 1 && settings.doubleOut) return true
  if (remainingAfter === 0 && settings.doubleOut) {
    const lastDart = darts[darts.length - 1]
    if (!lastDart || lastDart.multiplier !== SEGMENTS.DOUBLE) return true
  }
  return false
}

export const isValidCheckout = (darts: Dart[], remainingBefore: number, settings: GameSettings): boolean => {
  const remainingAfter = remainingBefore - sum(darts)
  if (remainingAfter !== 0) return false
  if (settings.doubleOut) {
    const lastDart = darts[darts.length - 1]
    return !!lastDart && lastDart.multiplier === SEGMENTS.DOUBLE
  }
  return true
}

export const canStart = (firstDart: Dart, settings: GameSettings, hasStarted: boolean): boolean => {
  if (hasStarted) return true
  if (!settings.doubleIn) return true
  return isScoringDouble(firstDart)
}

const finish = (darts: Dart[], scoringDarts: Dart[], remaining: number, settings: GameSettings): ScoreEntryResult => {
  const totalScore = sum(scoringDarts)
  if (isBust(scoringDarts, remaining, settings)) {
    return { darts, totalScore: 0, isValid: true, isBust: true, isCheckout: false, errorMessage: 'Bust! Score remains unchanged' }
  }
  return { darts, totalScore, isValid: true, isBust: false, isCheckout: isValidCheckout(scoringDarts, remaining, settings) }
}

/**
 * Validate a complete turn (1-3 darts). `totalScore` is the amount actually
 * subtracted from the player's score (0 on bust; only darts from the first
 * double count in double-in mode before the player has started).
 */
export const validateScoreEntry = (
  darts: Dart[],
  remainingScore: number,
  settings: GameSettings,
  hasStarted: boolean = true,
): ScoreEntryResult => {
  if (darts.length === 0) {
    return { darts: [], totalScore: 0, isValid: false, isBust: false, isCheckout: false, errorMessage: 'No darts entered' }
  }
  if (darts.length > DARTS_PER_TURN) {
    return { darts, totalScore: 0, isValid: false, isBust: false, isCheckout: false, errorMessage: `Maximum ${DARTS_PER_TURN} darts per turn` }
  }
  for (const dart of darts) {
    if (!isValidDartScore(dart.score, dart.multiplier)) {
      return { darts, totalScore: 0, isValid: false, isBust: false, isCheckout: false, errorMessage: `Invalid dart: ${getDartSegment(dart.score, dart.multiplier)}` }
    }
  }

  if (settings.doubleIn && !hasStarted) {
    const firstDoubleIndex = darts.findIndex(isScoringDouble)
    if (firstDoubleIndex === -1) {
      return { darts, totalScore: 0, isValid: true, isBust: true, isCheckout: false, errorMessage: 'Bust! Must hit a double to start scoring' }
    }
    return finish(darts, darts.slice(firstDoubleIndex), remainingScore, settings)
  }

  return finish(darts, darts, remainingScore, settings)
}

export const getMaxPossibleRemaining = (remaining: number, dartsThrownCount: number): number => {
  const dartsLeft = DARTS_PER_TURN - dartsThrownCount
  return Math.max(0, remaining - MAX_DART_SCORE * dartsLeft)
}
