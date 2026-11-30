import { describe, it, expect, vi, afterEach } from 'vitest'
import { useBotPlayer } from '~/composables/useBotPlayer'
import { useBotDartGenerator } from '~/composables/useBotDartGenerator'
import type { Dart } from '~/core/game/types'

const std = { doubleIn: false, doubleOut: true, sets: 1, legs: 1 }

describe('useBotPlayer', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('cancel stops a running turn without onTurnComplete', async () => {
    vi.useFakeTimers()
    const bot = useBotPlayer()
    const onTurnComplete = vi.fn()
    const onDartThrown = vi.fn()
    const run = bot.executeBotTurn({
      remainingScore: 501,
      difficulty: 'pro',
      settings: std,
      hasStarted: true,
      onDartThrown,
      onTurnComplete,
      rng: () => 0.5,
    })
    expect(bot.isExecuting.value).toBe(true)
    bot.cancel()
    await vi.runAllTimersAsync()
    const darts = await run
    expect(darts).toEqual([])
    expect(onTurnComplete).not.toHaveBeenCalled()
    expect(bot.isExecuting.value).toBe(false)
  })

  it('throws three darts and awaits onTurnComplete before isExecuting resets', async () => {
    vi.useFakeTimers()
    const bot = useBotPlayer()
    let release: () => void = () => {}
    const onTurnComplete = vi.fn((_darts: Dart[]) => new Promise<void>((resolve) => { release = resolve }))
    const run = bot.executeBotTurn({
      remainingScore: 501,
      difficulty: 'pro',
      settings: std,
      hasStarted: true,
      onTurnComplete,
      rng: () => 0.5,
    })
    await vi.runAllTimersAsync()
    expect(onTurnComplete).toHaveBeenCalledTimes(1)
    expect(onTurnComplete.mock.calls[0][0]).toHaveLength(3)
    expect(bot.isExecuting.value).toBe(true) // still waiting for onTurnComplete
    release()
    const darts = await run
    expect(darts).toHaveLength(3)
    expect(bot.isExecuting.value).toBe(false)
  })

  it('ignores a second executeBotTurn while one is running', async () => {
    vi.useFakeTimers()
    const bot = useBotPlayer()
    const first = bot.executeBotTurn({ remainingScore: 501, difficulty: 'easy', settings: std, hasStarted: true, rng: () => 0.5 })
    const second = await bot.executeBotTurn({ remainingScore: 501, difficulty: 'easy', settings: std, hasStarted: true, rng: () => 0.5 })
    expect(second).toEqual([])
    await vi.runAllTimersAsync()
    expect(await first).toHaveLength(3)
  })
})

describe('useBotDartGenerator', () => {
  it('is deterministic for a fixed rng', () => {
    const a = useBotDartGenerator(() => 0.42).generateBotTurn(501, 'medium', std, true)
    const b = useBotDartGenerator(() => 0.42).generateBotTurn(501, 'medium', std, true)
    expect(a).toEqual(b)
    expect(a).toHaveLength(3)
  })

  it('getThinkingDelay stays within the configured range', () => {
    const gen = useBotDartGenerator(() => 0)
    expect(gen.getThinkingDelay('pro')).toBe(400)
    const genMax = useBotDartGenerator(() => 0.999999)
    expect(genMax.getThinkingDelay('pro')).toBe(800)
  })
})
