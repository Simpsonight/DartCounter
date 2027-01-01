import { describe, it, expect } from 'vitest'
import { warmUp } from '~/core/vision/warmup'
import { makeCamera } from './synth'

describe('warmUp', () => {
  it('exercises the whole pipeline: its synthetic dart and the takeout are recognised', () => {
    for (const setup of [{}, { angleDeg: 30, azimuthDeg: 270 }, { angleDeg: 50, azimuthDeg: 180 }]) {
      const result = warmUp(makeCamera(setup).board, () => performance.now())
      expect(result.exercised).toBe(true)
      expect(result.runs).toBeGreaterThanOrEqual(3)
    }
  })

  it('respects the time budget', () => {
    let clock = 0
    // Every look at the clock costs a second: the budget is used up after the first run
    const result = warmUp(makeCamera().board, () => (clock += 1000), {}, 2500)
    expect(result.runs).toBe(1)
  })
})
