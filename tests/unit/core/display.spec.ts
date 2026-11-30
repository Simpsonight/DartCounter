import { describe, it, expect } from 'vitest'
import { provisionalScore, isTurnComplete } from '~/core/game/display'
import type { Dart, GameSettings } from '~/core/game/types'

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
