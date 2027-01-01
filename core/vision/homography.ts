/**
 * Plane homography between board millimetres and image pixels, plus the camera
 * pose that follows from it (square pixels, principal point = image centre).
 */
import type { BoardCalibration, Mat3, Pt, Rect } from './types'
import { CALIBRATION_BOARD_POINTS, DOUBLE_OUTER_R, boardPoint } from './board'

type Vec3 = [number, number, number]

/** Solve the 8x8 system for the homography that maps src[i] to dst[i]. Returns null if degenerate. */
export const solveHomography = (src: readonly Pt[], dst: readonly Pt[]): Mat3 | null => {
  if (src.length !== 4 || dst.length !== 4) return null
  const a: number[][] = []
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i]!
    const { x: u, y: v } = dst[i]!
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u])
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y, v])
  }
  // Gaussian elimination with partial pivoting
  for (let col = 0; col < 8; col++) {
    let pivot = col
    for (let row = col + 1; row < 8; row++) {
      if (Math.abs(a[row]![col]!) > Math.abs(a[pivot]![col]!)) pivot = row
    }
    if (Math.abs(a[pivot]![col]!) < 1e-10) return null
    ;[a[col], a[pivot]] = [a[pivot]!, a[col]!]
    for (let row = 0; row < 8; row++) {
      if (row === col) continue
      const factor = a[row]![col]! / a[col]![col]!
      if (factor === 0) continue
      for (let k = col; k < 9; k++) a[row]![k]! -= factor * a[col]![k]!
    }
  }
  const h = a.map((row, i) => row[8]! / row[i]!)
  if (h.some(value => !Number.isFinite(value))) return null
  return [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!, 1]
}

export const applyHomography = (m: Mat3, p: Pt): Pt => {
  const w = m[6] * p.x + m[7] * p.y + m[8]
  return { x: (m[0] * p.x + m[1] * p.y + m[2]) / w, y: (m[3] * p.x + m[4] * p.y + m[5]) / w }
}

export const invertHomography = (m: Mat3): Mat3 | null => {
  const [a, b, c, d, e, f, g, h, i] = m
  const A = e * i - f * h
  const B = -(d * i - f * g)
  const C = d * h - e * g
  const det = a * A + b * B + c * C
  if (Math.abs(det) < 1e-14 || !Number.isFinite(det)) return null
  return [
    A / det, (c * h - b * i) / det, (b * f - c * e) / det,
    B / det, (a * i - c * g) / det, (c * d - a * f) / det,
    C / det, (b * g - a * h) / det, (a * e - b * d) / det,
  ]
}

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s]
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const normalize = (a: Vec3): Vec3 => scale(a, 1 / Math.hypot(a[0], a[1], a[2]))

export interface CameraPose {
  /** Focal length in pixels. */
  f: number
  /** False if the view is too frontal to derive f; a typical phone value is used then. */
  focalFromHomography: boolean
  cx: number
  cy: number
  /** Board axes and translation in camera coordinates (board z points into the wall). */
  r1: Vec3
  r2: Vec3
  r3: Vec3
  t: Vec3
  /** Angle between the board normal and the line from the bull to the camera. */
  angleDeg: number
}

/** Darts hang a little: flight above the tip. */
const SHAFT_TILT_DEG = 8
const SHAFT: Vec3 = [0, -Math.sin(SHAFT_TILT_DEG * Math.PI / 180), -Math.cos(SHAFT_TILT_DEG * Math.PI / 180)]
export const DART_LENGTH_MM = 150

export const poseFromHomography = (H: Mat3, imageWidth: number, imageHeight: number): CameraPose => {
  const cx = imageWidth / 2
  const cy = imageHeight / 2
  // Columns with the principal point moved to the origin
  const col = (i: 0 | 1 | 2): Vec3 => [H[i] - cx * H[6 + i], H[3 + i] - cy * H[6 + i], H[6 + i]]
  const h1 = col(0)
  const h2 = col(1)
  const h3 = col(2)

  // r1 ⟂ r2 and |r1| = |r2| give two linear equations a + f² b = 0; least squares over both
  const a1 = h1[0] * h2[0] + h1[1] * h2[1]
  const b1 = h1[2] * h2[2]
  const a2 = h1[0] * h1[0] + h1[1] * h1[1] - h2[0] * h2[0] - h2[1] * h2[1]
  const b2 = h1[2] * h1[2] - h2[2] * h2[2]
  const f2 = -(a1 * b1 + a2 * b2) / (b1 * b1 + b2 * b2)
  const maxSide = Math.max(imageWidth, imageHeight)
  const focalFromHomography = Number.isFinite(f2) && f2 > (0.3 * maxSide) ** 2 && f2 < (5 * maxSide) ** 2
  const f = focalFromHomography ? Math.sqrt(f2) : 0.8 * maxSide

  const unK = (h: Vec3): Vec3 => [h[0] / f, h[1] / f, h[2]]
  const k1 = unK(h1)
  const k2 = unK(h2)
  const k3 = unK(h3)
  let lambda = (Math.hypot(...k1) + Math.hypot(...k2)) / 2
  if (k3[2] / lambda < 0) lambda = -lambda // board must be in front of the camera
  const r1 = normalize(scale(k1, 1 / lambda))
  const r2raw = scale(k2, 1 / lambda)
  const r2 = normalize(sub(r2raw, scale(r1, dot(r1, r2raw))))
  const r3 = cross(r1, r2)
  const t = scale(k3, 1 / lambda)

  // Camera centre in board coordinates: -Rᵀ t
  const camera: Vec3 = [-dot(r1, t), -dot(r2, t), -dot(r3, t)]
  const angleDeg = Math.atan2(Math.hypot(camera[0], camera[1]), Math.abs(camera[2])) * 180 / Math.PI

  return { f, focalFromHomography, cx, cy, r1, r2, r3, t, angleDeg }
}

/** Project a point in board space (mm, z into the wall) into the image. */
export const projectBoardPoint = (pose: CameraPose, x: number, y: number, z: number): Pt => {
  const { r1, r2, r3, t, f, cx, cy } = pose
  const X = r1[0] * x + r2[0] * y + r3[0] * z + t[0]
  const Y = r1[1] * x + r2[1] * y + r3[1] * z + t[1]
  const Z = r1[2] * x + r2[2] * y + r3[2] * z + t[2]
  return { x: f * X / Z + cx, y: f * Y / Z + cy }
}

export interface ShaftPrediction {
  /** Unit vector in the image from the tip towards the flight. */
  dir: Pt
  /** Projected length of a whole dart in pixels. */
  lengthPx: number
}

export type SetupLevel = 'green' | 'yellow' | 'red'

export interface SetupQuality {
  level: SetupLevel
  angleDeg: number
  /** Resolution on the worse axis at the bull. */
  pxPerMm: number
  boardInFrame: boolean
  angleLevel: SetupLevel
  resolutionLevel: SetupLevel
}

export interface CalibratedBoard {
  calibration: BoardCalibration
  /** Board mm → image px. */
  H: Mat3
  /** Image px → board mm. */
  Hinv: Mat3
  pose: CameraPose
  quality: SetupQuality
  toImage: (mm: Pt) => Pt
  toBoard: (px: Pt) => Pt
  shaftAt: (mm: Pt) => ShaftPrediction
  /** Cut-out that contains the board and every dart sticking in it. */
  roi: Rect
}

const worst = (a: SetupLevel, b: SetupLevel): SetupLevel =>
  a === 'red' || b === 'red' ? 'red' : a === 'yellow' || b === 'yellow' ? 'yellow' : 'green'

/** Smallest singular value of the homography's Jacobian at the bull. */
const resolutionAtBull = (H: Mat3): number => {
  const w = H[8]
  const x0 = H[2] / w
  const y0 = H[5] / w
  const j11 = (H[0] - x0 * H[6]) / w
  const j12 = (H[1] - x0 * H[7]) / w
  const j21 = (H[3] - y0 * H[6]) / w
  const j22 = (H[4] - y0 * H[7]) / w
  const s = j11 * j11 + j12 * j12 + j21 * j21 + j22 * j22
  const det = j11 * j22 - j12 * j21
  const disc = Math.sqrt(Math.max(0, s * s - 4 * det * det))
  return Math.sqrt(Math.max(0, (s - disc) / 2))
}

export const assessSetup = (H: Mat3, pose: CameraPose, imageWidth: number, imageHeight: number): SetupQuality => {
  const angleDeg = pose.angleDeg
  const pxPerMm = resolutionAtBull(H)

  let boardInFrame = true
  for (let deg = 0; deg < 360; deg += 10) {
    const p = applyHomography(H, boardPoint(DOUBLE_OUTER_R, deg))
    if (!(p.x >= 0 && p.y >= 0 && p.x <= imageWidth - 1 && p.y <= imageHeight - 1)) boardInFrame = false
  }

  const angleLevel: SetupLevel = angleDeg >= 25 && angleDeg <= 55 ? 'green' : angleDeg >= 20 && angleDeg <= 60 ? 'yellow' : 'red'
  const resolutionLevel: SetupLevel = pxPerMm >= 1.0 ? 'green' : pxPerMm >= 0.8 ? 'yellow' : 'red'
  const level = boardInFrame ? worst(angleLevel, resolutionLevel) : 'red'
  return { level, angleDeg, pxPerMm, boardInFrame, angleLevel, resolutionLevel }
}

/** True if the four taps form a convex quadrilateral in board order (no crossed or collapsed corners). */
const isConvexClockwise = (p: readonly Pt[]): boolean => {
  for (let i = 0; i < 4; i++) {
    const a = p[i]!
    const b = p[(i + 1) % 4]!
    const c = p[(i + 2) % 4]!
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) <= 0) return false
  }
  return true
}

/** Build everything the pipeline needs from the four taps. Returns null for unusable taps. */
export const calibrateBoard = (calibration: BoardCalibration): CalibratedBoard | null => {
  if (!isConvexClockwise(calibration.points)) return null
  const H = solveHomography(CALIBRATION_BOARD_POINTS, calibration.points)
  const Hinv = H && invertHomography(H)
  if (!H || !Hinv) return null
  const { imageWidth, imageHeight } = calibration
  const pose = poseFromHomography(H, imageWidth, imageHeight)
  const quality = assessSetup(H, pose, imageWidth, imageHeight)

  const toImage = (mm: Pt): Pt => applyHomography(H, mm)
  const toBoard = (px: Pt): Pt => applyHomography(Hinv, px)
  const shaftAt = (mm: Pt): ShaftPrediction => {
    const tip = projectBoardPoint(pose, mm.x, mm.y, 0)
    const end = projectBoardPoint(pose, mm.x + SHAFT[0] * DART_LENGTH_MM, mm.y + SHAFT[1] * DART_LENGTH_MM, SHAFT[2] * DART_LENGTH_MM)
    const dx = end.x - tip.x
    const dy = end.y - tip.y
    const lengthPx = Math.hypot(dx, dy)
    return lengthPx < 1e-6 ? { dir: { x: 0, y: -1 }, lengthPx: 0 } : { dir: { x: dx / lengthPx, y: dy / lengthPx }, lengthPx }
  }

  // ROI: the board plus the darts that stick out of it towards the camera
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const grow = (p: Pt) => {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y)
  }
  for (let deg = 0; deg < 360; deg += 10) {
    const mm = boardPoint(DOUBLE_OUTER_R + 8, deg)
    const tip = toImage(mm)
    grow(tip)
    const shaft = shaftAt(mm)
    grow({ x: tip.x + shaft.dir.x * shaft.lengthPx * 1.15, y: tip.y + shaft.dir.y * shaft.lengthPx * 1.15 })
  }
  const margin = 6
  const x = Math.max(0, Math.floor(minX - margin))
  const y = Math.max(0, Math.floor(minY - margin))
  const roi: Rect = {
    x,
    y,
    width: Math.max(1, Math.min(imageWidth, Math.ceil(maxX + margin)) - x),
    height: Math.max(1, Math.min(imageHeight, Math.ceil(maxY + margin)) - y),
  }

  return { calibration, H, Hinv, pose, quality, toImage, toBoard, shaftAt, roi }
}
