/**
 * Synthetic camera, board and darts for the vision tests: a pinhole camera looks
 * at a rendered board, darts are drawn as thick 3D lines. Not photorealistic on
 * purpose; it checks geometry and the pipeline's plumbing, not real-world accuracy.
 */
import type { BoardCalibration, Pt, RoiFrame } from '~/core/vision/types'
import type { CalibratedBoard, CameraPose } from '~/core/vision/homography'
import { calibrateBoard, projectBoardPoint } from '~/core/vision/homography'
import { CALIBRATION_BOARD_POINTS, scoreAt } from '~/core/vision/board'

type Vec3 = [number, number, number]
const normalize = (a: Vec3): Vec3 => {
  const n = Math.hypot(a[0], a[1], a[2])
  return [a[0] / n, a[1] / n, a[2] / n]
}
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

export interface CameraSetup {
  /** Angle between the board normal and the camera. */
  angleDeg?: number
  /** Where the camera stands, clockwise from 12 o'clock (90 = to the right of the board). */
  azimuthDeg?: number
  distanceMm?: number
  f?: number
  width?: number
  height?: number
}

export interface SynthCamera {
  pose: CameraPose
  calibration: BoardCalibration
  board: CalibratedBoard
  width: number
  height: number
}

export const makeCamera = (setup: CameraSetup = {}): SynthCamera => {
  const { angleDeg = 40, azimuthDeg = 90, distanceMm = 750, f = 1000, width = 1280, height = 720 } = setup
  const a = angleDeg * Math.PI / 180
  const az = azimuthDeg * Math.PI / 180
  const centre: Vec3 = [distanceMm * Math.sin(a) * Math.sin(az), -distanceMm * Math.sin(a) * Math.cos(az), -distanceMm * Math.cos(a)]
  const zc = normalize([-centre[0], -centre[1], -centre[2]])
  const xc = normalize(cross([0, 1, 0], zc))
  const yc = cross(zc, xc)
  const pose: CameraPose = {
    f,
    focalFromHomography: true,
    cx: width / 2,
    cy: height / 2,
    r1: [xc[0], yc[0], zc[0]],
    r2: [xc[1], yc[1], zc[1]],
    r3: [xc[2], yc[2], zc[2]],
    t: [-dot(xc, centre), -dot(yc, centre), -dot(zc, centre)],
    angleDeg,
  }
  const points = CALIBRATION_BOARD_POINTS.map(p => projectBoardPoint(pose, p.x, p.y, 0)) as [Pt, Pt, Pt, Pt]
  const calibration: BoardCalibration = { points, imageWidth: width, imageHeight: height }
  const board = calibrateBoard(calibration)
  if (!board) throw new Error('synthetic calibration failed')
  return { pose, calibration, board, width, height }
}

/** Deterministic noise so tests do not flake. */
const makeNoise = (seed: number) => {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

const fieldColour = (mm: Pt): [number, number, number] => {
  const r = Math.hypot(mm.x, mm.y)
  if (r > 225) return [205, 195, 175] // wall
  if (r > 170) return [28, 28, 30] // number ring
  const hit = scoreAt(mm)
  if (hit.wireDistanceMm < 0.7) return [175, 175, 180] // wire
  const index = Math.floor((((Math.atan2(mm.x, -mm.y) * 180 / Math.PI + 9) % 360 + 360) % 360) / 18)
  const even = index % 2 === 0
  if (hit.dart.score === 25) return hit.dart.multiplier === 2 ? [200, 40, 40] : [30, 140, 60]
  if (hit.dart.multiplier > 1) return even ? [200, 40, 40] : [30, 140, 60]
  return even ? [35, 35, 38] : [225, 215, 185]
}

/** The empty board as seen by the camera, cut out to the pipeline's ROI. */
export const renderBoard = (camera: SynthCamera, noiseSeed = 1, noise = 3): RoiFrame => {
  const { roi } = camera.board
  const data = new Uint8ClampedArray(roi.width * roi.height * 4)
  const random = makeNoise(noiseSeed)
  for (let y = 0; y < roi.height; y++) {
    for (let x = 0; x < roi.width; x++) {
      const colour = fieldColour(camera.board.toBoard({ x: roi.x + x + 0.5, y: roi.y + y + 0.5 }))
      const p = (y * roi.width + x) * 4
      const n = (random() - 0.5) * 2 * noise
      data[p] = colour[0] + n
      data[p + 1] = colour[1] + n
      data[p + 2] = colour[2] + n
      data[p + 3] = 255
    }
  }
  return { ...roi, data }
}

export const cloneFrame = (frame: RoiFrame): RoiFrame => ({ ...frame, data: new Uint8ClampedArray(frame.data) })

/** Same frame with fresh sensor noise (two captures of one scene are never identical). */
export const renoise = (frame: RoiFrame, seed: number, noise = 3): RoiFrame => {
  const out = cloneFrame(frame)
  const random = makeNoise(seed)
  for (let p = 0; p < out.data.length; p += 4) {
    const n = (random() - 0.5) * 2 * noise
    out.data[p] = out.data[p]! + n
    out.data[p + 1] = out.data[p + 1]! + n
    out.data[p + 2] = out.data[p + 2]! + n
  }
  return out
}

export const scaleBrightness = (frame: RoiFrame, gain: number): RoiFrame => {
  const out = cloneFrame(frame)
  for (let p = 0; p < out.data.length; p += 4) {
    out.data[p] = out.data[p]! * gain
    out.data[p + 1] = out.data[p + 1]! * gain
    out.data[p + 2] = out.data[p + 2]! * gain
  }
  return out
}

/** Shift the picture by whole pixels (camera bumped). */
export const shiftFrame = (frame: RoiFrame, dx: number, dy: number): RoiFrame => {
  const out = cloneFrame(frame)
  for (let y = 0; y < frame.height; y++) {
    for (let x = 0; x < frame.width; x++) {
      const sx = Math.min(frame.width - 1, Math.max(0, x - dx))
      const sy = Math.min(frame.height - 1, Math.max(0, y - dy))
      const from = (sy * frame.width + sx) * 4
      const to = (y * frame.width + x) * 4
      out.data[to] = frame.data[from]!
      out.data[to + 1] = frame.data[from + 1]!
      out.data[to + 2] = frame.data[from + 2]!
    }
  }
  return out
}

export interface DartSetup {
  /** Flight above the tip by this angle. */
  tiltDeg?: number
  /** Sideways angle. */
  yawDeg?: number
  /** Draw a cast shadow on the board in this direction (degrees clockwise from 12 o'clock). */
  shadowDeg?: number
}

const disc = (frame: RoiFrame, cx: number, cy: number, radius: number, paint: (p: number) => void) => {
  const r = Math.max(0.6, radius)
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (x < 0 || y < 0 || x >= frame.width || y >= frame.height) continue
      if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) paint((y * frame.width + x) * 4)
    }
  }
}

/** Draw a dart whose tip sticks in the board at `tipMm`. Returns a new frame. */
export const drawDart = (camera: SynthCamera, frame: RoiFrame, tipMm: Pt, setup: DartSetup = {}): RoiFrame => {
  const { tiltDeg = 8, yawDeg = 0, shadowDeg } = setup
  const out = cloneFrame(frame)
  const tilt = tiltDeg * Math.PI / 180
  const yaw = yawDeg * Math.PI / 180
  const dir = normalize([Math.sin(yaw), -Math.sin(tilt), -Math.cos(tilt) * Math.cos(yaw)])
  const { pose } = camera

  if (shadowDeg !== undefined) {
    const s = shadowDeg * Math.PI / 180
    for (let along = 0; along <= 70; along += 0.4) {
      const mm = { x: tipMm.x + Math.sin(s) * along, y: tipMm.y - Math.cos(s) * along }
      const px = camera.board.toImage(mm)
      disc(out, px.x - frame.x, px.y - frame.y, 2.5 * camera.board.quality.pxPerMm, (p) => {
        // Mark via alpha so overlapping discs darken only once
        if (out.data[p + 3] === 255) {
          out.data[p] = out.data[p]! * 0.65
          out.data[p + 1] = out.data[p + 1]! * 0.65
          out.data[p + 2] = out.data[p + 2]! * 0.65
          out.data[p + 3] = 254
        }
      })
    }
    for (let p = 3; p < out.data.length; p += 4) out.data[p] = 255
  }

  const parts: Array<{ from: number; to: number; radius: number; colour: [number, number, number] }> = [
    // The tip part starts one radius in, so the round cap ends exactly at the tip
    { from: 1.1, to: 25, radius: 1.1, colour: [185, 185, 190] },
    { from: 25, to: 75, radius: 3.4, colour: [160, 135, 80] },
    { from: 75, to: 115, radius: 2.2, colour: [70, 80, 170] },
    { from: 115, to: 150, radius: 12, colour: [235, 120, 40] },
  ]
  for (const part of parts) {
    for (let along = part.from; along <= part.to; along += 0.3) {
      const X = tipMm.x + dir[0] * along
      const Y = tipMm.y + dir[1] * along
      const Z = dir[2] * along
      const px = projectBoardPoint(pose, X, Y, Z)
      const depth = pose.r1[2] * X + pose.r2[2] * Y + pose.r3[2] * Z + pose.t[2]
      disc(out, px.x - frame.x, px.y - frame.y, part.radius * pose.f / depth, (p) => {
        out.data[p] = part.colour[0]
        out.data[p + 1] = part.colour[1]
        out.data[p + 2] = part.colour[2]
      })
    }
  }
  return out
}

/** Cover a large part of the picture (hand or person in front of the board). */
export const drawBlob = (frame: RoiFrame, fraction = 0.4): RoiFrame => {
  const out = cloneFrame(frame)
  const rows = Math.floor(frame.height * fraction)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < frame.width; x++) {
      const p = (y * frame.width + x) * 4
      out.data[p] = 190
      out.data[p + 1] = 150
      out.data[p + 2] = 130
    }
  }
  return out
}
