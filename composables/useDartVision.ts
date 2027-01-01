/**
 * Feeds camera frames to the vision worker and hands back its events.
 * The page keeps one <video> element alive and visible; this composable reads
 * the board cut-out from it: small guard frames a few times per second and a
 * full-resolution frame whenever the worker asks for one.
 */
import { onBeforeUnmount, ref } from 'vue'
import type { BoardCalibration, GrayImage, RoiFrame, VisionEvent } from '~/core/vision/types'
import type { FromVisionWorker, ToVisionWorker } from '~/core/vision/protocol'
import type { TrackerState } from '~/core/vision/tracker'
import { calibrateBoard } from '~/core/vision/homography'
import type { CalibratedBoard } from '~/core/vision/homography'
import { toGray } from '~/core/vision/image'

export type VisionStatus = 'off' | TrackerState

export interface VisionResult {
  id: number
  /** False if the worker discarded the frame (the scene had moved again). */
  evaluated: boolean
  events: VisionEvent[]
  ms: number
  dartsOnBoard: number
}

export interface DartVisionOptions {
  onEvents: (events: VisionEvent[]) => void
  /** Every evaluated full-resolution frame, right after it was drawn (recording tool). */
  onFrame?: (canvas: HTMLCanvasElement, id: number, t: number) => void
  /** Every evaluation result, also those without events (recording tool). */
  onResult?: (result: VisionResult) => void
}

const GUARD_INTERVAL_MS = 120
const GUARD_MAX_SIDE = 320

export const useDartVision = (options: DartVisionOptions) => {
  const status = ref<VisionStatus>('off')
  const lastEvalMs = ref<number | null>(null)
  const board = ref<CalibratedBoard | null>(null)

  let worker: Worker | null = null
  let video: HTMLVideoElement | null = null
  let guardCanvas: HTMLCanvasElement | null = null
  let frameCanvas: HTMLCanvasElement | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  /** A message is with the worker and not answered yet: hold back the next one. */
  let inFlight = false
  let frameWanted = false
  let frameId = 0

  const post = (message: ToVisionWorker, transfer: Transferable[] = []) => worker?.postMessage(message, transfer)

  const readGuard = (): GrayImage | null => {
    const roi = board.value?.roi
    const context = guardCanvas?.getContext('2d', { willReadFrequently: true })
    if (!roi || !video || !guardCanvas || !context) return null
    context.drawImage(video, roi.x, roi.y, roi.width, roi.height, 0, 0, guardCanvas.width, guardCanvas.height)
    return toGray(context.getImageData(0, 0, guardCanvas.width, guardCanvas.height))
  }

  const readFrame = (): RoiFrame | null => {
    const roi = board.value?.roi
    const context = frameCanvas?.getContext('2d', { willReadFrequently: true })
    if (!roi || !video || !frameCanvas || !context) return null
    context.drawImage(video, roi.x, roi.y, roi.width, roi.height, 0, 0, roi.width, roi.height)
    const image = context.getImageData(0, 0, roi.width, roi.height)
    return { x: roi.x, y: roi.y, width: roi.width, height: roi.height, data: image.data }
  }

  const tick = () => {
    const calibration = board.value?.calibration
    if (!video || !calibration || status.value === 'off' || status.value === 'moved') return
    if (inFlight || video.readyState < 2 || video.videoWidth === 0) return
    // Rotating the phone changes the picture size: the calibration no longer fits
    if (video.videoWidth !== calibration.imageWidth || video.videoHeight !== calibration.imageHeight) {
      status.value = 'moved'
      options.onEvents([{ type: 'moved' }])
      return
    }
    const now = performance.now()
    const guard = readGuard()
    if (!guard) return
    if (frameWanted) {
      const frame = readFrame()
      if (!frame || !frameCanvas) return
      frameWanted = false
      const id = ++frameId
      options.onFrame?.(frameCanvas, id, now)
      post({ type: 'frame', id, frame, guard, t: now }, [frame.data.buffer, guard.data.buffer])
    } else {
      post({ type: 'guard', guard, t: now }, [guard.data.buffer])
    }
    inFlight = true
  }

  // A plain timer, not requestVideoFrameCallback: that one can pause for seconds
  // while the picture does not change, and a quiet picture is what we wait for.
  // Reading a video frame costs main-thread time that differs a lot between
  // devices, so the pause grows with it: at most a quarter of the time is spent here.
  const schedule = (delay = GUARD_INTERVAL_MS) => {
    timer = setTimeout(() => {
      const started = performance.now()
      try {
        tick()
      } finally {
        // stop() inside the tick (via an event handler) clears the timer: do not start again then
        if (timer !== null) schedule(Math.max(GUARD_INTERVAL_MS, (performance.now() - started) * 3))
      }
    }, delay)
  }

  const unschedule = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }

  const handleMessage = (event: MessageEvent<FromVisionWorker>) => {
    const message = event.data
    if (message.type === 'ack' || message.type === 'result') inFlight = false
    if (message.type === 'need-frame') {
      frameWanted = true
    } else if (message.type === 'state') {
      if (status.value !== 'off') status.value = message.state
    } else if (message.type === 'result') {
      if (status.value === 'off') return
      status.value = message.state
      lastEvalMs.value = message.ms
      options.onResult?.({ id: message.id, evaluated: message.evaluated, events: message.events, ms: message.ms, dartsOnBoard: message.dartsOnBoard })
      if (message.events.length > 0) options.onEvents(message.events)
    }
  }

  /** Start watching `source` with this calibration. The board must be empty. Returns false for an unusable calibration. */
  const start = (source: HTMLVideoElement, calibration: BoardCalibration): boolean => {
    stop()
    const calibrated = calibrateBoard(calibration)
    if (!calibrated || calibrated.quality.level === 'red') return false
    board.value = calibrated
    video = source
    const { roi } = calibrated
    const scale = Math.min(1, GUARD_MAX_SIDE / Math.max(roi.width, roi.height))
    guardCanvas = document.createElement('canvas')
    guardCanvas.width = Math.max(1, Math.round(roi.width * scale))
    guardCanvas.height = Math.max(1, Math.round(roi.height * scale))
    frameCanvas = document.createElement('canvas')
    frameCanvas.width = roi.width
    frameCanvas.height = roi.height

    worker = new Worker(new URL('../workers/vision.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = handleMessage
    worker.onerror = () => {
      status.value = 'off'
    }
    status.value = 'waiting'
    frameWanted = false
    post({ type: 'init', calibration })
    inFlight = true // until the worker has warmed up
    schedule()
    return true
  }

  const stop = (): void => {
    unschedule()
    worker?.terminate()
    worker = null
    video = null
    guardCanvas = null
    frameCanvas = null
    board.value = null
    status.value = 'off'
  }

  /** Take the next quiet frame as the new reference without reporting anything (after a pause). */
  const rebase = (): void => post({ type: 'rebase' })

  onBeforeUnmount(stop)

  return { status, lastEvalMs, board, start, stop, rebase }
}
