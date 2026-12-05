import { describe, it, expect } from 'vitest'
import { provisionalScore, isTurnComplete, lastTurnsInLeg } from '~/core/game/display'
import type { Dart, GameSettings, Turn } from '~/core/game/types'

const d = (score: number, m: 1 | 2 | 3 = 1): Dart => ({ score, multiplier: m, totalValue: score * m, segment: '' })
const std: GameSettings = { doubleIn: false, doubleOut: true, sets: 1, legs: 1 }
const dblIn: GameSettings = { ...std, doubleIn: true }

describe('provisionalScore', () => {
  it('returns remaining when no darts', () => expect(provisionalScore(501, [], std, true)).toBe(501))
  it('subtracts darts', () => expect(provisionalScore(501, [d(20, 3)], std, true)).toBe(441))
  it('ignores darts before first double in double-in', () => expect(provisionalScore(501, [d(20, 1), d(20, 2)], dblIn, false)).toBe(461))
  it('shows remaining unchanged before any double in double-in', () => expect(provisionalScore(501, [d(20, 1)], dblIn, false)).toBe(501))
  it('never goes below 0', () => expect(provisionalScore(10, [d(20, 1)], std, true)).toBe(0))
})

describe('isTurnComplete', () => {
  it('complete after 3 darts', () => expect(isTurnComplete(501, [d(1), d(1), d(1)], std, true)).toBe(true))
  it('complete on bust', () => expect(isTurnComplete(10, [d(20, 1)], std, true)).toBe(true))
  it('complete on landing on 1 with double-out', () => expect(isTurnComplete(21, [d(20, 1)], std, true)).toBe(true))
  it('complete on checkout', () => expect(isTurnComplete(40, [d(20, 2)], std, true)).toBe(true))
  it('complete on reaching 0 without double (bust)', () => expect(isTurnComplete(40, [d(20, 1), d(20, 1)], std, true)).toBe(true))
  it('not complete after 1 normal dart', () => expect(isTurnComplete(501, [d(20, 1)], std, true)).toBe(false))
  it('not complete with no darts', () => expect(isTurnComplete(501, [], std, true)).toBe(false))
  it('double-in: two singles not complete', () => expect(isTurnComplete(501, [d(20, 1), d(20, 1)], dblIn, false)).toBe(false))
  it('double-in: three singles complete (bust)', () => expect(isTurnComplete(501, [d(20, 1), d(20, 1), d(20, 1)], dblIn, false)).toBe(true))
  it('double-in: double then overshoot completes', () => expect(isTurnComplete(50, [d(20, 2), d(20, 1)], dblIn, false)).toBe(true))
})

describe('lastTurnsInLeg', () => {
  const turn = (playerId: string, setNumber: number, legNumber: number, turnNumber: number): Turn => ({
    id: `${playerId}-${setNumber}-${legNumber}-${turnNumber}`,
    gameId: 'g',
    playerId,
    turnNumber,
    setNumber,
    legNumber,
    darts: [d(20)],
    scoreBeforeTurn: 501,
    scoreAfterTurn: 481,
    totalScore: 20,
    isBust: false,
    isCheckout: false,
    timestamp: 0,
  })

  it('returns the last turn per player of the current set and leg only', () => {
    const turns = [
      turn('a', 1, 1, 1), turn('b', 1, 1, 1), // leg 1
      turn('a', 1, 2, 1), turn('b', 1, 2, 1), turn('a', 1, 2, 2), // leg 2
    ]
    const map = lastTurnsInLeg({ turns, currentSet: 1, currentLeg: 2 })
    expect(map.get('a')?.id).toBe('a-1-2-2')
    expect(map.get('b')?.id).toBe('b-1-2-1')
  })

  it('is empty at the start of a leg', () => {
    const map = lastTurnsInLeg({ turns: [turn('a', 1, 1, 1)], currentSet: 1, currentLeg: 2 })
    expect(map.size).toBe(0)
  })
})
