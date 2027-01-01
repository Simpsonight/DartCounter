/**
 * State machine over camera frames. No timers and no clock inside: every frame
 * carries its timestamp, so the tracker can be replayed over recordings.
 *
 * Two kinds of input:
 *  - guard frames: the board cut-out scaled down to ~320 px, a few times per second.
 *    They only answer "is the scene quiet, and did something change?".
 *  - full-resolution cut-outs, requested by the tracker once the scene is quiet.
 */
import type { GrayImage, RoiFrame, VisionEvent } from './types'
import type { CalibratedBoard } from './homography'
import { countChanged, luma } from './image'
import { DEFAULT_DETECT_OPTIONS, detectChange, diffFrames, isEmptyDiff } from './detect'
import type { DetectOptions, FrameDiff } from './detect'

export interface TrackerOptions {
  /** Guard frames: a pixel counts as changed above this difference ... */
  guardDiff: number
  /** ... and the frame counts as changed above this share of changed pixels. */
  guardChangedFraction: number
  /** The scene is quiet after this many quiet guard frames spanning this time. */
  quietFrames: number
  quietMs: number
  /** Quiet time before the first frame is taken as the empty board (the tap on the phone shakes the tripod). */
  armQuietMs: number
  /** While a hand or person covers the board, look again this often. */
  blockedRetryMs: number
  /** A quiet scene that stays unreadable this long means the camera or the board was moved. */
  movedAfterBlockedMs: number
  /** Half size of the patches around the calibration points, and how far they are searched. */
  patchRadius: number
  patchSearch: number
  /** Shift of the calibration patches in pixels that counts as "camera moved". */
  movedShiftPx: number
  detect: DetectOptions
}

export const DEFAULT_TRACKER_OPTIONS: TrackerOptions = {
  guardDiff: 18,
  guardChangedFraction: 0.0004,
  quietFrames: 4,
  quietMs: 400,
  armQuietMs: 1000,
  blockedRetryMs: 2000,
  movedAfterBlockedMs: 8000,
  patchRadius: 16,
  patchSearch: 8,
  movedShiftPx: 3,
  detect: DEFAULT_DETECT_OPTIONS,
}

export type TrackerState = 'waiting' | 'idle' | 'motion' | 'blocked' | 'moved'

export interface Tracker {
  /** Begin with a frame of the empty board. */
  start: (empty: RoiFrame, guard: GrayImage | null, t: number) => void
  /** Begin live: the first frame of a scene that has been quiet for a moment becomes the empty board. */
  arm: () => void
  /** Feed a guard frame. Returns true if a full-resolution frame should be sent now. */
  pushGuard: (guard: GrayImage, t: number) => boolean
  /** Feed the requested full-resolution frame together with a guard frame of the same moment. */
  pushFrame: (frame: RoiFrame, guard: GrayImage, t: number) => VisionEvent[]
  /** Evaluate a quiet full-resolution frame directly (recordings, tests). */
  evaluate: (frame: RoiFrame, t: number) => VisionEvent[]
  /** Take the next quiet frame as the new reference without emitting events. */
  rebase: () => void
  readonly state: TrackerState
  /** False if the last `pushFrame` was discarded because the scene had moved again. */
  readonly evaluated: boolean
  /** Darts the tracker believes are in the board. */
  readonly dartsOnBoard: number
}

interface Patch {
  /** Top-left corner of the template inside the cut-out. */
  x: number
  y: number
  size: number
  data: Float32Array
  mean: number
  norm: number
}

const grayWindow = (frame: RoiFrame, x: number, y: number, size: number): Float32Array => {
  const out = new Float32Array(size * size)
  for (let row = 0; row < size; row++) {
    let p = ((y + row) * frame.width + x) * 4
    for (let col = 0; col < size; col++, p += 4) {
      out[row * size + col] = luma(frame.data[p]!, frame.data[p + 1]!, frame.data[p + 2]!)
    }
  }
  return out
}

const makePatch = (frame: RoiFrame, cx: number, cy: number, radius: number, search: number): Patch | null => {
  const size = radius * 2 + 1
  const x = Math.round(cx) - radius
  const y = Math.round(cy) - radius
  if (x - search < 0 || y - search < 0 || x + size + search > frame.width || y + size + search > frame.height) return null
  const data = grayWindow(frame, x, y, size)
  let mean = 0
  for (let i = 0; i < data.length; i++) mean += data[i]!
  mean /= data.length
  let norm = 0
  for (let i = 0; i < data.length; i++) norm += (data[i]! - mean) ** 2
  norm = Math.sqrt(norm)
  // A flat patch cannot be located
  return norm / Math.sqrt(data.length) < 6 ? null : { x, y, size, data, mean, norm }
}

/** Best zero-mean normalised cross-correlation of the patch within ±search pixels. */
const locatePatch = (frame: RoiFrame, patch: Patch, search: number): { dx: number; dy: number; score: number } => {
  const { size } = patch
  const span = size + 2 * search
  const area = grayWindow(frame, patch.x - search, patch.y - search, span)
  let best = { dx: 0, dy: 0, score: -1 }
  for (let oy = 0; oy <= 2 * search; oy++) {
    for (let ox = 0; ox <= 2 * search; ox++) {
      let sum = 0
      let sumSq = 0
      let cross = 0
      for (let row = 0; row < size; row++) {
        const a = (oy + row) * span + ox
        const b = row * size
        for (let col = 0; col < size; col++) {
          const value = area[a + col]!
          sum += value
          sumSq += value * value
          cross += value * patch.data[b + col]!
        }
      }
      const n = size * size
      const variance = sumSq - sum * sum / n
      if (variance <= 1e-6) continue
      const score = (cross - sum * patch.mean) / (Math.sqrt(variance) * patch.norm)
      if (score > best.score) best = { dx: ox - search, dy: oy - search, score }
    }
  }
  return best
}

export const createTracker = (board: CalibratedBoard, options: Partial<TrackerOptions> = {}): Tracker => {
  const opts: TrackerOptions = { ...DEFAULT_TRACKER_OPTIONS, ...options }
  const roi = board.roi

  let state: TrackerState = 'waiting'
  let ref: RoiFrame | null = null
  let emptyRef: RoiFrame | null = null
  let occupied: Uint8Array | null = null
  let patches: Patch[] = []
  let boardDirty = false
  let dartsOnBoard = 0
  let unknownOnBoard = false
  let rebasePending = false
  let refUpdated = false
  let armed = false
  let evaluated = false

  // Guard state
  let prevGuard: GrayImage | null = null
  let refGuard: GrayImage | null = null
  let quietCount = 0
  let quietSince: number | null = null
  let sawMotion = false
  let awaitingSince: number | null = null
  let lastEvalAt = -Infinity
  let blockedSince: number | null = null

  const guardChanged = (a: GrayImage, b: GrayImage): boolean =>
    a.data.length === b.data.length
    && countChanged(a, b, opts.guardDiff) > Math.max(8, a.data.length * opts.guardChangedFraction)

  const setEmpty = (frame: RoiFrame) => {
    emptyRef = frame
    ref = frame
    occupied = new Uint8Array(frame.width * frame.height)
    boardDirty = false
    dartsOnBoard = 0
    unknownOnBoard = false
    refUpdated = true
  }

  const start: Tracker['start'] = (empty, guard, t) => {
    setEmpty(empty)
    patches = []
    for (const point of board.calibration.points) {
      const patch = makePatch(empty, point.x - roi.x, point.y - roi.y, opts.patchRadius, opts.patchSearch)
      if (patch) patches.push(patch)
    }
    state = 'idle'
    armed = false
    prevGuard = guard
    refGuard = guard
    quietCount = 0
    quietSince = null
    sawMotion = false
    awaitingSince = null
    blockedSince = null
    rebasePending = false
    lastEvalAt = t
  }

  /** 'moved' if the calibration patches sit elsewhere, 'lost' if they cannot be found, else 'ok'. */
  const checkDrift = (frame: RoiFrame): 'ok' | 'moved' | 'lost' => {
    if (patches.length < 3) return 'ok'
    const shifts: number[] = []
    for (const patch of patches) {
      const found = locatePatch(frame, patch, opts.patchSearch)
      if (found.score >= 0.7) shifts.push(Math.hypot(found.dx, found.dy))
    }
    if (shifts.length >= 3) {
      shifts.sort((a, b) => a - b)
      return shifts[Math.floor(shifts.length / 2)]! >= opts.movedShiftPx ? 'moved' : 'ok'
    }
    return shifts.length <= 1 ? 'lost' : 'ok'
  }

  const evaluate: Tracker['evaluate'] = (frame, t) => {
    refUpdated = false
    if (state === 'moved' || state === 'waiting' || !ref || !emptyRef || !occupied) return []
    if (frame.width !== ref.width || frame.height !== ref.height) return []

    if (rebasePending) {
      rebasePending = false
      // Darts may have been pulled while nobody was looking (bot turn, app in the background)
      if (!boardDirty || isEmptyDiff(diffFrames(emptyRef, frame, opts.detect), board, opts.detect)) setEmpty(frame)
      else ref = frame
      refUpdated = true
      blockedSince = null
      state = 'idle'
      return []
    }

    // The comparison with the empty board is needed up to twice; compute it once, and only if needed
    const empty = emptyRef
    let cachedEmptyDiff: FrameDiff | null = null
    const emptyDiff = (): FrameDiff => (cachedEmptyDiff ??= diffFrames(empty, frame, opts.detect))
    const change = detectChange(ref, frame, board, { occupied, emptyRef, emptyDiff }, opts.detect)

    if (change.kind === 'none') {
      // Keep the references fresh against slow light changes
      ref = frame
      if (!boardDirty) emptyRef = frame
      refUpdated = true
      blockedSince = null
      state = 'idle'
      return []
    }

    const drift = checkDrift(frame)
    if (drift === 'moved') {
      state = 'moved'
      return [{ type: 'moved' }]
    }

    if (change.kind === 'large') {
      blockedSince ??= t
      if (drift === 'lost' && t - blockedSince >= opts.movedAfterBlockedMs) {
        state = 'moved'
        return [{ type: 'moved' }]
      }
      state = 'blocked'
      return []
    }
    blockedSince = null
    state = 'idle'

    // Darts pulled?
    if (boardDirty) {
      const allRemoved = change.kind === 'darts' && change.darts.length === 0 && !unknownOnBoard
        && change.removed > 0 && change.removed >= dartsOnBoard
      if (allRemoved || isEmptyDiff(emptyDiff(), board, opts.detect)) {
        setEmpty(frame)
        return [{ type: 'takeout' }]
      }
    }

    ref = frame
    refUpdated = true
    boardDirty = true

    if (change.kind === 'unclear') {
      unknownOnBoard = true
      return [{ type: 'unclear', reason: 'shape' }]
    }

    dartsOnBoard = Math.max(0, dartsOnBoard - change.removed) + change.darts.length
    for (let i = 0; i < change.mask.length; i++) {
      if (change.mask[i]) occupied[i] = 1
    }
    const events: VisionEvent[] = change.darts.map(detected => ({ type: 'dart', detected }))
    if (change.removed > 0) events.push({ type: 'unclear', reason: 'removed' })
    return events
  }

  const pushGuard: Tracker['pushGuard'] = (guard, t) => {
    if (state === 'moved' || (state === 'waiting' && !armed)) return false
    const previous = prevGuard
    prevGuard = guard

    if (state === 'waiting') {
      if (!previous || guardChanged(previous, guard)) {
        quietSince = null
        awaitingSince = null
        return false
      }
      quietSince ??= t
      if (t - quietSince < opts.armQuietMs) return false
      if (awaitingSince !== null && t - awaitingSince < 1000) return false
      awaitingSince = t
      return true
    }

    if (!previous || !refGuard) {
      refGuard ??= guard
      return false
    }

    if (guardChanged(previous, guard)) {
      sawMotion = true
      quietCount = 0
      quietSince = null
      awaitingSince = null
      blockedSince = null // "unreadable for a while" only counts for a scene that stays quiet
      if (state === 'idle') state = 'motion'
      return false
    }
    quietCount++
    quietSince ??= t
    if (quietCount < opts.quietFrames || t - quietSince < opts.quietMs) return false
    // A requested frame that never arrived is asked for again after a second
    if (awaitingSince !== null && t - awaitingSince < 1000) return false

    const sinceEval = t - lastEvalAt
    const differs = guardChanged(refGuard, guard)
    let wanted = rebasePending || sawMotion
    if (!wanted && differs) wanted = sinceEval >= (state === 'blocked' ? opts.blockedRetryMs : 1000)
    if (!wanted) {
      if (state === 'motion') state = 'idle'
      return false
    }
    awaitingSince = t
    return true
  }

  const pushFrame: Tracker['pushFrame'] = (frame, guard, t) => {
    awaitingSince = null
    evaluated = false
    if (state === 'moved' || (state === 'waiting' && !armed)) return []
    if (state === 'waiting') {
      if (prevGuard && guardChanged(prevGuard, guard)) {
        prevGuard = guard
        quietSince = null
        return []
      }
      start(frame, guard, t)
      evaluated = true
      return []
    }
    // Something moved between the request and the frame: wait for the next quiet moment
    if (prevGuard && guardChanged(prevGuard, guard)) {
      prevGuard = guard
      sawMotion = true
      quietCount = 0
      quietSince = null
      return []
    }
    prevGuard = guard
    sawMotion = false
    lastEvalAt = t
    evaluated = true
    const events = evaluate(frame, t)
    if (refUpdated) refGuard = guard
    return events
  }

  return {
    start,
    pushGuard,
    pushFrame,
    evaluate,
    arm: () => {
      state = 'waiting'
      armed = true
      prevGuard = null
      quietSince = null
      awaitingSince = null
    },
    rebase: () => { rebasePending = true },
    get state() { return state },
    get evaluated() { return evaluated },
    get dartsOnBoard() { return dartsOnBoard },
  }
}
