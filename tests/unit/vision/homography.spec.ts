import { describe, it, expect } from 'vitest'
import { CALIBRATION_BOARD_POINTS, boardPoint } from '~/core/vision/board'
import { applyHomography, calibrateBoard, invertHomography, solveHomography } from '~/core/vision/homography'
import type { Pt } from '~/core/vision/types'
import { makeCamera } from './synth'

describe('solveHomography', () => {
  it('maps the four source points onto the targets and inverts cleanly', () => {
    const src: Pt[] = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]
    const dst: Pt[] = [{ x: 10, y: 20 }, { x: 210, y: 40 }, { x: 180, y: 260 }, { x: 30, y: 200 }]
    const H = solveHomography(src, dst)!
    src.forEach((point, i) => {
      const mapped = applyHomography(H, point)
      expect(mapped.x).toBeCloseTo(dst[i]!.x, 6)
      expect(mapped.y).toBeCloseTo(dst[i]!.y, 6)
    })
    const back = applyHomography(invertHomography(H)!, { x: 180, y: 260 })
    expect(back.x).toBeCloseTo(100, 6)
    expect(back.y).toBeCloseTo(100, 6)
  })

  it('returns null for degenerate input', () => {
    const line: Pt[] = [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }]
    expect(solveHomography(line, line)).toBeNull()
  })
})

describe('calibrateBoard', () => {
  it('recovers focal length, camera angle and shaft direction from the four taps', () => {
    for (const setup of [{ angleDeg: 30, azimuthDeg: 90 }, { angleDeg: 45, azimuthDeg: 250 }, { angleDeg: 40, azimuthDeg: 150, f: 1400, width: 1920, height: 1080, distanceMm: 900 }]) {
      const camera = makeCamera(setup)
      const { pose } = camera.board
      expect(pose.focalFromHomography).toBe(true)
      expect(pose.f / camera.pose.f).toBeCloseTo(1, 2)
      expect(pose.angleDeg).toBeCloseTo(setup.angleDeg, 0)

      // A point above the board projects where the true camera puts it
      const tip = boardPoint(100, 40)
      const shaft = camera.board.shaftAt(tip)
      const truth = makeCamera(setup).board.shaftAt(tip)
      expect(shaft.dir.x).toBeCloseTo(truth.dir.x, 6)
      expect(shaft.lengthPx).toBeGreaterThan(30)
    }
  })

  it('maps between image and board in both directions', () => {
    const camera = makeCamera()
    CALIBRATION_BOARD_POINTS.forEach((mm, i) => {
      const px = camera.board.toImage(mm)
      expect(px.x).toBeCloseTo(camera.calibration.points[i]!.x, 4)
      const back = camera.board.toBoard(px)
      expect(back.x).toBeCloseTo(mm.x, 4)
      expect(back.y).toBeCloseTo(mm.y, 4)
    })
  })

  it('rates the setup: green in range, yellow at the edge, red when frontal, far away or cut off', () => {
    expect(makeCamera({ angleDeg: 40 }).board.quality.level).toBe('green')
    expect(makeCamera({ angleDeg: 22 }).board.quality.level).toBe('yellow')
    expect(makeCamera({ angleDeg: 57, distanceMm: 550 }).board.quality.angleLevel).toBe('yellow')
    expect(makeCamera({ angleDeg: 5 }).board.quality.level).toBe('red')
    expect(makeCamera({ angleDeg: 70 }).board.quality.level).toBe('red')

    const far = makeCamera({ angleDeg: 40, distanceMm: 2000 }).board.quality
    expect(far.resolutionLevel).toBe('red')
    expect(far.level).toBe('red')

    const cutOff = makeCamera({ angleDeg: 40, distanceMm: 350 }).board.quality
    expect(cutOff.boardInFrame).toBe(false)
    expect(cutOff.level).toBe('red')
  })

  it('reports resolution on the worse axis', () => {
    // f / distance = 1.33 px/mm frontal; foreshortened by cos(40°) across
    expect(makeCamera({ angleDeg: 40 }).board.quality.pxPerMm).toBeCloseTo(1000 / 750 * Math.cos(40 * Math.PI / 180), 1)
  })

  it('falls back to a typical focal length for a frontal view', () => {
    const { pose } = makeCamera({ angleDeg: 0 }).board
    expect(pose.focalFromHomography).toBe(false)
    expect(pose.angleDeg).toBeLessThan(5)
  })

  it('rejects crossed or mirrored taps', () => {
    const { calibration } = makeCamera()
    const [a, b, c, d] = calibration.points
    expect(calibrateBoard({ ...calibration, points: [a, c, b, d] })).toBeNull()
    expect(calibrateBoard({ ...calibration, points: [d, c, b, a] })).toBeNull()
  })

  it('cuts out a region that holds the board and the darts sticking in it', () => {
    const camera = makeCamera()
    const { roi } = camera.board
    const inside = (p: Pt) => p.x >= roi.x && p.y >= roi.y && p.x <= roi.x + roi.width && p.y <= roi.y + roi.height
    for (let deg = 0; deg < 360; deg += 30) {
      const mm = boardPoint(170, deg)
      const tip = camera.board.toImage(mm)
      const shaft = camera.board.shaftAt(mm)
      expect(inside(tip)).toBe(true)
      expect(inside({ x: tip.x + shaft.dir.x * shaft.lengthPx, y: tip.y + shaft.dir.y * shaft.lengthPx })).toBe(true)
    }
    expect(roi.x).toBeGreaterThanOrEqual(0)
    expect(roi.x + roi.width).toBeLessThanOrEqual(camera.width)
    expect(roi.y + roi.height).toBeLessThanOrEqual(camera.height)
  })
})
