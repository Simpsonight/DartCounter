/**
 * Pure statistics over recorded turns (PDC conventions: bust darts count as
 * thrown darts with zero points).
 */
import type { Turn } from './types'

const playerTurns = (turns: Turn[], playerId: string): Turn[] => turns.filter(t => t.playerId === playerId)

const pointsPerThreeDarts = (turns: Turn[]): number => {
  const darts = turns.reduce((sum, t) => sum + t.darts.length, 0)
  if (darts === 0) return 0
  const points = turns.reduce((sum, t) => sum + (t.isBust ? 0 : t.totalScore), 0)
  return (points / darts) * 3
}

/** 3-dart average over all of the player's turns. */
export const threeDartAverage = (turns: Turn[], playerId: string): number =>
  pointsPerThreeDarts(playerTurns(turns, playerId))

/** 3-dart average over the player's first three turns of the match (set, leg, turn order). */
export const firstNineAverage = (turns: Turn[], playerId: string): number => {
  const ordered = playerTurns(turns, playerId).sort(
    (a, b) => a.setNumber - b.setNumber || a.legNumber - b.legNumber || a.turnNumber - b.turnNumber,
  )
  return pointsPerThreeDarts(ordered.slice(0, 3))
}

/** Count 180s, 140+ and 100+ scores (cumulative buckets). */
export const countHighScores = (turns: Turn[], playerId: string) => {
  let oneEighties = 0
  let oneFourtyPlus = 0
  let oneHundredPlus = 0
  for (const turn of playerTurns(turns, playerId)) {
    if (turn.isBust) continue
    if (turn.totalScore >= 100) oneHundredPlus++
    if (turn.totalScore >= 140) oneFourtyPlus++
    if (turn.totalScore === 180) oneEighties++
  }
  return { oneEighties, oneFourtyPlus, oneHundredPlus }
}

export interface CheckoutAnalysis {
  total: number
  averageCheckout: number
  highest: number
  checkoutsByRange: {
    under50: number
    range50to80: number
    range81to100: number
    range101to130: number
    range131to170: number
  }
}

/** Checkout count, average, highest and distribution by range. */
export const analyzeCheckouts = (turns: Turn[], playerId: string): CheckoutAnalysis => {
  const checkouts = playerTurns(turns, playerId).filter(t => t.isCheckout)
  const checkoutsByRange = { under50: 0, range50to80: 0, range81to100: 0, range101to130: 0, range131to170: 0 }
  let sum = 0
  let highest = 0
  for (const turn of checkouts) {
    const score = turn.totalScore
    sum += score
    highest = Math.max(highest, score)
    if (score < 50) checkoutsByRange.under50++
    else if (score <= 80) checkoutsByRange.range50to80++
    else if (score <= 100) checkoutsByRange.range81to100++
    else if (score <= 130) checkoutsByRange.range101to130++
    else checkoutsByRange.range131to170++
  }
  return {
    total: checkouts.length,
    averageCheckout: checkouts.length > 0 ? sum / checkouts.length : 0,
    highest,
    checkoutsByRange,
  }
}
