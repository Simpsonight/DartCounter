<template>
  <div class="space-y-2" data-testid="camera-panel">
    <!-- Turn state -->
    <div v-if="turnHint" class="px-3 py-2 rounded-lg text-sm font-semibold" :class="turnHint.bust ? 'bg-dart-red/20 text-dart-red' : 'bg-amber-500/20 text-amber-400'">
      {{ turnHint.text }}
    </div>

    <!-- Camera status -->
    <div class="flex items-center justify-between text-xs">
      <span class="flex items-center gap-2" :class="statusView.text">
        <span class="w-2 h-2 rounded-full" :class="statusView.dot" />
        <span data-testid="camera-status">{{ statusView.label }}</span>
      </span>
      <button v-if="selected !== null" class="text-primary-400" @click="selected = null">Auswahl aufheben</button>
    </div>

    <!-- Darts of this turn -->
    <div class="grid grid-cols-3 gap-2">
      <div v-for="index in 3" :key="index" class="flex flex-col gap-1">
        <button
          type="button"
          class="rounded-lg border-2 py-2 text-center transition-colors min-h-[60px]"
          :class="chipClass(index - 1)"
          :disabled="!darts[index - 1]"
          :data-testid="`camera-chip-${index - 1}`"
          @click="toggleSelect(index - 1)"
        >
          <template v-if="darts[index - 1]">
            <div class="text-2xl font-bold leading-tight">
              {{ darts[index - 1]!.segment }}<span v-if="meta[index - 1]?.uncertain">?</span>
            </div>
            <div class="text-xs opacity-70">{{ darts[index - 1]!.totalValue }}</div>
          </template>
          <div v-else class="text-2xl text-slate-600">–</div>
        </button>
        <!-- One-tap correction to the field across the wire -->
        <button
          v-if="meta[index - 1]?.uncertain && meta[index - 1]?.alternative"
          type="button"
          class="rounded-lg bg-amber-500/20 border border-amber-500/50 text-amber-300 text-sm font-semibold py-1.5"
          @click="$emit('alternative', index - 1)"
        >
          → {{ meta[index - 1]!.alternative!.segment }}
        </button>
      </div>
    </div>

    <p v-if="selected !== null" class="text-xs text-primary-400">
      Dart {{ selected + 1 }} ersetzen: Feld auf dem Numpad wählen.
    </p>

    <!-- Actions -->
    <div class="flex flex-wrap gap-2">
      <UiButton v-if="darts.length > 0" variant="primary" size="sm" data-testid="camera-submit" @click="$emit('submit')">
        Zug abschicken
      </UiButton>
      <UiButton variant="secondary" size="sm" data-testid="camera-numpad-toggle" @click="showNumpad = !showNumpad">
        {{ showNumpad ? 'Numpad schließen' : 'Numpad' }}
      </UiButton>
      <UiButton v-if="darts.length === 0 && canDelete && !showNumpad" variant="ghost" size="sm" @click="$emit('delete')">
        Letzten Zug korrigieren
      </UiButton>
      <UiButton variant="ghost" size="sm" @click="$emit('recalibrate')">Kalibrieren</UiButton>
    </div>

    <!-- Numpad fallback: enters the next dart or replaces the selected one -->
    <UiNumpad
      v-if="showNumpad"
      :current-multiplier="multiplier"
      :can-delete="canDelete"
      @select="handleSelect"
      @multiplier="multiplier = $event"
      @delete="handleDelete"
    />

    <!-- Takeout with fewer than three darts -->
    <UiModal :is-open="dialog?.kind === 'incomplete'" title="Darts gezogen" :close-on-backdrop="false" :show-close="false" @close="$emit('dialog-close')">
      <div class="space-y-4">
        <p class="text-slate-300">
          Nur {{ dialog?.kind === 'incomplete' ? dialog.count : 0 }} {{ dialog?.kind === 'incomplete' && dialog.count === 1 ? 'Dart' : 'Darts' }} erkannt:
          <span class="font-bold text-white">{{ darts.map(d => d.segment).join(' · ') }}</span>
        </p>
        <div class="flex flex-col gap-2">
          <UiButton variant="primary" full-width @click="$emit('fill-misses')">Rest als Miss abschicken</UiButton>
          <UiButton variant="ghost" full-width @click="$emit('dialog-close')">Korrigieren</UiButton>
        </div>
      </div>
    </UiModal>

    <!-- Bust or checkout that hangs on an uncertain dart -->
    <UiModal
      :is-open="dialog?.kind === 'confirm'"
      :title="dialog?.kind === 'confirm' && dialog.result === 'checkout' ? 'Checkout bestätigen' : 'Bust bestätigen'"
      :close-on-backdrop="false"
      :show-close="false"
      @close="$emit('dialog-close')"
    >
      <div class="space-y-4">
        <p class="text-slate-300">
          Ein Dart war unsicher. Stimmt dieser Zug?
          <span class="block mt-2 text-xl font-bold text-white">
            <span v-for="(dart, i) in darts" :key="i">{{ i > 0 ? ' · ' : '' }}{{ dart.segment }}{{ meta[i]?.uncertain ? '?' : '' }}</span>
          </span>
        </p>
        <div class="flex flex-col gap-2">
          <UiButton variant="primary" full-width @click="$emit('confirm')">Stimmt, abschicken</UiButton>
          <UiButton variant="ghost" full-width @click="$emit('dialog-close')">Korrigieren</UiButton>
        </div>
      </div>
    </UiModal>
  </div>
</template>

<script setup lang="ts">
import type { Dart, GameSettings } from '~/core/game/types'
import { validateScoreEntry } from '~/core/game/validation'
import { makeDart } from '~/core/vision/board'
import { DARTS_PER_TURN } from '~/utils/constants'
import type { CameraDartMeta, CameraDialog } from '~/composables/useCameraScoring'
import type { VisionStatus } from '~/composables/useDartVision'

/**
 * Bottom area of the game screen in camera mode: the darts the camera saw,
 * one-tap corrections and the numpad as a fallback. Controlled like `ScoreEntry`,
 * but nothing is submitted automatically: pulling the darts or the button does that.
 */
interface Props {
  darts: Dart[]
  meta: CameraDartMeta[]
  status: VisionStatus
  dialog: CameraDialog | null
  remainingScore: number
  gameSettings: GameSettings
  hasStarted: boolean
  canDelete: boolean
  /** Changes whenever the camera needs a dart entered by hand. */
  numpadRequested: number
}

const props = defineProps<Props>()

const emit = defineEmits<{
  dart: [dart: Dart]
  replace: [index: number, dart: Dart]
  alternative: [index: number]
  submit: []
  delete: []
  recalibrate: []
  'fill-misses': []
  confirm: []
  'dialog-close': []
}>()

const showNumpad = ref(false)
const multiplier = ref<1 | 2 | 3>(1)
const selected = ref<number | null>(null)

watch(() => props.numpadRequested, () => {
  showNumpad.value = true
})
watch(() => props.darts.length, (length) => {
  if (selected.value !== null && selected.value >= length) selected.value = null
})

const toggleSelect = (index: number) => {
  if (!props.darts[index]) return
  selected.value = selected.value === index ? null : index
  if (selected.value !== null) showNumpad.value = true
}

const handleSelect = (score: number) => {
  const dart = makeDart(score, multiplier.value)
  multiplier.value = 1
  if (selected.value !== null) {
    emit('replace', selected.value, dart)
    selected.value = null
  } else if (props.darts.length < DARTS_PER_TURN) {
    emit('dart', dart)
  }
}

const handleDelete = () => {
  selected.value = null
  emit('delete')
}

const chipClass = (index: number): string => {
  if (!props.darts[index]) return 'border-slate-800 bg-slate-900/50'
  if (selected.value === index) return 'border-primary-500 bg-primary-500/20 text-white'
  if (props.meta[index]?.uncertain) return 'border-amber-500 bg-amber-500/10 text-amber-300'
  return 'border-slate-700 bg-slate-800 text-white'
}

const turnHint = computed(() => {
  if (props.darts.length === 0) return null
  const result = validateScoreEntry(props.darts, props.remainingScore, props.gameSettings, props.hasStarted)
  if (result.isBust) return { bust: true, text: 'BUST! Der Zug zählt nicht.' }
  if (result.isCheckout) return { bust: false, text: '🎯 CHECKOUT!' }
  return null
})

const statusView = computed(() => {
  switch (props.status) {
    case 'idle': return { label: 'Kamera bereit', dot: 'bg-green-400', text: 'text-slate-400' }
    case 'motion': return { label: 'Bewegung ...', dot: 'bg-primary-400 animate-pulse', text: 'text-slate-400' }
    case 'blocked': return { label: 'Board verdeckt', dot: 'bg-amber-400 animate-pulse', text: 'text-amber-400' }
    case 'waiting': return { label: 'Kamera startet: Board frei und ruhig lassen', dot: 'bg-amber-400 animate-pulse', text: 'text-amber-400' }
    case 'moved': return { label: 'Kamera verrutscht: bitte neu kalibrieren', dot: 'bg-dart-red', text: 'text-dart-red' }
    default: return { label: 'Kamera aus', dot: 'bg-slate-600', text: 'text-slate-500' }
  }
})
</script>
