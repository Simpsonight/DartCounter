/**
 * Runs the whole pipeline a few times on synthetic frames before the first real
 * dart. JavaScript engines execute new code slowly at first; without this the
 * first evaluations of a session take many times longer than the later ones.
 */
import type { RoiFrame } from './types'
import type { CalibratedBoard } from './homography'
import { createTracker } from './tracker'
import type { TrackerOptions } from './tracker'

export interface WarmUpResult {
  runs: number
  /** Duration of the last run in ms. */
  lastMs: number
  /** The synthetic dart and its takeout were recognised, i.e. every stage actually ran. */
  exercised: boolean
}

const texturedFrame = (board: CalibratedBoard): RoiFrame => {
  const { roi } = board
  const data = new Uint8ClampedArray(roi.width * roi.height * 4)
  for (let y = 0; y < roi.height; y++) {
    for (let x = 0; x < roi.width; x++) {
      // Irregular blocks, so the calibration patches have something unambiguous to hold on to
      const value = 70 + ((Math.imul(x >> 3, 73856093) ^ Math.imul(y >> 3, 19349663)) >>> 0) % 80
      const p = (y * roi.width + x) * 4
      data[p] = value
      data[p + 1] = value
      data[p + 2] = value
      data[p + 3] = 255
    }
  }
  return { ...roi, data }
}

/** A dart-shaped bar sticking in the bull, along the predicted shaft direction. */
const withDart = (board: CalibratedBoard, base: RoiFrame): RoiFrame => {
  const data = new Uint8ClampedArray(base.data)
  const tip = board.toImage({ x: 0, y: 0 })
  const shaft = board.shaftAt({ x: 0, y: 0 })
  for (let along = 0; along <= shaft.lengthPx; along += 0.5) {
    const cx = tip.x - base.x + shaft.dir.x * along
    const cy = tip.y - base.y + shaft.dir.y * along
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const x = Math.round(cx + dx)
        const y = Math.round(cy + dy)
        if (x < 0 || y < 0 || x >= base.width || y >= base.height) continue
        const p = (y * base.width + x) * 4
        data[p] = 240
        data[p + 1] = 60
        data[p + 2] = 60
      }
    }
  }
  return { ...base, data }
}

export const warmUp = (
  board: CalibratedBoard,
  now: () => number,
  options: Partial<TrackerOptions> = {},
  budgetMs = 4000,
  maxRuns = 12,
): WarmUpResult => {
  const empty = texturedFrame(board)
  const emptyAgain = { ...empty, data: new Uint8ClampedArray(empty.data) }
  const dart = withDart(board, empty)
  const started = now()
  let best = Infinity
  let lastMs = 0
  let runs = 0
  let exercised = false
  while (runs < maxRuns && now() - started < budgetMs) {
    const t0 = now()
    const tracker = createTracker(board, options)
    tracker.start(empty, null, 0)
    const thrown = tracker.evaluate(dart, 1)
    const pulled = tracker.evaluate(emptyAgain, 2)
    exercised = thrown.some(event => event.type === 'dart') && pulled.some(event => event.type === 'takeout')
    lastMs = now() - t0
    runs++
    // Stop once the engine has settled: no more big gains from run to run
    if (runs >= 3 && lastMs > best * 0.8) break
    best = Math.min(best, lastMs)
  }
  return { runs, lastMs, exercised }
}
