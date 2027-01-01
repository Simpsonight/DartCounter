<template>
  <div class="space-y-2">
    <!-- Bust Warning (compact) -->
    <div v-if="bustWarning" class="px-3 py-2 bg-dart-red/20 border border-dart-red/50 rounded-lg animate-pulse">
      <div class="flex items-center gap-2">
        <span class="text-xl">⚠️</span>
        <div>
          <span class="text-sm font-bold text-dart-red">{{ bustWarning.title }}</span>
          <span class="text-xs text-dart-red/80 ml-2">{{ bustWarning.message }}</span>
        </div>
      </div>
    </div>

    <!-- Warning Message (non-bust, compact) -->
    <div v-else-if="warningMessage" class="px-3 py-2 bg-amber-500/20 border border-amber-500/50 rounded-lg">
      <p class="text-sm text-amber-400">{{ warningMessage }}</p>
    </div>

    <!-- A turn that arrived complete (e.g. camera mode switched off with three darts): no tap will submit it -->
    <UiButton v-if="needsManualSubmit" variant="primary" size="sm" class="w-full" data-testid="score-submit" @click="emit('submit')">
      Zug abschicken
    </UiButton>

    <!-- Numpad with integrated controls -->
    <UiNumpad
      :current-multiplier="currentMultiplier"
      :can-delete="canDelete"
      @select="handleScoreSelect"
      @multiplier="handleMultiplierChange"
      @delete="handleDelete"
    />
  </div>
</template>

<script setup lang="ts">
import type { Dart, GameSettings } from '~/core/game/types'
import { calculateDartValue, getDartSegment, validateScoreEntry, isImpossibleCheckout } from '~/core/game/validation'
import { isTurnComplete, turnTotal } from '~/core/game/display'
import { DARTS_PER_TURN, SEGMENTS } from '~/utils/constants'

/**
 * Controlled score entry: the parent owns the darts of the current turn
 * (`darts` prop) and reacts to `dart`, `submit` and `delete` events.
 */
interface Props {
  darts: Dart[]
  remainingScore: number
  gameSettings: GameSettings
  canDelete?: boolean
  hasStarted?: boolean // For double-in rule
}

const props = withDefaults(defineProps<Props>(), {
  canDelete: false,
  hasStarted: true,
})

const emit = defineEmits<{
  dart: [dart: Dart]
  submit: []
  delete: []
}>()

const currentMultiplier = ref<1 | 2 | 3>(1)

// Single auto-submit timer, cleared on delete and unmount
let submitTimer: ReturnType<typeof setTimeout> | null = null
const autoSubmitPending = ref(false)
const clearSubmitTimer = () => {
  if (submitTimer) {
    clearTimeout(submitTimer)
    submitTimer = null
  }
  autoSubmitPending.value = false
}

// After the submit (or a delete) the turn changes while no timer runs: the next complete turn counts anew
watch(() => props.darts.length, () => {
  if (!submitTimer) autoSubmitPending.value = false
})

const needsManualSubmit = computed(() =>
  !autoSubmitPending.value
  && props.darts.length > 0
  && isTurnComplete(props.remainingScore, props.darts, props.gameSettings, props.hasStarted))
onUnmounted(clearSubmitTimer)

const handleMultiplierChange = (multiplier: 1 | 2 | 3) => {
  currentMultiplier.value = multiplier
}

const handleScoreSelect = (score: number) => {
  if (props.darts.length >= DARTS_PER_TURN) return

  const dart: Dart = {
    score,
    multiplier: currentMultiplier.value,
    totalValue: calculateDartValue(score, currentMultiplier.value),
    segment: getDartSegment(score, currentMultiplier.value),
  }
  currentMultiplier.value = 1
  // Compute before emitting: the parent may push the dart into `darts` synchronously
  const dartsAfter = [...props.darts, dart]
  emit('dart', dart)

  if (isTurnComplete(props.remainingScore, dartsAfter, props.gameSettings, props.hasStarted)) {
    clearSubmitTimer()
    autoSubmitPending.value = true
    submitTimer = setTimeout(() => {
      submitTimer = null
      emit('submit')
    }, 300) // Small delay for visual feedback
  }
}

const handleDelete = () => {
  clearSubmitTimer()
  emit('delete')
}

// Warnings derived from the single rule source
const hints = computed((): { bust: { title: string; message: string } | null; message: string | null } => {
  const darts = props.darts
  const settings = props.gameSettings
  if (darts.length === 0) return { bust: null, message: null }

  const startingNow = settings.doubleIn && !props.hasStarted
  if (startingNow && !darts.some(d => d.multiplier === SEGMENTS.DOUBLE && d.totalValue > 0)) {
    return { bust: { title: 'DOUBLE IN!', message: 'Must hit a double to start scoring.' }, message: null }
  }

  const result = validateScoreEntry(darts, props.remainingScore, settings, props.hasStarted)
  const remainingAfter = props.remainingScore - turnTotal(darts, settings, props.hasStarted)

  if (result.isBust) {
    if (remainingAfter < 0) {
      return { bust: { title: 'BUST!', message: `Score would be ${remainingAfter} (below 0). Turn will be void.` }, message: null }
    }
    if (remainingAfter === 1) {
      return { bust: { title: 'BUST!', message: 'Score of 1 is impossible to finish with double out. Turn will be void.' }, message: null }
    }
    return { bust: { title: 'BUST!', message: 'Must finish on a double! Turn will be void.' }, message: null }
  }

  if (result.isCheckout) return { bust: null, message: '🎯 CHECKOUT! Game will end after this turn.' }
  if (settings.doubleOut && isImpossibleCheckout(remainingAfter)) {
    return { bust: null, message: `⚠️ ${remainingAfter} is impossible to checkout! Avoid this score.` }
  }
  if (startingNow) return { bust: null, message: '✓ Double hit! Scoring started.' }
  return { bust: null, message: null }
})

const bustWarning = computed(() => hints.value.bust)
const warningMessage = computed(() => hints.value.message)
</script>
