import { describe, it, expect } from 'vitest'
import type { Turn } from '~/core/game/types'
import { threeDartAverage, firstNineAverage, countHighScores, analyzeCheckouts } from '~/core/game/stats'

/**
 * Tests for the pure statistics functions used by useStatistics.
 */
const createTurn = (
  playerId: string,
  turnNumber: number,
  totalScore: number,
  dartsCount: number = 3,
  isBust: boolean = false,
  extra: Partial<Turn> = {},
): Turn => ({
  id: `turn-${playerId}-${extra.setNumber ?? 1}-${extra.legNumber ?? 1}-${turnNumber}`,
  gameId: 'game-1',
  playerId,
  turnNumber,
  setNumber: 1,
  legNumber: 1,
  darts: Array(dartsCount).fill({ score: 20, multiplier: 1, totalValue: 20, segment: '20' }),
  scoreBeforeTurn: 501,
  scoreAfterTurn: 501 - totalScore,
  totalScore: isBust ? 0 : totalScore,
  isBust,
  isCheckout: false,
  timestamp: Date.now(),
  ...extra,
})

describe('threeDartAverage', () => {
  it('calculates points per three darts', () => {
    const turns = [createTurn('p1', 1, 60), createTurn('p1', 2, 100), createTurn('p1', 3, 140)]
    expect(threeDartAverage(turns, 'p1')).toBe(100)
  })

  it('counts bust darts with zero points', () => {
    const turns = [createTurn('p1', 1, 180), createTurn('p1', 2, 60, 1, true)]
    expect(threeDartAverage(turns, 'p1')).toBe(135) // 180 / 4 * 3
  })

  it('only counts the specified player', () => {
    const turns = [createTurn('p1', 1, 60), createTurn('p2', 1, 180)]
    expect(threeDartAverage(turns, 'p1')).toBe(60)
  })

  it('returns 0 for no turns', () => {
    expect(threeDartAverage([], 'p1')).toBe(0)
    expect(threeDartAverage([createTurn('p2', 1, 60)], 'p1')).toBe(0)
  })

  it('handles turns with fewer than 3 darts', () => {
    const turns = [createTurn('p1', 1, 100, 2)]
    expect(threeDartAverage(turns, 'p1')).toBe(150)
  })
})

describe('firstNineAverage', () => {
  it('uses the first three turns only', () => {
    const turns = [createTurn('p1', 1, 100), createTurn('p1', 2, 100), createTurn('p1', 3, 100), createTurn('p1', 4, 20)]
    expect(firstNineAverage(turns, 'p1')).toBe(100)
  })

  it('orders by set, leg and turn number', () => {
    const turns = [
      createTurn('p1', 1, 20, 3, false, { legNumber: 2 }), // leg 2 appears first in the array
      createTurn('p1', 3, 100),
      createTurn('p1', 1, 100),
      createTurn('p1', 2, 100),
    ]
    expect(firstNineAverage(turns, 'p1')).toBe(100)
  })

  it('counts bust darts with zero points', () => {
    const turns = [createTurn('p1', 1, 180), createTurn('p1', 2, 60, 3, true), createTurn('p1', 3, 90)]
    expect(firstNineAverage(turns, 'p1')).toBe(90) // 270 / 9 * 3
  })

  it('handles fewer than three turns and no turns', () => {
    expect(firstNineAverage([createTurn('p1', 1, 60)], 'p1')).toBe(60)
    expect(firstNineAverage([], 'p1')).toBe(0)
  })
})

describe('countHighScores', () => {
  it('counts 180s, 140+ and 100+ cumulatively', () => {
    const turns = [createTurn('p1', 1, 180), createTurn('p1', 2, 140), createTurn('p1', 3, 100), createTurn('p1', 4, 99), createTurn('p1', 5, 180, 3, true)]
    expect(countHighScores(turns, 'p1')).toEqual({ oneEighties: 1, oneFourtyPlus: 2, oneHundredPlus: 3 })
  })
})

describe('analyzeCheckouts', () => {
  const checkout = (turnNumber: number, score: number) => createTurn('p1', turnNumber, score, 3, false, { isCheckout: true })

  it('categorizes checkouts by range', () => {
    const turns = [checkout(1, 40), checkout(2, 80), checkout(3, 100), checkout(4, 130), checkout(5, 170)]
    const result = analyzeCheckouts(turns, 'p1')
    expect(result.checkoutsByRange).toEqual({ under50: 1, range50to80: 1, range81to100: 1, range101to130: 1, range131to170: 1 })
    expect(result.total).toBe(5)
    expect(result.highest).toBe(170)
  })

  it('averageCheckout is the mean of checkout totals', () => {
    const turns = [checkout(1, 40), checkout(2, 100), createTurn('p1', 3, 180)]
    expect(analyzeCheckouts(turns, 'p1').averageCheckout).toBe(70)
  })

  it('returns zeros without checkouts', () => {
    const result = analyzeCheckouts([createTurn('p1', 1, 60)], 'p1')
    expect(result.total).toBe(0)
    expect(result.averageCheckout).toBe(0)
    expect(result.highest).toBe(0)
  })
})
