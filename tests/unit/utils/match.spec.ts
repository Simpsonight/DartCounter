import { describe, it, expect } from 'vitest'
import { createGame, applyTurn } from '~/core/game/reducer'
import type { Dart, Game, GameContext } from '~/core/game/types'
import { buildMatch } from '~/utils/match'

const d = (score: number, m: 1 | 2 | 3 = 1): Dart => ({ score, multiplier: m, totalValue: score * m, segment: '' })
const ctx = (): GameContext => {
  let n = 0
  return { now: 5_000, id: () => `t${++n}` }
}

const finished301 = (): Game => {
  const c = ctx()
  let g = createGame({
    id: 'g1',
    mode: '301',
    settings: { doubleIn: false, doubleOut: true },
    players: [{ playerId: 'a', playerName: 'A' }, { playerId: 'b', playerName: 'B' }],
    startedAt: 1_000,
  })
  g = applyTurn(g, [d(20, 3), d(20, 3), d(20, 3)], c).game // a 121
  g = applyTurn(g, [d(5)], c).game // b 296
  g = applyTurn(g, [d(20, 3), d(13), d(4, 2)], c).game // a 40
  g = applyTurn(g, [d(5)], c).game // b 291
  g = applyTurn(g, [d(20, 2)], c).game // a checkout
  return g
}

describe('buildMatch', () => {
  it('throws for an unfinished game', () => {
    const g = createGame({ id: 'x', mode: '501', settings: { doubleIn: false, doubleOut: true }, players: [{ playerId: 'a', playerName: 'A' }], startedAt: 0 })
    expect(() => buildMatch(g)).toThrow()
  })

  it('summarizes a finished game', () => {
    const match = buildMatch(finished301())
    expect(match.id).toBe('g1')
    expect(match.winnerId).toBe('a')
    expect(match.startedAt).toBe(1_000)
    expect(match.completedAt).toBe(5_000)
    expect(match.duration).toBe(4_000)
    expect(match.finalSetScore).toBe('1-0')
    expect(match.legsWon).toEqual({ a: 1 })
    expect(match.players[0]).toMatchObject({ playerId: 'a', finalScore: 0, dartCount: 7, highestTurnScore: 180 })
    expect(match.players[1]).toMatchObject({ playerId: 'b', finalScore: 291, highestTurnScore: 5 })
    expect(match.turns).toHaveLength(5)
  })
})
