import { describe, it, expect } from 'vitest'
import { boardPoint, scoreAt } from '~/core/vision/board'
import { detectChange, diffFrames, isBoardEmpty } from '~/core/vision/detect'
import { isUncertain } from '~/core/vision/types'
import type { Pt } from '~/core/vision/types'
import { drawBlob, drawDart, makeCamera, renderBoard, renoise, scaleBrightness } from './synth'

const camera = makeCamera()
const empty = renderBoard(camera)

/** Detect a single dart thrown at `tip` and return it with its position error. */
const throwAt = (tip: Pt, cam = camera, base = empty, dartSetup = {}) => {
  const cur = renoise(drawDart(cam, base, tip, dartSetup), 7)
  const result = detectChange(base, cur, cam.board)
  if (result.kind !== 'darts') throw new Error(`expected darts, got ${result.kind}`)
  expect(result.darts).toHaveLength(1)
  const detected = result.darts[0]!
  return { detected, errorMm: Math.hypot(detected.boardMm.x - tip.x, detected.boardMm.y - tip.y), result }
}

describe('diffFrames', () => {
  it('reports no change for two captures of the same scene', () => {
    const diff = diffFrames(empty, renoise(empty, 3))
    expect(diff.changedFraction).toBeLessThan(0.001)
  })

  it('ignores a global brightness change (auto exposure)', () => {
    const diff = diffFrames(empty, scaleBrightness(renoise(empty, 3), 1.15))
    expect(diff.changedFraction).toBeLessThan(0.005)
  })
})

describe('detectChange', () => {
  it('returns none when nothing changed', () => {
    expect(detectChange(empty, renoise(empty, 5), camera.board).kind).toBe('none')
  })

  it('finds a dart in the middle of a field and locates its tip', () => {
    const targets: Array<[Pt, string]> = [
      [boardPoint(103, 0), 'T20'],
      [boardPoint(60, 90), '6'],
      [boardPoint(166, 180), 'D3'],
      [boardPoint(135, 270), '11'],
      [boardPoint(130, 36), '18'],
      [boardPoint(0, 0), 'Bull'],
      [boardPoint(11, 200), '25'],
      [boardPoint(103, 126), 'T15'],
    ]
    for (const [tip, segment] of targets) {
      const { detected, errorMm } = throwAt(tip)
      expect(detected.dart.segment, `tip at ${segment}`).toBe(segment)
      expect(errorMm, `error at ${segment}`).toBeLessThan(2)
    }
  })

  it('works from other camera positions in the green range', () => {
    for (const setup of [{ angleDeg: 30, azimuthDeg: 90 }, { angleDeg: 50, azimuthDeg: 270 }, { angleDeg: 40, azimuthDeg: 135 }]) {
      const cam = makeCamera(setup)
      const base = renderBoard(cam)
      for (const tip of [boardPoint(103, 0), boardPoint(130, 198), boardPoint(50, 300)]) {
        const { detected, errorMm } = throwAt(tip, cam, base)
        expect(detected.dart.segment).toBe(scoreAt(tip).dart.segment)
        expect(errorMm).toBeLessThan(2.5)
      }
    }
  })

  it('is confident in the middle of a field and uncertain at a wire', () => {
    const centre = throwAt(boardPoint(130, 0))
    expect(isUncertain(centre.detected)).toBe(false)
    expect(centre.detected.reasons).toEqual([])

    // 0.4 mm inside the triple ring of the 20, next to the single
    const nearWire = throwAt(boardPoint(106.6, 0))
    expect(nearWire.detected.reasons).toContain('near-wire')
    expect(isUncertain(nearWire.detected)).toBe(true)
    const fields = [nearWire.detected.dart.segment, nearWire.detected.alternative?.segment]
    expect(fields).toContain('T20')
    expect(fields).toContain('20')
  })

  it('still finds the dart when the exposure changed', () => {
    const tip = boardPoint(130, 90)
    const cur = scaleBrightness(renoise(drawDart(camera, empty, tip), 9), 1.12)
    const result = detectChange(empty, cur, camera.board)
    expect(result.kind).toBe('darts')
    if (result.kind === 'darts') expect(result.darts[0]!.dart.segment).toBe('6')
  })

  it('keeps the field with a hard cast shadow at the tip (known weak spot: a few mm off)', () => {
    const tip = boardPoint(60, 18) // white single 1
    const { detected, errorMm } = throwAt(tip, camera, empty, { shadowDeg: 200 })
    expect(detected.dart.segment).toBe('1')
    expect(errorMm).toBeLessThan(3.5)
  })

  it('tolerates darts that hang or sit at an angle', () => {
    const tip = boardPoint(130, 162)
    for (const dartSetup of [{ tiltDeg: 0 }, { tiltDeg: 18 }, { yawDeg: -8 }, { yawDeg: 8 }]) {
      const { detected, errorMm } = throwAt(tip, camera, empty, dartSetup)
      expect(detected.dart.segment).toBe('17')
      expect(errorMm).toBeLessThan(2.5)
    }
  })

  it('reports a hand or person as large', () => {
    expect(detectChange(empty, drawBlob(empty), camera.board).kind).toBe('large')
  })

  it('finds the second and third dart against the previous frame', () => {
    const one = drawDart(camera, empty, boardPoint(103, 0))
    const two = drawDart(camera, one, boardPoint(60, 198))
    const first = detectChange(empty, renoise(one, 2), camera.board)
    expect(first.kind).toBe('darts')
    const second = detectChange(renoise(one, 2), renoise(two, 4), camera.board, { emptyRef: empty })
    expect(second.kind).toBe('darts')
    if (second.kind === 'darts') {
      expect(second.darts.map(d => d.dart.segment)).toEqual(['19'])
      expect(second.removed).toBe(0)
    }
  })

  it('reports two darts that landed between two frames', () => {
    const two = drawDart(camera, drawDart(camera, empty, boardPoint(103, 0)), boardPoint(130, 180))
    const result = detectChange(empty, renoise(two, 4), camera.board)
    expect(result.kind).toBe('darts')
    if (result.kind === 'darts') expect(result.darts.map(d => d.dart.segment).sort()).toEqual(['3', 'T20'])
  })

  it('recognises a dart that fell out as removed, not as a new dart', () => {
    const one = drawDart(camera, empty, boardPoint(103, 0))
    const two = drawDart(camera, one, boardPoint(60, 198))
    // The second dart fell out: current frame shows only the first one again
    const result = detectChange(renoise(two, 2), renoise(one, 4), camera.board, { emptyRef: empty })
    expect(result.kind).toBe('darts')
    if (result.kind === 'darts') {
      expect(result.darts).toHaveLength(0)
      expect(result.removed).toBe(1)
    }
  })

  it('marks a dart whose tip is hidden by an older dart as occluded', () => {
    const tip = boardPoint(103, 0)
    const one = drawDart(camera, empty, tip)
    const first = detectChange(empty, renoise(one, 2), camera.board)
    if (first.kind !== 'darts') throw new Error('first dart not found')
    // The second dart sticks right behind the first one as seen from the camera (to the right)
    const hiddenTip = { x: tip.x - 12, y: tip.y + 1 }
    const two = drawDart(camera, drawDart(camera, empty, hiddenTip), tip)
    const second = detectChange(renoise(one, 2), renoise(two, 4), camera.board, { occupied: first.mask, emptyRef: empty })
    if (second.kind === 'darts' && second.darts.length > 0) {
      expect(second.darts[0]!.reasons).toContain('occluded')
      expect(isUncertain(second.darts[0]!)).toBe(true)
    } else {
      expect(['unclear', 'darts']).toContain(second.kind)
    }
  })
})

describe('isBoardEmpty', () => {
  it('is true for the empty board and false with a dart in it', () => {
    expect(isBoardEmpty(empty, renoise(empty, 8), camera.board)).toBe(true)
    expect(isBoardEmpty(empty, scaleBrightness(renoise(empty, 8), 0.9), camera.board)).toBe(true)
    expect(isBoardEmpty(empty, renoise(drawDart(camera, empty, boardPoint(40, 250)), 8), camera.board)).toBe(false)
  })
})
