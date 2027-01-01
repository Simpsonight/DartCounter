import { describe, it, expect } from 'vitest'
import { makeDart } from '~/core/vision/board'
import { decideTakeout, orderMatters, replaceDart } from '~/core/vision/turn'
import type { TurnState } from '~/core/vision/turn'
import type { Dart } from '~/core/game/types'

const settings = { doubleIn: false, doubleOut: true, sets: 1, legs: 1 }
const state = (remainingScore: number, pendingDarts: Dart[], uncertain: boolean[] = [], overrides: Partial<TurnState> = {}): TurnState => ({
  remainingScore,
  hasStarted: true,
  settings,
  pendingDarts,
  uncertain: pendingDarts.map((_, i) => uncertain[i] ?? false),
  ...overrides,
})
const T20 = makeDart(20, 3)
const S20 = makeDart(20, 1)
const D20 = makeDart(20, 2)
const S5 = makeDart(5, 1)

describe('decideTakeout', () => {
  it('ignores a takeout without darts', () => {
    expect(decideTakeout(state(501, []))).toEqual({ action: 'ignore' })
  })

  it('submits three darts, also with an uncertain one when nothing is decided by it', () => {
    expect(decideTakeout(state(501, [T20, S20, S5]))).toEqual({ action: 'submit' })
    expect(decideTakeout(state(501, [T20, S20, S5], [false, true, false]))).toEqual({ action: 'submit' })
  })

  it('asks when fewer than three darts were seen and the turn is not over', () => {
    expect(decideTakeout(state(501, [T20, S20]))).toEqual({ action: 'incomplete', count: 2 })
  })

  it('submits a clear checkout or bust right away', () => {
    expect(decideTakeout(state(40, [D20]))).toEqual({ action: 'submit' })
    expect(decideTakeout(state(40, [T20]))).toEqual({ action: 'submit' })
  })

  it('wants a confirmation when a checkout or bust involves an uncertain dart', () => {
    expect(decideTakeout(state(40, [D20], [true]))).toEqual({ action: 'confirm', result: 'checkout' })
    expect(decideTakeout(state(40, [T20], [true]))).toEqual({ action: 'confirm', result: 'bust' })
    expect(decideTakeout(state(45, [S5, D20], [true, false]))).toEqual({ action: 'confirm', result: 'checkout' })
  })

  it('treats a double-in turn without a double as three plain darts', () => {
    const doubleIn = { ...settings, doubleIn: true }
    expect(decideTakeout(state(501, [T20, S20], [], { settings: doubleIn, hasStarted: false }))).toEqual({ action: 'incomplete', count: 2 })
    expect(decideTakeout(state(501, [T20, S20, S5], [], { settings: doubleIn, hasStarted: false }))).toEqual({ action: 'submit' })
  })
})

describe('orderMatters', () => {
  it('is false for two ordinary scoring darts', () => {
    expect(orderMatters(state(501, []), [T20, S5])).toBe(false)
    expect(orderMatters(state(501, [S20]), [T20, S5])).toBe(false)
  })

  it('handles three darts at once', () => {
    expect(orderMatters(state(501, []), [T20, S20, S5])).toBe(false)
    expect(orderMatters(state(100, []), [T20, S20, D20])).toBe(true)
    expect(orderMatters(state(501, [S5]), [T20, S20, S5])).toBe(true)
    expect(orderMatters(state(501, []), [T20])).toBe(false)
  })

  it('is true when the two darts do not fit into the turn', () => {
    expect(orderMatters(state(501, [S20, S20]), [T20, S5])).toBe(true)
  })

  it('is true when one order is a checkout and the other a bust', () => {
    // 45 left: 5 then D20 checks out, D20 then 5 does not finish on a double
    expect(orderMatters(state(45, []), [S5, D20])).toBe(true)
  })

  it('is true when the first dart alone would already end the turn', () => {
    expect(orderMatters(state(40, []), [D20, S5])).toBe(true)
    expect(orderMatters(state(30, []), [T20, S5])).toBe(true)
  })

  it('is true when double-in makes the first dart count or not', () => {
    const doubleIn = { ...settings, doubleIn: true }
    expect(orderMatters({ ...state(501, []), settings: doubleIn, hasStarted: false }, [D20, S5])).toBe(true)
    expect(orderMatters({ ...state(501, []), settings: doubleIn, hasStarted: false }, [T20, S5])).toBe(false)
  })
})

describe('replaceDart', () => {
  it('swaps one dart and keeps the others', () => {
    expect(replaceDart(state(501, [T20, S20, S5]), 1, T20).map(d => d.segment)).toEqual(['T20', 'T20', '5'])
  })

  it('drops the darts after a replacement that ends the turn', () => {
    // 40 left: the first dart becomes D20 = checkout, the rest never happened
    expect(replaceDart(state(40, [S20, S5, S5]), 0, D20).map(d => d.segment)).toEqual(['D20'])
    // ... or a bust
    expect(replaceDart(state(40, [S5, S5, S5]), 1, T20).map(d => d.segment)).toEqual(['5', 'T20'])
  })

  it('ignores an index outside the turn', () => {
    const darts = [T20]
    expect(replaceDart(state(501, darts), 2, S5)).toBe(darts)
  })
})
