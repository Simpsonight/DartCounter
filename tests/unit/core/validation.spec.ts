import { describe, it, expect } from 'vitest'
import { validateScoreEntry } from '~/core/game/validation'
import type { Dart, GameSettings } from '~/core/game/types'

const d = (score: number, m: 1 | 2 | 3 = 1): Dart => ({ score, multiplier: m, totalValue: score * m, segment: '' })
const dblIn: GameSettings = { doubleIn: true, doubleOut: true, sets: 1, legs: 1 }

describe('validateScoreEntry double-in branch', () => {
  it('double-in then bust keeps turn void', () => {
    // 40 + 60 + 60 = 160 > 100 → bust
    const r = validateScoreEntry([d(20, 2), d(20, 3), d(20, 3)], 100, dblIn, false)
    expect(r.isBust).toBe(true)
    expect(r.isCheckout).toBe(false)
    expect(r.totalScore).toBe(0)
  })

  it('double-in then checkout in same turn is a checkout', () => {
    // 40 + 20 + 40 = 100
    const r = validateScoreEntry([d(20, 2), d(20, 1), d(20, 2)], 100, dblIn, false)
    expect(r.isCheckout).toBe(true)
    expect(r.isBust).toBe(false)
    expect(r.totalScore).toBe(100)
  })

  it('double-in: only darts from first double count', () => {
    const r = validateScoreEntry([d(20, 1), d(16, 2), d(20, 1)], 501, dblIn, false)
    expect(r.totalScore).toBe(52)
    expect(r.isBust).toBe(false)
  })

  it('double-in: landing on 1 with double-out is a bust', () => {
    // 40 + 57 + 2 = 99 → remaining 1
    const r = validateScoreEntry([d(20, 2), d(19, 3), d(2, 1)], 100, dblIn, false)
    expect(r.isBust).toBe(true)
    expect(r.totalScore).toBe(0)
  })
})
