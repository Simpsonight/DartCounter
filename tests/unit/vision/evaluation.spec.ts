import { describe, it, expect } from 'vitest'
import { boardPoint, makeDart } from '~/core/vision/board'
import { criteria, evaluateSession } from '~/core/vision/evaluation'
import type { LabRecord, LabSession } from '~/core/vision/evaluation'
import type { RoiFrame } from '~/core/vision/types'
import { drawDart, makeCamera, renderBoard, renoise } from './synth'

const camera = makeCamera()
const empty = renderBoard(camera)
const one = drawDart(camera, empty, boardPoint(103, 0))
const two = drawDart(camera, one, boardPoint(60, 198))
const three = drawDart(camera, two, boardPoint(130, 90))

const frames: Record<string, RoiFrame> = {
  'f0.png': empty,
  'f1.png': renoise(one, 1),
  'f2.png': renoise(two, 2),
  'f3.png': renoise(three, 3),
  'f4.png': renoise(empty, 4),
  'f5.png': renoise(empty, 5),
}

const session = (records: LabRecord[]): LabSession => ({
  version: 1,
  createdAt: 0,
  userAgent: 'test',
  note: '',
  video: { width: camera.width, height: camera.height },
  calibration: camera.calibration,
  roi: camera.board.roi,
  records,
})
const record = (id: number, truth?: LabRecord['truth'], extra: Partial<LabRecord> = {}): LabRecord =>
  ({ id, t: id * 1000, frame: `f${id}.png`, events: [], truth, ...extra })

describe('evaluateSession', () => {
  it('counts a cleanly recognised turn', () => {
    const metrics = evaluateSession(session([
      record(0, undefined, { empty: true }),
      record(1, { kind: 'darts', darts: [makeDart(20, 3)] }),
      record(2, { kind: 'darts', darts: [makeDart(19, 1)] }),
      record(3, { kind: 'darts', darts: [makeDart(6, 1)] }),
      record(4, { kind: 'takeout' }),
      record(5, { kind: 'none' }),
    ]), name => frames[name]!)
    expect(metrics).toMatchObject({ darts: 3, detected: 3, correct: 3, wrong: 0, takeouts: 1, takeoutsDetected: 1, falseDarts: 0, falseTakeouts: 0 })
    expect(criteria(metrics).every(c => c.go === true)).toBe(true)
  })

  it('counts wrong fields, misses and false alarms against the labels', () => {
    const metrics = evaluateSession(session([
      record(0, undefined, { empty: true }),
      // The label says the first dart was a single 20: the pipeline (correctly) reads T20 → "wrong"
      record(1, { kind: 'darts', darts: [makeDart(20, 1)] }),
      // Labelled as nothing, but a dart landed → false alarm
      record(2, { kind: 'none' }),
      record(3),
      // A dart nobody noticed: no frame
      { id: 9, t: 3500, frame: null, events: [], truth: { kind: 'darts', darts: [makeDart(5, 1)] } },
      record(4, { kind: 'takeout' }),
    ]), name => frames[name]!)
    expect(metrics.darts).toBe(2)
    expect(metrics.detected).toBe(1)
    expect(metrics.wrong).toBe(1)
    expect(metrics.wrongNeighbour).toBe(1) // the single 20 is the field across the nearest wire
    expect(metrics.wrongErrorsMm[0]!).toBeGreaterThan(3)
    expect(metrics.falseDarts).toBe(1)
    expect(metrics.unlabelled).toBe(1)
    expect(metrics.takeoutsDetected).toBe(1)
    const table = criteria(metrics)
    expect(table.find(c => c.name === 'Dart-Ereignis erkannt')!.go).toBe(false)
    expect(table.find(c => c.name === 'Fehlalarme pro 50 Züge')!.go).toBe(false)
  })

  it('reports n/a without data', () => {
    const metrics = evaluateSession(session([record(0, undefined, { empty: true })]), name => frames[name]!)
    expect(criteria(metrics).every(c => c.go === null)).toBe(true)
  })
})
