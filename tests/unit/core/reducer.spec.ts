import { describe, it, expect } from 'vitest'
import {
  createGame,
  applyTurn,
  undoLastTurn,
  undoLastDart,
  replay,
  legsWonFromTurns,
  type CreateGameInput,
} from '~/core/game/reducer'
import type { Dart, Game, GameContext } from '~/core/game/types'

const d = (score: number, m: 1 | 2 | 3 = 1): Dart => ({ score, multiplier: m, totalValue: score * m, segment: '' })
const ctx = (): GameContext => {
  let n = 0
  return { now: 1_000, id: () => `t${++n}` }
}
const mk = (over: Partial<CreateGameInput> = {}): Game =>
  createGame({
    id: 'g1',
    mode: '501',
    settings: { doubleIn: false, doubleOut: true },
    players: [{ playerId: 'a', playerName: 'A' }, { playerId: 'b', playerName: 'B' }],
    startedAt: 0,
    ...over,
  })
const play = (g: Game, seq: Dart[][], c: GameContext = ctx()): Game =>
  seq.reduce((acc, darts) => applyTurn(acc, darts, c).game, g)

const T20x3 = [d(20, 3), d(20, 3), d(20, 3)] // 180
// a: 501 → 321 → 141 → 40 (via 180, 180, 101) ; b throws 180 in between
const aTo40 = [T20x3, T20x3, T20x3, T20x3, [d(20, 3), d(20, 1), d(7, 3)], T20x3] // a, b, a, b, a(101), b
const aCheckout = [d(20, 2)] // 40 → 0

describe('createGame', () => {
  it('normalizes settings and seeds players', () => {
    const g = mk()
    expect(g.settings).toEqual({ doubleIn: false, doubleOut: true, sets: 1, legs: 1 })
    expect(g.players[0].remainingScore).toBe(501)
    expect(g.players[0].pointsScored).toBe(0)
    expect(g.players[0].hasStarted).toBe(true)
    expect(g.startingPlayerIndex).toBe(0)
    expect(g.currentPlayerIndex).toBe(0)
    expect(g.status).toBe('active')
    expect(g.turns).toEqual([])
  })

  it('double-in sets hasStarted false', () => {
    const g = mk({ settings: { doubleIn: true, doubleOut: true } })
    expect(g.players.every(p => p.hasStarted === false)).toBe(true)
  })
})

describe('applyTurn scoring', () => {
  it('scores and advances player', () => {
    const { game, outcome } = applyTurn(mk(), T20x3, ctx())
    expect(game.players[0].remainingScore).toBe(321)
    expect(game.players[0].dartCount).toBe(3)
    expect(game.players[0].pointsScored).toBe(180)
    expect(game.players[0].averageScore).toBe(180)
    expect(game.currentPlayerIndex).toBe(1)
    expect(outcome.isBust).toBe(false)
    expect(outcome.isCheckout).toBe(false)
    expect(game.turns).toHaveLength(1)
    expect(game.turns[0].id).toBe('t1')
    expect(game.turns[0].timestamp).toBe(1000)
  })

  it('bust counts darts with zero points', () => {
    const g = play(mk(), aTo40) // a at 40, a to throw
    const { game, outcome } = applyTurn(g, [d(20, 3)], ctx()) // 60 > 40 → bust
    expect(outcome.isBust).toBe(true)
    expect(game.players[0].remainingScore).toBe(40)
    expect(game.players[0].dartCount).toBe(10)
    expect(game.players[0].turnCount).toBe(4)
    expect(game.players[0].pointsScored).toBe(461)
    expect(game.currentPlayerIndex).toBe(1)
  })

  it('average is 3-dart average over the whole match including bust darts', () => {
    const g = play(mk(), aTo40)
    const g2 = play(g, [[d(20, 3)]]) // a busts with 1 dart
    const a = g2.players[0]
    expect(a.averageScore).toBeCloseTo((a.pointsScored / a.dartCount) * 3)
    expect(a.averageScore).toBeCloseTo((461 / 10) * 3)
  })

  it('applyTurn rejects invalid darts', () => {
    expect(() => applyTurn(mk(), [], ctx())).toThrow(/No darts/)
    expect(() => applyTurn(mk(), [d(21, 1)], ctx())).toThrow(/Invalid dart/)
  })

  it('turnNumber counts per player within a leg', () => {
    const g = play(mk(), [T20x3, T20x3, T20x3])
    expect(g.turns.map(t => t.turnNumber)).toEqual([1, 1, 2])
  })
})

describe('legs, sets, match', () => {
  it('checkout wins leg, resets scores, rotates starter', () => {
    const g = play(mk({ settings: { doubleIn: false, doubleOut: true, legs: 3 } }), aTo40)
    const { game, outcome } = applyTurn(g, aCheckout, ctx())
    expect(outcome.isCheckout).toBe(true)
    expect(outcome.legWon).toBe(true)
    expect(outcome.setWon).toBe(false)
    expect(outcome.matchWon).toBe(false)
    expect(outcome.legNumber).toBe(1)
    expect(game.legsWon.a).toBe(1)
    expect(game.currentLeg).toBe(2)
    expect(game.players.every(p => p.remainingScore === 501)).toBe(true)
    expect(game.currentPlayerIndex).toBe(1) // leg 2 starts with b
    expect(game.status).toBe('active')
  })

  it('third leg starts with player a again', () => {
    const legs3 = mk({ settings: { doubleIn: false, doubleOut: true, legs: 3 } })
    let g = play(legs3, [...aTo40, aCheckout]) // leg 1 → a; leg 2 starts with b
    // leg 2: b to 40 then checkout: b,a,b,a,b(101),a, b checkout
    g = play(g, [T20x3, T20x3, T20x3, T20x3, [d(20, 3), d(20, 1), d(7, 3)], T20x3, aCheckout])
    expect(g.legsWon.b).toBe(1)
    expect(g.currentLeg).toBe(3)
    expect(g.currentPlayerIndex).toBe(0)
  })

  it('set won resets legs and reports setScore', () => {
    const g = play(mk({ settings: { doubleIn: false, doubleOut: true, sets: 3, legs: 1 } }), aTo40)
    const { game, outcome } = applyTurn(g, aCheckout, ctx())
    expect(outcome.setWon).toBe(true)
    expect(outcome.matchWon).toBe(false)
    expect(outcome.setScore).toEqual({ winner: 1, best: 3 })
    expect(game.setsWon.a).toBe(1)
    expect(game.legsWon.a).toBe(0)
    expect(game.currentSet).toBe(2)
    expect(game.currentLeg).toBe(1)
    expect(game.currentPlayerIndex).toBe(1)
  })

  it('match won sets status completed and winnerId', () => {
    const g = play(mk(), aTo40)
    const { game, outcome } = applyTurn(g, aCheckout, ctx())
    expect(outcome.matchWon).toBe(true)
    expect(outcome.setWon).toBe(true)
    expect(outcome.legWon).toBe(true)
    expect(game.status).toBe('completed')
    expect(game.winnerId).toBe('a')
    expect(game.completedAt).toBe(1000)
    expect(game.players[0].successfulCheckouts).toBe(1)
  })

  it('applyTurn on completed game throws', () => {
    const g = play(mk(), [...aTo40, aCheckout])
    expect(() => applyTurn(g, T20x3, ctx())).toThrow(/not active/)
  })
})

describe('checkout attempts and double-in', () => {
  const std = { doubleIn: false, doubleOut: true }

  it('counts an attempt at 100 even without finishing', () => {
    // a: 501 → 321 → 141; then a at 141 throws 41 → 100; next a turn at 100 throws S20
    let g = play(mk({ settings: std }), [T20x3, T20x3, T20x3, T20x3])
    g = play(g, [[d(20, 1), d(20, 1), d(1, 1)], T20x3]) // a → 100, b
    expect(g.players[0].checkoutAttempts).toBe(1) // 141 ≤ 170 and possible → attempt
    g = play(g, [[d(20, 1)], T20x3])
    expect(g.players[0].checkoutAttempts).toBe(2)
  })

  it('does not count impossible finishes or scores above 170 as attempts', () => {
    // a 501 → 332 (169) using 180? 501-169 = 332 → throw 169? not possible. Use 501 → 321 → 141 (ok). Construct 169: 501 - 332 → need 332 in two turns: 180 + 152 (T20 T20 D16 = 152)
    let g = play(mk({ settings: std }), [T20x3, T20x3, [d(20, 3), d(20, 3), d(16, 2)], T20x3]) // a at 169
    expect(g.players[0].remainingScore).toBe(169)
    expect(g.players[0].checkoutAttempts).toBe(0) // 501 and 321 are > 170
    g = play(g, [[d(20, 1)], T20x3]) // a throws at 169 (impossible) → no attempt
    expect(g.players[0].checkoutAttempts).toBe(0)
  })

  it('bust on a checkout attempt still counts as attempt', () => {
    const g = play(mk({ settings: std }), aTo40) // a at 40 to throw
    const { game } = applyTurn(g, [d(20, 3)], ctx()) // bust
    expect(game.players[0].checkoutAttempts).toBe(2) // 101→40 turn counted, plus this one
    expect(game.players[0].successfulCheckouts).toBe(0)
  })

  it('double-in player without start does not count attempts and hasStarted flips on first double', () => {
    const g = mk({ mode: '301', settings: { doubleIn: true, doubleOut: true } })
    const r1 = applyTurn(g, [d(20, 1), d(20, 1), d(20, 1)], ctx())
    expect(r1.outcome.isBust).toBe(true)
    expect(r1.game.players[0].hasStarted).toBe(false)
    expect(r1.game.players[0].checkoutAttempts).toBe(0)
    expect(r1.game.players[0].remainingScore).toBe(301)
    const g2 = play(r1.game, [T20x3]) // b (also not started → bust, fine)
    const r2 = applyTurn(g2, [d(20, 2)], ctx())
    expect(r2.game.players[0].hasStarted).toBe(true)
    expect(r2.game.players[0].remainingScore).toBe(261)
  })
})

describe('undo', () => {
  const legs3 = { doubleIn: false, doubleOut: true, legs: 3 }

  it('undoLastTurn restores previous state exactly for every prefix', () => {
    const script = [...aTo40, aCheckout, T20x3, [d(5, 1)], [d(20, 3)]]
    const c = ctx()
    let s = mk({ settings: legs3 })
    for (const darts of script) {
      const next = applyTurn(s, darts, c).game
      expect(undoLastTurn(next)).toEqual(s)
      s = next
    }
  })

  it('undo across leg boundary restores opponent score', () => {
    const before = play(mk({ settings: legs3 }), aTo40) // b has 321-ish... compute
    const after = applyTurn(before, aCheckout, ctx()).game
    const undone = undoLastTurn(after)
    expect(undone.players[1].remainingScore).toBe(before.players[1].remainingScore)
    expect(undone.players[0].remainingScore).toBe(40)
    expect(undone.legsWon.a).toBe(0)
    expect(undone.currentLeg).toBe(1)
    expect(undone.currentPlayerIndex).toBe(0)
    expect(undone).toEqual(before)
  })

  it('undo across set boundary restores legsWon', () => {
    const sets3 = { doubleIn: false, doubleOut: true, sets: 3, legs: 3 }
    let g = play(mk({ settings: sets3 }), [...aTo40, aCheckout]) // leg 1 → a
    // leg 2 (b starts): b,a,b,a,b,a then a checks out? a needs to get to 40: a,b,a,b,a(101),b pattern shifted
    g = play(g, [T20x3, T20x3, T20x3, T20x3, T20x3, [d(20, 3), d(20, 1), d(7, 3)], T20x3]) // b,a,b,a,b,a(→40),b
    expect(g.players[0].remainingScore).toBe(40)
    const before = g
    const after = applyTurn(before, aCheckout, ctx()).game
    expect(after.setsWon.a).toBe(1)
    expect(after.currentSet).toBe(2)
    const undone = undoLastTurn(after)
    expect(undone.setsWon.a).toBe(0)
    expect(undone.legsWon.a).toBe(1)
    expect(undone.currentSet).toBe(1)
    expect(undone).toEqual(before)
  })

  it('undoLastDart returns remaining darts as pending and removes the turn', () => {
    const g = applyTurn(mk(), [d(20, 3), d(19, 3), d(5, 1)], ctx()).game
    const { game, pendingDarts } = undoLastDart(g)
    expect(pendingDarts).toEqual([d(20, 3), d(19, 3)])
    expect(game.turns).toHaveLength(0)
    expect(game.players[0].remainingScore).toBe(501)
    expect(game.currentPlayerIndex).toBe(0)
  })

  it('undoLastDart on single-dart turn returns empty pending', () => {
    const g = play(mk(), aTo40) // a at 40 to throw
    const g2 = applyTurn(g, [d(20, 3)], ctx()).game // bust with 1 dart
    const { game, pendingDarts } = undoLastDart(g2)
    expect(pendingDarts).toEqual([])
    expect(game).toEqual(g)
  })

  it('undoLastDart on bot turn drops whole turn', () => {
    const g = mk({ players: [{ playerId: 'a', playerName: 'A' }, { playerId: 'bot', playerName: 'Bot', isBot: true, botDifficulty: 'easy' }] })
    const afterA = applyTurn(g, T20x3, ctx()).game
    const afterBot = applyTurn(afterA, [d(20, 1), d(5, 1), d(1, 1)], ctx()).game
    const { game, pendingDarts } = undoLastDart(afterBot)
    expect(pendingDarts).toEqual([])
    expect(game.turns).toHaveLength(1)
    expect(game.currentPlayerIndex).toBe(1)
  })

  it('undo on completed game is a no-op', () => {
    const g = play(mk(), [...aTo40, aCheckout])
    expect(g.status).toBe('completed')
    expect(undoLastTurn(g)).toBe(g)
    expect(undoLastDart(g).game).toBe(g)
  })

  it('undo on empty game is a no-op', () => {
    const g = mk()
    expect(undoLastTurn(g)).toBe(g)
  })
})

describe('replay', () => {
  it('reproduces state and survives JSON round trip', () => {
    const g = play(mk({ settings: { doubleIn: false, doubleOut: true, legs: 3 } }), [...aTo40, aCheckout, T20x3, [d(20, 3)]])
    const json = JSON.parse(JSON.stringify(g)) as Game
    expect(replay(json)).toEqual(g)
    expect(replay(g)).toEqual(g)
  })

  it('legsWonFromTurns counts checkouts per player', () => {
    const g = play(mk({ settings: { doubleIn: false, doubleOut: true, legs: 3 } }), [...aTo40, aCheckout])
    expect(legsWonFromTurns(g.turns)).toEqual({ a: 1 })
  })
})

describe('online info', () => {
  const online = { code: 'ABCD23', hostPlayerId: 'a' }

  it('is absent by default', () => {
    expect(mk().online).toBeUndefined()
  })

  it('is kept through turns, undo and replay', () => {
    const g0 = mk({ online })
    expect(g0.online).toEqual(online)
    const g1 = play(g0, [T20x3, [d(5)]])
    expect(g1.online).toEqual(online)
    expect(undoLastTurn(g1).online).toEqual(online)
    expect(replay(g1).online).toEqual(online)
  })
})
