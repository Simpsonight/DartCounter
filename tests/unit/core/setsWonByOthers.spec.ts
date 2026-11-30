import { describe, it, expect } from 'vitest'
import { setsWonByOthers } from '~/core/game/display'

describe('setsWonByOthers', () => {
  it('returns 0 when there are no other players (training)', () => {
    expect(setsWonByOthers({ a: 2 }, 'a')).toBe(0)
  })
  it('returns the best opponent count', () => {
    expect(setsWonByOthers({ a: 2, b: 1, c: 0 }, 'a')).toBe(1)
  })
})
