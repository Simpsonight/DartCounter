/**
 * Recordings of the capture tool (`/vision-lab`) and their offline evaluation:
 * replay the tracker over the recorded quiet frames and compare with the
 * hand-labelled truth. Pure; file access lives in `scripts/vision-eval.ts`.
 */
import type { Dart } from '~/core/game/types'
import type { BoardCalibration, DetectedDart, Rect, RoiFrame, VisionEvent } from './types'
import { isUncertain } from './types'
import { calibrateBoard } from './homography'
import { createTracker } from './tracker'
import type { TrackerOptions } from './tracker'
import { distanceToField, sameField } from './board'

export type LabTruth =
  | { kind: 'darts'; darts: Dart[] }
  | { kind: 'takeout' }
  /** Nothing happened at the board (light change, someone walked past). */
  | { kind: 'none' }
  /** Unusable for the evaluation. */
  | { kind: 'skip' }

export interface LabRecord {
  id: number
  t: number
  /** File name inside the export, null for a dart the live pipeline never noticed. */
  frame: string | null
  /** The first frame of a session: the empty board. */
  empty?: boolean
  /** What the live pipeline reported for this frame. */
  events: VisionEvent[]
  ms?: number
  truth?: LabTruth
  /** Truth was filled in automatically (no events → nothing happened). */
  autoTruth?: boolean
}

export interface LabSession {
  version: 1
  createdAt: number
  userAgent: string
  note: string
  video: { width: number; height: number }
  calibration: BoardCalibration
  roi: Rect
  records: LabRecord[]
}

export interface EvalMetrics {
  sessions: number
  /** Darts according to the labels (including those without any frame). */
  darts: number
  /** Darts for which the pipeline reported a dart. */
  detected: number
  correct: number
  wrong: number
  /** Wrong field, but marked uncertain. */
  wrongFlagged: number
  /** Wrong field, and the offered alternative was the true one. */
  wrongNeighbour: number
  /** Distance from the located tip to the true field, for wrong darts. */
  wrongErrorsMm: number[]
  /** Correct darts that were marked uncertain anyway. */
  correctFlagged: number
  takeouts: number
  takeoutsDetected: number
  /** Dart reported although nothing was thrown. */
  falseDarts: number
  /** Takeout reported although the darts were still in. */
  falseTakeouts: number
  unlabelled: number
  details: string[]
}

export const emptyMetrics = (): EvalMetrics => ({
  sessions: 0,
  darts: 0,
  detected: 0,
  correct: 0,
  wrong: 0,
  wrongFlagged: 0,
  wrongNeighbour: 0,
  wrongErrorsMm: [],
  correctFlagged: 0,
  takeouts: 0,
  takeoutsDetected: 0,
  falseDarts: 0,
  falseTakeouts: 0,
  unlabelled: 0,
  details: [],
})

/** Pair the labelled darts of one frame with the detected ones: same field first, then by order. */
const pair = (truth: Dart[], found: DetectedDart[]): Array<[Dart, DetectedDart | undefined]> => {
  const rest = [...found]
  const pairs: Array<[Dart, DetectedDart | undefined]> = truth.map((dart) => {
    const index = rest.findIndex(candidate => sameField(candidate.dart, dart))
    return [dart, index >= 0 ? rest.splice(index, 1)[0] : undefined]
  })
  return pairs.map(([dart, match]) => [dart, match ?? rest.shift()])
}

/**
 * Replay one session. `loadFrame` returns the decoded frame for a record's file name.
 * Results are added to `metrics`.
 */
export const evaluateSession = (
  session: LabSession,
  loadFrame: (name: string) => RoiFrame,
  metrics: EvalMetrics = emptyMetrics(),
  options: Partial<TrackerOptions> = {},
): EvalMetrics => {
  const board = calibrateBoard(session.calibration)
  if (!board) throw new Error('Session has an unusable calibration')
  const tracker = createTracker(board, options)
  metrics.sessions++
  const label = (record: LabRecord) => `#${record.id}`

  for (const record of session.records) {
    const truth = record.truth
    if (!record.frame) {
      // A dart the live pipeline never produced a frame for
      if (truth?.kind === 'darts') {
        metrics.darts += truth.darts.length
        metrics.details.push(`${label(record)}: ${truth.darts.map(d => d.segment).join(', ')} never noticed`)
      }
      continue
    }
    const frame = loadFrame(record.frame)
    if (record.empty) {
      tracker.start(frame, null, record.t)
      continue
    }
    const events = tracker.evaluate(frame, record.t)
    if (tracker.state === 'moved') {
      metrics.details.push(`${label(record)}: tracker reports the camera as moved; rest of the session skipped`)
      break
    }
    if (!truth) {
      metrics.unlabelled++
      continue
    }
    if (truth.kind === 'skip') continue

    const found = events.flatMap(event => (event.type === 'dart' ? [event.detected] : []))
    const sawTakeout = events.some(event => event.type === 'takeout')

    if (truth.kind === 'darts') {
      metrics.darts += truth.darts.length
      if (sawTakeout) metrics.falseTakeouts++
      for (const [dart, match] of pair(truth.darts, found)) {
        if (!match) {
          metrics.details.push(`${label(record)}: ${dart.segment} not detected (${events.map(e => e.type).join(', ') || 'no event'})`)
          continue
        }
        metrics.detected++
        const flagged = isUncertain(match)
        if (sameField(match.dart, dart)) {
          metrics.correct++
          if (flagged) metrics.correctFlagged++
          continue
        }
        metrics.wrong++
        if (flagged) metrics.wrongFlagged++
        if (match.alternative && sameField(match.alternative, dart)) metrics.wrongNeighbour++
        const errorMm = distanceToField(match.boardMm, dart)
        metrics.wrongErrorsMm.push(errorMm)
        metrics.details.push(
          `${label(record)}: ${dart.segment} read as ${match.dart.segment}${flagged ? '?' : ''}`
          + ` (${errorMm.toFixed(1)} mm off, alternative ${match.alternative?.segment ?? '-'}, ${match.reasons.join('/') || 'no reason'})`,
        )
      }
      metrics.falseDarts += Math.max(0, found.length - truth.darts.length)
    } else if (truth.kind === 'takeout') {
      metrics.takeouts++
      if (sawTakeout) metrics.takeoutsDetected++
      else metrics.details.push(`${label(record)}: takeout not detected (${events.map(e => e.type).join(', ') || 'no event'})`)
      metrics.falseDarts += found.length
    } else {
      metrics.falseDarts += found.length
      if (sawTakeout) metrics.falseTakeouts++
      if (found.length > 0) metrics.details.push(`${label(record)}: ${found.map(d => d.dart.segment).join(', ')} reported, nothing was thrown`)
    }
  }
  return metrics
}

export interface Criterion {
  name: string
  value: number | null
  text: string
  go: boolean | null
  wish: boolean | null
}

const ratio = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null)
const percent = (value: number | null): string => (value === null ? 'n/a' : `${(value * 100).toFixed(1)} %`)

/** The go/no-go table of the spec (phase 0). */
export const criteria = (m: EvalMetrics): Criterion[] => {
  const atLeast = (value: number | null, limit: number) => (value === null ? null : value >= limit)
  const atMost = (value: number | null, limit: number) => (value === null ? null : value <= limit)
  const detected = ratio(m.detected, m.darts)
  const correct = ratio(m.correct, m.detected)
  const silentlyWrong = ratio(m.wrong - m.wrongFlagged, m.detected)
  const takeout = ratio(m.takeoutsDetected, m.takeouts)
  // One turn per takeout
  const falsePer50 = m.takeouts > 0 ? m.falseDarts / m.takeouts * 50 : null
  return [
    { name: 'Dart-Ereignis erkannt', value: detected, text: `${percent(detected)} (${m.detected}/${m.darts})`, go: atLeast(detected, 0.95), wish: atLeast(detected, 0.98) },
    { name: 'Feld richtig (erkannte Darts)', value: correct, text: `${percent(correct)} (${m.correct}/${m.detected})`, go: atLeast(correct, 0.85), wish: atLeast(correct, 0.92) },
    { name: 'Falsches Feld ohne Unsicher-Markierung', value: silentlyWrong, text: `${percent(silentlyWrong)} (${m.wrong - m.wrongFlagged}/${m.detected})`, go: atMost(silentlyWrong, 0.05), wish: atMost(silentlyWrong, 0.02) },
    { name: 'Ziehen erkannt', value: takeout, text: `${percent(takeout)} (${m.takeoutsDetected}/${m.takeouts})`, go: atLeast(takeout, 0.98), wish: null },
    { name: 'Fehlalarme pro 50 Züge', value: falsePer50, text: falsePer50 === null ? 'n/a' : `${falsePer50.toFixed(1)} (${m.falseDarts} in ${m.takeouts} Zügen)`, go: atMost(falsePer50, 1), wish: null },
  ]
}
