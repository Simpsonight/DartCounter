import { ref, readonly } from 'vue'
import type { Dart, GameSettings } from '~/core/game/types'
import type { BotDifficulty } from '~/types/bot'
import { useBotDartGenerator } from '~/composables/useBotDartGenerator'

export interface BotTurnOptions {
  remainingScore: number
  difficulty: BotDifficulty
  settings: GameSettings
  hasStarted: boolean
  /** Called after each dart lands (for live UI updates). */
  onDartThrown?: (dart: Dart, index: number) => void
  /** Called once with all darts; awaited before the turn counts as finished. */
  onTurnComplete?: (darts: Dart[]) => void | Promise<void>
  /** Random source, defaults to Math.random. */
  rng?: () => number
  /** Pause after each dart for visual feedback. */
  dartDelayMs?: number
}

/**
 * Bot Player Composable
 *
 * Orchestrates a bot turn with realistic timing. A turn can be cancelled
 * (page left, game abandoned); a cancelled turn never calls onTurnComplete.
 */
export const useBotPlayer = () => {
  const isExecuting = ref(false)
  const currentDartIndex = ref(0)
  const thrownDarts = ref<Dart[]>([])

  // Incremented by cancel(); a running turn stops as soon as it sees a newer generation.
  let generation = 0

  const delay = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

  const reset = () => {
    isExecuting.value = false
    currentDartIndex.value = 0
    thrownDarts.value = []
  }

  const executeBotTurn = async (opts: BotTurnOptions): Promise<Dart[]> => {
    if (isExecuting.value) return []

    const myGeneration = ++generation
    const cancelled = () => myGeneration !== generation
    const { generateBotTurn, getThinkingDelay } = useBotDartGenerator(opts.rng)

    isExecuting.value = true
    currentDartIndex.value = 0
    thrownDarts.value = []

    try {
      const allDarts = generateBotTurn(opts.remainingScore, opts.difficulty, opts.settings, opts.hasStarted)

      for (let i = 0; i < allDarts.length; i++) {
        await delay(getThinkingDelay(opts.difficulty))
        if (cancelled()) return []

        const dart = allDarts[i]
        thrownDarts.value.push(dart)
        currentDartIndex.value = i + 1
        opts.onDartThrown?.(dart, i)

        await delay(opts.dartDelayMs ?? 200)
        if (cancelled()) return []
      }

      const darts = [...thrownDarts.value]
      await opts.onTurnComplete?.(darts)
      return darts
    } finally {
      if (!cancelled()) reset()
    }
  }

  /** Abort the running turn (if any). Safe to call when idle. */
  const cancel = () => {
    generation++
    reset()
  }

  return {
    isExecuting: readonly(isExecuting),
    currentDartIndex: readonly(currentDartIndex),
    thrownDarts: readonly(thrownDarts),
    executeBotTurn,
    cancel,
  }
}
