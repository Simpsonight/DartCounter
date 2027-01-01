<template>
  <div class="fixed inset-0 z-50 flex flex-col bg-slate-950 safe-top safe-bottom" data-testid="calibration">
    <div class="flex-shrink-0 px-4 py-3">
      <h2 class="text-lg font-bold text-white">Kamera kalibrieren</h2>
      <p class="text-sm text-slate-400">
        Ziehe die 4 Punkte auf den äußeren Doppeldraht, genau zwischen die genannten Felder. Das Board muss leer sein.
      </p>
    </div>

    <!-- Live picture with the draggable points -->
    <div class="relative flex-1 min-h-0 bg-black">
      <video ref="videoRef" class="absolute inset-0 w-full h-full object-contain" autoplay muted playsinline @loadedmetadata="readSize" @resize="readSize" />
      <svg
        v-if="size"
        ref="svgRef"
        class="absolute inset-0 w-full h-full touch-none select-none"
        :viewBox="`0 0 ${size.width} ${size.height}`"
        preserveAspectRatio="xMidYMid meet"
        @pointermove="onMove"
        @pointerup="onUp"
        @pointercancel="onUp"
      >
        <!-- Board grid projected through the current calibration -->
        <g v-if="grid" fill="none" :stroke="levelColour" :stroke-width="1.5 * unit" opacity="0.9">
          <path v-for="(path, i) in grid.paths" :key="i" :d="path" />
          <text
            :x="grid.top.x"
            :y="grid.top.y"
            :font-size="16 * unit"
            :fill="levelColour"
            stroke="none"
            text-anchor="middle"
            dominant-baseline="middle"
          >20</text>
        </g>

        <g v-for="(point, i) in points" :key="i">
          <circle :cx="point.x" :cy="point.y" :r="16 * unit" fill="none" :stroke="HANDLE_COLOURS[i]" :stroke-width="2.5 * unit" />
          <path
            :d="`M ${point.x - 7 * unit} ${point.y} H ${point.x + 7 * unit} M ${point.x} ${point.y - 7 * unit} V ${point.y + 7 * unit}`"
            :stroke="HANDLE_COLOURS[i]"
            :stroke-width="1 * unit"
          />
          <text
            :x="point.x"
            :y="point.y - 24 * unit"
            :font-size="13 * unit"
            :fill="HANDLE_COLOURS[i]"
            text-anchor="middle"
            font-weight="bold"
            paint-order="stroke"
            stroke="#020617"
            :stroke-width="3 * unit"
          >{{ CALIBRATION_LABELS[i] }}</text>
          <!-- Large invisible touch target -->
          <circle
            :cx="point.x"
            :cy="point.y"
            :r="30 * unit"
            fill="transparent"
            class="cursor-grab"
            :data-testid="`calibration-handle-${i}`"
            @pointerdown="onDown($event, i)"
          />
        </g>
      </svg>

      <!-- Magnifier: the finger covers the point while dragging -->
      <canvas
        v-show="dragging !== null"
        ref="loupeRef"
        width="160"
        height="160"
        class="absolute top-2 w-40 h-40 rounded-full border-2 border-white shadow-xl pointer-events-none"
        :class="loupeLeft ? 'left-2' : 'right-2'"
      />
    </div>

    <!-- Traffic light -->
    <div class="flex-shrink-0 px-4 py-3 space-y-3">
      <div v-if="quality" class="grid grid-cols-3 gap-2 text-center text-xs" data-testid="calibration-quality" :data-level="quality.level">
        <div class="rounded-lg py-2 px-1" :class="LEVEL_CLASSES[quality.angleLevel]">
          <div class="text-base font-bold">{{ Math.round(quality.angleDeg) }}°</div>
          <div>Winkel</div>
        </div>
        <div class="rounded-lg py-2 px-1" :class="LEVEL_CLASSES[quality.resolutionLevel]">
          <div class="text-base font-bold">{{ quality.pxPerMm.toFixed(1).replace('.', ',') }} px/mm</div>
          <div>Auflösung</div>
        </div>
        <div class="rounded-lg py-2 px-1" :class="LEVEL_CLASSES[quality.boardInFrame ? 'green' : 'red']">
          <div class="text-base font-bold">{{ quality.boardInFrame ? '✓' : '✗' }}</div>
          <div>Board im Bild</div>
        </div>
      </div>
      <p class="text-sm min-h-[2.5rem]" :class="quality?.level === 'green' ? 'text-green-400' : quality?.level === 'yellow' ? 'text-amber-400' : 'text-dart-red'">
        {{ hint }}
      </p>
      <div class="flex gap-3">
        <UiButton variant="ghost" @click="$emit('cancel')">Abbrechen</UiButton>
        <UiButton variant="primary" full-width :disabled="!canConfirm" @click="confirm">Übernehmen</UiButton>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { BoardCalibration, Pt } from '~/core/vision/types'
import { CALIBRATION_BOARD_POINTS, CALIBRATION_LABELS, RING_RADII, BULL_OUTER_R, DOUBLE_OUTER_R, boardPoint } from '~/core/vision/board'
import { applyHomography, calibrateBoard, solveHomography } from '~/core/vision/homography'
import type { SetupLevel } from '~/core/vision/homography'

interface Props {
  stream: MediaStream | null
  /** Last calibration as fractions of the picture; used as the starting position. */
  initial?: Array<{ x: number; y: number }>
}

const props = defineProps<Props>()

const emit = defineEmits<{
  confirm: [calibration: BoardCalibration]
  cancel: []
}>()

const HANDLE_COLOURS = ['#facc15', '#38bdf8', '#f472b6', '#a3e635']
const LEVEL_CLASSES: Record<SetupLevel, string> = {
  green: 'bg-green-500/15 text-green-400',
  yellow: 'bg-amber-500/15 text-amber-400',
  red: 'bg-dart-red/15 text-dart-red',
}
const LEVEL_COLOURS: Record<SetupLevel, string> = { green: '#4ade80', yellow: '#fbbf24', red: '#f87171' }

const videoRef = ref<HTMLVideoElement | null>(null)
const svgRef = ref<SVGSVGElement | null>(null)
const loupeRef = ref<HTMLCanvasElement | null>(null)
const size = ref<{ width: number; height: number } | null>(null)
const points = ref<Pt[]>([])
/** Picture pixels per CSS pixel, so handles keep a finger-friendly size. */
const unit = ref(1)

const defaultPoints = (width: number, height: number): Pt[] => {
  const radius = Math.min(width, height) * 0.3
  return [9, 99, 189, 279].map((deg) => {
    const a = deg * Math.PI / 180
    return { x: width / 2 + radius * Math.sin(a), y: height / 2 - radius * Math.cos(a) }
  })
}

const updateUnit = () => {
  const svg = svgRef.value
  if (!svg || !size.value) return
  const box = svg.getBoundingClientRect()
  if (box.width > 0 && box.height > 0) unit.value = Math.max(size.value.width / box.width, size.value.height / box.height)
}

const readSize = () => {
  const video = videoRef.value
  if (!video || !video.videoWidth) return
  const changed = !size.value || size.value.width !== video.videoWidth || size.value.height !== video.videoHeight
  if (!changed) return
  size.value = { width: video.videoWidth, height: video.videoHeight }
  const { width, height } = size.value
  points.value = props.initial?.length === 4
    ? props.initial.map(p => ({ x: p.x * width, y: p.y * height }))
    : defaultPoints(width, height)
  nextTick(updateUnit)
}

const bindStream = () => {
  const video = videoRef.value
  if (!video) return
  if (video.srcObject !== props.stream) video.srcObject = props.stream
  if (props.stream) void video.play().catch(() => {})
}
watch(() => props.stream, bindStream)

const calibration = computed<BoardCalibration | null>(() =>
  size.value && points.value.length === 4
    ? { points: points.value.map(p => ({ ...p })) as [Pt, Pt, Pt, Pt], imageWidth: size.value.width, imageHeight: size.value.height }
    : null,
)
const calibrated = computed(() => (calibration.value ? calibrateBoard(calibration.value) : null))
const quality = computed(() => calibrated.value?.quality ?? null)
const levelColour = computed(() => LEVEL_COLOURS[quality.value?.level ?? 'red'])
const canConfirm = computed(() => !!quality.value && quality.value.level !== 'red')

const hint = computed(() => {
  const q = quality.value
  if (!size.value) return 'Kamera startet ...'
  if (!q) return 'Die Punkte liegen über Kreuz. Reihenfolge im Uhrzeigersinn: 20|1, 6|10, 3|19, 11|14.'
  if (!q.boardInFrame) return 'Das Board ist nicht ganz im Bild. Kamera weiter weg oder anders ausrichten.'
  if (q.angleDeg < 20) return 'Zu frontal: die Darts verdecken ihre eigene Spitze. Kamera weiter zur Seite stellen (30–50°).'
  if (q.angleDeg > 60) return 'Zu schräg: die Auflösung reicht quer nicht. Kamera weniger seitlich stellen (30–50°).'
  if (q.pxPerMm < 0.8) return 'Zu weit weg: das Board ist zu klein im Bild. Näher heran (0,7–1,0 m).'
  if (q.level === 'yellow') return 'Spielbar, aber am Rand des guten Bereichs: es werden mehr Korrekturen nötig sein.'
  return 'Gute Position. Liegt das Gitter genau auf den Drähten?'
})

/** Wires of the board in picture coordinates. */
const grid = computed(() => {
  if (points.value.length !== 4) return null
  const H = solveHomography(CALIBRATION_BOARD_POINTS, points.value)
  if (!H) return null
  const project = (radius: number, deg: number) => applyHomography(H, boardPoint(radius, deg))
  const fmt = (p: Pt) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`
  const paths: string[] = []
  for (const radius of RING_RADII) {
    const ring: string[] = []
    for (let deg = 0; deg < 360; deg += 5) ring.push(fmt(project(radius, deg)))
    paths.push(`M ${ring.join(' L ')} Z`)
  }
  for (let k = 0; k < 20; k++) {
    paths.push(`M ${fmt(project(BULL_OUTER_R, 9 + k * 18))} L ${fmt(project(DOUBLE_OUTER_R, 9 + k * 18))}`)
  }
  const top = project(DOUBLE_OUTER_R + 18, 0)
  if (![top.x, top.y].every(Number.isFinite)) return null
  return { paths, top }
})

// Dragging
const dragging = ref<number | null>(null)
let grabOffset = { x: 0, y: 0 }
let loupeHandle: number | null = null

const toPicture = (event: PointerEvent): Pt | null => {
  const svg = svgRef.value
  const matrix = svg?.getScreenCTM()
  if (!svg || !matrix) return null
  const point = svg.createSVGPoint()
  point.x = event.clientX
  point.y = event.clientY
  const mapped = point.matrixTransform(matrix.inverse())
  return { x: mapped.x, y: mapped.y }
}

const loupeLeft = computed(() => {
  const index = dragging.value
  if (index === null || !size.value) return false
  return (points.value[index]?.x ?? 0) > size.value.width / 2
})

const drawLoupe = () => {
  const index = dragging.value
  const canvas = loupeRef.value
  const video = videoRef.value
  const context = canvas?.getContext('2d')
  if (index === null || !canvas || !video || !context) return
  const point = points.value[index]!
  const source = 24 * unit.value // picture pixels shown across the magnifier radius
  context.fillStyle = '#000'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(video, point.x - source, point.y - source, source * 2, source * 2, 0, 0, canvas.width, canvas.height)
  context.strokeStyle = HANDLE_COLOURS[index]!
  context.lineWidth = 1
  context.beginPath()
  context.moveTo(canvas.width / 2, 0)
  context.lineTo(canvas.width / 2, canvas.height)
  context.moveTo(0, canvas.height / 2)
  context.lineTo(canvas.width, canvas.height / 2)
  context.stroke()
  loupeHandle = requestAnimationFrame(drawLoupe)
}

const onDown = (event: PointerEvent, index: number) => {
  const at = toPicture(event)
  if (!at) return
  updateUnit()
  dragging.value = index
  grabOffset = { x: points.value[index]!.x - at.x, y: points.value[index]!.y - at.y }
  svgRef.value?.setPointerCapture(event.pointerId)
  loupeHandle = requestAnimationFrame(drawLoupe)
}

const onMove = (event: PointerEvent) => {
  const index = dragging.value
  const at = toPicture(event)
  if (index === null || !at || !size.value) return
  points.value[index] = {
    x: Math.min(size.value.width, Math.max(0, at.x + grabOffset.x)),
    y: Math.min(size.value.height, Math.max(0, at.y + grabOffset.y)),
  }
}

const onUp = () => {
  dragging.value = null
  if (loupeHandle !== null) cancelAnimationFrame(loupeHandle)
  loupeHandle = null
}

const confirm = () => {
  if (calibration.value && canConfirm.value) emit('confirm', calibration.value)
}

onMounted(() => {
  bindStream()
  readSize()
  window.addEventListener('resize', updateUnit)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', updateUnit)
  if (loupeHandle !== null) cancelAnimationFrame(loupeHandle)
})
</script>
