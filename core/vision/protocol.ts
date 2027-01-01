/** Messages between the page and `workers/vision.worker.ts`. */
import type { BoardCalibration, GrayImage, RoiFrame, VisionEvent } from './types'
import type { TrackerOptions, TrackerState } from './tracker'

export type ToVisionWorker =
  | { type: 'init'; calibration: BoardCalibration; options?: Partial<TrackerOptions> }
  | { type: 'guard'; guard: GrayImage; t: number }
  | { type: 'frame'; id: number; frame: RoiFrame; guard: GrayImage; t: number }
  | { type: 'rebase' }

export type FromVisionWorker =
  /**
   * The worker is done with `init` (incl. warm-up) or with a guard frame. The page
   * sends the next frame only after this (or a `result`), so nothing queues up
   * while the worker is busy and old pictures never mix with new ones.
   */
  | { type: 'ack' }
  /** The scene is quiet: send a full-resolution frame. */
  | { type: 'need-frame' }
  | { type: 'state'; state: TrackerState }
  | {
    type: 'result'
    id: number
    /** False if the frame was discarded because the scene had moved again. */
    evaluated: boolean
    events: VisionEvent[]
    ms: number
    state: TrackerState
    dartsOnBoard: number
  }
