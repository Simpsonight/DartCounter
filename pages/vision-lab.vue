<template>
  <div class="min-h-screen bg-slate-950 safe-top safe-bottom">
    <div class="max-w-2xl mx-auto px-4 py-4 space-y-4">
      <div class="flex items-center justify-between">
        <h1 class="text-xl font-bold text-white">Kamera-Scoring: Aufnahme</h1>
        <button class="text-sm text-slate-400" @click="navigateTo('/')">Schließen</button>
      </div>
      <p class="text-sm text-slate-400">
        Werkzeug zum Messen der Erkennung. Jede ruhige Aufnahme wird gespeichert; du trägst ein, was wirklich geworfen wurde.
        Den Export wertet <code class="text-slate-300">npm run vision:eval</code> aus.
      </p>

      <!-- Camera -->
      <section class="card space-y-3">
        <div class="flex items-center gap-3">
          <video ref="videoRef" class="w-28 h-20 rounded object-cover bg-black flex-shrink-0" autoplay muted playsinline />
          <div class="text-xs text-slate-400 space-y-0.5 min-w-0">
            <div data-testid="lab-status">Status: <span class="text-white">{{ statusLabel }}</span></div>
            <div v-if="videoInfo">Bild: {{ videoInfo }}</div>
            <div v-if="vision.board.value">
              Winkel {{ Math.round(vision.board.value.quality.angleDeg) }}° · {{ vision.board.value.quality.pxPerMm.toFixed(2) }} px/mm
            </div>
            <div v-if="evalStats">Auswertung: {{ evalStats }}</div>
            <div v-if="lab.saving.value > 0">Speichert {{ lab.saving.value }} ...</div>
            <div v-if="lab.failedFrames.value > 0" class="text-dart-red">
              {{ lab.failedFrames.value }} Aufnahmen nicht gespeichert (Speicher voll?). Exportieren und neue Sitzung starten.
            </div>
          </div>
        </div>
        <label class="flex items-center gap-2 text-sm text-slate-300">
          <input v-model="highRes" type="checkbox" :disabled="recording" class="accent-primary-500">
          4K probieren (sonst 1920×1080)
        </label>
        <input
          v-model="note"
          type="text"
          placeholder="Notiz: Licht, Position (z. B. Ringlicht, rechts 40°)"
          class="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
          @change="lab.setNote(note)"
        >
        <div class="flex flex-wrap gap-2">
          <UiButton v-if="!recording" variant="primary" size="sm" data-testid="lab-start" @click="startCamera">
            {{ session ? 'Neue Sitzung starten' : 'Kamera starten' }}
          </UiButton>
          <UiButton v-else variant="secondary" size="sm" @click="stopRecording">Aufnahme beenden</UiButton>
          <UiButton v-if="session" variant="secondary" size="sm" :disabled="exporting || lab.saving.value > 0" @click="exportSession">
            {{ exporting ? 'Exportiert ...' : 'Exportieren' }}
          </UiButton>
          <UiButton v-if="session && !recording" variant="ghost" size="sm" @click="confirmClear = true">Sitzung löschen</UiButton>
        </div>
        <p v-if="session && !recording" class="text-xs text-amber-400">
          Es gibt eine gespeicherte Sitzung. Eine neue Sitzung überschreibt sie: vorher exportieren.
        </p>
      </section>

      <!-- Records -->
      <section v-if="session" class="card space-y-3">
        <div class="flex items-center justify-between text-sm">
          <span class="text-white font-semibold">{{ dartCount }} Darts gelabelt</span>
          <span :class="openCount > 0 ? 'text-amber-400' : 'text-slate-400'">{{ openCount }} offen</span>
        </div>

        <div class="max-h-64 overflow-y-auto space-y-1">
          <button
            v-for="record in visibleRecords"
            :key="record.id"
            type="button"
            class="w-full flex items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm"
            :class="selectedId === record.id ? 'bg-primary-500/20 ring-1 ring-primary-500' : record.truth ? 'bg-slate-900' : 'bg-amber-500/10'"
            @click="select(record.id)"
          >
            <span class="text-slate-500 w-10 flex-shrink-0">{{ record.frame ? `#${record.id}` : '+' }}</span>
            <span class="flex-1 truncate" :class="record.events.length ? 'text-white' : 'text-slate-500'">{{ describeEvents(record) }}</span>
            <span class="flex-shrink-0 font-semibold" :class="truthClass(record)">{{ describeTruth(record) }}</span>
          </button>
          <p v-if="visibleRecords.length === 0" class="text-sm text-slate-500">Noch keine Aufnahmen. Wirf einen Dart.</p>
        </div>

        <!-- Label the selected record -->
        <div v-if="selected" class="space-y-2 border-t border-slate-800 pt-3">
          <div class="flex items-start gap-3">
            <img v-if="frameUrl" :src="frameUrl" alt="" class="w-32 rounded bg-black flex-shrink-0">
            <div class="text-sm text-slate-300">
              <div>Aufnahme #{{ selected.id }}: was ist wirklich passiert?</div>
              <div class="text-xs text-slate-500">Dart: Feld auf dem Numpad wählen.</div>
              <label class="flex items-center gap-2 text-xs text-slate-400 mt-1">
                <input v-model="appendMode" type="checkbox" class="accent-primary-500">
                Mehrere Darts in dieser Aufnahme
              </label>
            </div>
          </div>
          <div class="flex flex-wrap gap-2">
            <UiButton v-if="agreeTruth(selected)" variant="primary" size="sm" @click="label(agreeTruth(selected)!)">✓ Stimmt</UiButton>
            <UiButton variant="secondary" size="sm" @click="label({ kind: 'takeout' })">Darts gezogen</UiButton>
            <UiButton variant="secondary" size="sm" @click="label({ kind: 'none' })">Nichts passiert</UiButton>
            <UiButton variant="ghost" size="sm" @click="label({ kind: 'skip' })">Unbrauchbar</UiButton>
          </div>
          <UiNumpad :current-multiplier="multiplier" :can-delete="false" @select="labelDart" @multiplier="multiplier = $event" />
        </div>

        <div v-else class="border-t border-slate-800 pt-3 space-y-2">
          <p class="text-xs text-slate-500">
            Dart geworfen, aber keine Aufnahme erschienen? Dann hier eintragen:
          </p>
          <UiButton variant="ghost" size="sm" @click="missedMode = !missedMode">
            {{ missedMode ? 'Abbrechen' : 'Dart ohne Aufnahme eintragen' }}
          </UiButton>
          <UiNumpad v-if="missedMode" :current-multiplier="multiplier" :can-delete="false" @select="addMissed" @multiplier="multiplier = $event" />
        </div>
      </section>
    </div>

    <CameraCalibrationView
      v-if="calibrating"
      :stream="camera.stream.value"
      :initial="settingsStore.settings.cameraCalibration"
      @confirm="finishCalibration"
      @cancel="cancelCalibration"
    />

    <UiModal :is-open="confirmClear" title="Sitzung löschen?" @close="confirmClear = false">
      <p class="text-slate-300 mb-4">Alle Aufnahmen und Labels dieser Sitzung werden gelöscht.</p>
      <div class="flex gap-3">
        <UiButton variant="danger" full-width @click="clearSession">Löschen</UiButton>
        <UiButton variant="ghost" @click="confirmClear = false">Abbrechen</UiButton>
      </div>
    </UiModal>
  </div>
</template>

<script setup lang="ts">
import type { BoardCalibration } from '~/core/vision/types'
import type { LabRecord, LabTruth } from '~/core/vision/evaluation'
import { makeDart } from '~/core/vision/board'
import { isUncertain } from '~/core/vision/types'

/**
 * Capture tool for phase 0 of the camera-scoring spec. Not linked anywhere:
 * open /vision-lab by hand.
 */
useHead({ title: 'Vision Lab' })

const settingsStore = useSettingsStore()
const toast = useToast()
const camera = useCamera()
const lab = useVisionLab()
const { session } = lab

const videoRef = ref<HTMLVideoElement | null>(null)
const calibrating = ref(false)
const recording = ref(false)
const highRes = ref(false)
const note = ref('')
const exporting = ref(false)
const confirmClear = ref(false)
const evalTimes = ref<number[]>([])

const vision = useDartVision({
  onEvents: (events) => {
    if (events.some(event => event.type === 'moved')) {
      toast.error('Kamera oder Board wurden bewegt. Aufnahme beendet: neue Sitzung starten.', 'Kamera')
      stopRecording()
    }
  },
  onFrame: (canvas, id) => {
    if (recording.value) lab.saveFrame(canvas, id)
  },
  onResult: (result) => {
    if (!recording.value) return
    if (!result.evaluated) {
      void lab.dropFrame(result.id)
      return
    }
    evalTimes.value.push(result.ms)
    void lab.addResult(result.id, Date.now(), result.events, Math.round(result.ms))
  },
})

watch([camera.stream, videoRef], ([stream, video]) => camera.attach(video, stream))

const statusLabel = computed(() => {
  if (!recording.value) return 'aus'
  switch (vision.status.value) {
    case 'waiting': return 'wartet auf ruhiges, leeres Board'
    case 'idle': return 'bereit'
    case 'motion': return 'Bewegung'
    case 'blocked': return 'Board verdeckt'
    case 'moved': return 'verrutscht'
    default: return 'aus'
  }
})

const videoInfo = computed(() => {
  const track = camera.stream.value?.getVideoTracks()[0]
  const settings = track?.getSettings()
  return settings?.width ? `${settings.width}×${settings.height}${settings.frameRate ? ` @ ${Math.round(settings.frameRate)} fps` : ''}` : ''
})

const evalStats = computed(() => {
  const times = evalTimes.value
  if (times.length === 0) return ''
  const sorted = [...times].sort((a, b) => a - b)
  return `Median ${Math.round(sorted[Math.floor(sorted.length / 2)]!)} ms, max ${Math.round(sorted[sorted.length - 1]!)} ms (${times.length})`
})

const startCamera = async () => {
  if (!(await camera.start({ highRes: highRes.value }))) {
    toast.error(camera.error.value ?? 'Die Kamera konnte nicht gestartet werden.', 'Kamera')
    return
  }
  calibrating.value = true
}

const finishCalibration = async (calibration: BoardCalibration) => {
  calibrating.value = false
  const video = videoRef.value
  if (!video || !vision.start(video, calibration) || !vision.board.value) {
    toast.error('Mit dieser Kalibrierung kann die Kamera nicht starten.', 'Kamera')
    camera.stop()
    return
  }
  // The session must exist before the first frame arrives (about a second after the start)
  evalTimes.value = []
  selectedId.value = null
  await lab.begin(calibration, vision.board.value.roi, note.value)
  recording.value = true
  await settingsStore.updateSetting('cameraCalibration', calibration.points.map(p => ({ x: p.x / calibration.imageWidth, y: p.y / calibration.imageHeight })))
}

const cancelCalibration = () => {
  calibrating.value = false
  camera.stop()
}

const stopRecording = () => {
  recording.value = false
  vision.stop()
  camera.stop()
}

// Records
const visibleRecords = computed(() => (session.value?.records ?? []).filter(record => !record.empty))
const openCount = computed(() => visibleRecords.value.filter(record => !record.truth).length)
const dartCount = computed(() =>
  visibleRecords.value.reduce((sum, record) => sum + (record.truth?.kind === 'darts' ? record.truth.darts.length : 0), 0))

const selectedId = ref<number | null>(null)
const selected = computed(() => visibleRecords.value.find(record => record.id === selectedId.value) ?? null)
const multiplier = ref<1 | 2 | 3>(1)
const appendMode = ref(false)
const missedMode = ref(false)
const frameUrl = ref<string | null>(null)

const releaseFrameUrl = () => {
  if (frameUrl.value) URL.revokeObjectURL(frameUrl.value)
  frameUrl.value = null
}

const select = async (id: number) => {
  releaseFrameUrl()
  if (selectedId.value === id) {
    selectedId.value = null
    return
  }
  selectedId.value = id
  appendMode.value = false
  const record = visibleRecords.value.find(r => r.id === id)
  if (!record?.frame) return
  const bytes = await lab.frameBytes(id)
  if (bytes && selectedId.value === id) frameUrl.value = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' }))
}

const describeEvents = (record: LabRecord): string => {
  if (!record.frame) return 'keine Aufnahme'
  if (record.events.length === 0) return 'keine Änderung'
  return record.events.map((event) => {
    if (event.type === 'dart') return `${event.detected.dart.segment}${isUncertain(event.detected) ? `? (→ ${event.detected.alternative?.segment ?? '–'})` : ''}`
    if (event.type === 'takeout') return 'Darts gezogen'
    if (event.type === 'unclear') return event.reason === 'removed' ? 'Dart fehlt' : 'unklar'
    return 'verrutscht'
  }).join(', ')
}

const describeTruth = (record: LabRecord): string => {
  const truth = record.truth
  if (!truth) return 'offen'
  if (truth.kind === 'darts') return truth.darts.map(d => d.segment).join(', ')
  if (truth.kind === 'takeout') return 'gezogen'
  if (truth.kind === 'none') return record.autoTruth ? '(nichts)' : 'nichts'
  return 'unbrauchbar'
}

const truthClass = (record: LabRecord): string =>
  !record.truth ? 'text-amber-400' : record.autoTruth || record.truth.kind === 'skip' ? 'text-slate-500' : 'text-green-400'

/** The label that says "the pipeline was right". */
const agreeTruth = (record: LabRecord): LabTruth | null => {
  const darts = record.events.flatMap(event => (event.type === 'dart' ? [event.detected.dart] : []))
  if (darts.length > 0) return { kind: 'darts', darts }
  if (record.events.some(event => event.type === 'takeout')) return { kind: 'takeout' }
  return null
}

const selectNextOpen = () => {
  const next = visibleRecords.value.find(record => !record.truth)
  releaseFrameUrl()
  selectedId.value = null
  if (next) void select(next.id)
}

const label = async (truth: LabTruth) => {
  if (!selected.value) return
  await lab.setTruth(selected.value.id, truth)
  selectNextOpen()
}

const labelDart = async (score: number) => {
  const record = selected.value
  if (!record) return
  const dart = makeDart(score, multiplier.value)
  multiplier.value = 1
  if (appendMode.value) {
    const darts = record.truth?.kind === 'darts' && !record.autoTruth ? [...record.truth.darts, dart] : [dart]
    await lab.setTruth(record.id, { kind: 'darts', darts })
  } else {
    await label({ kind: 'darts', darts: [dart] })
  }
}

const addMissed = async (score: number) => {
  await lab.addMissed({ kind: 'darts', darts: [makeDart(score, multiplier.value)] })
  multiplier.value = 1
  missedMode.value = false
}

// New frames: select the oldest open one if nothing is selected
watch(() => visibleRecords.value.length, () => {
  if (selectedId.value === null) selectNextOpen()
})

const exportSession = async () => {
  exporting.value = true
  try {
    const file = await lab.exportZip()
    if (!file) return
    const shareData = { files: [file], title: file.name }
    if (navigator.canShare?.(shareData)) {
      await navigator.share(shareData)
    } else {
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = file.name
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    }
  } catch (error) {
    // Closing the share sheet is not an error
    if (!(error instanceof DOMException && error.name === 'AbortError')) toast.error('Export fehlgeschlagen.', 'Aufnahme')
  } finally {
    exporting.value = false
  }
}

const clearSession = async () => {
  confirmClear.value = false
  releaseFrameUrl()
  selectedId.value = null
  await lab.clear()
}

onMounted(async () => {
  await lab.load()
  note.value = session.value?.note ?? ''
})
onBeforeUnmount(releaseFrameUrl)
</script>
