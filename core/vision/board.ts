/**
 * Dartboard geometry in millimetres (steel board, standard dimensions).
 * Origin is the bull, x to the right, y down; angles run clockwise from 12 o'clock.
 */
import type { Dart } from '~/core/game/types'
import { calculateDartValue, getDartSegment } from '~/core/game/validation'
import type { Pt } from './types'

export const BULL_INNER_R = 6.35
export const BULL_OUTER_R = 15.9
export const TRIPLE_INNER_R = 99
export const TRIPLE_OUTER_R = 107
export const DOUBLE_INNER_R = 162
export const DOUBLE_OUTER_R = 170

/** Ring wires from the centre outwards. */
export const RING_RADII = [BULL_INNER_R, BULL_OUTER_R, TRIPLE_INNER_R, TRIPLE_OUTER_R, DOUBLE_INNER_R, DOUBLE_OUTER_R] as const

/** Segment numbers clockwise, starting with the 20 at the top. */
export const SEGMENT_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5] as const

const SEGMENT_DEG = 18
const DEG = Math.PI / 180

/** Point on the board at `radius` mm and `deg` degrees clockwise from 12 o'clock. */
export const boardPoint = (radius: number, deg: number): Pt => ({
  x: radius * Math.sin(deg * DEG),
  y: -radius * Math.cos(deg * DEG),
})

/** Calibration targets: outer double wire at the wires 20|1, 6|10, 3|19, 11|14. */
export const CALIBRATION_ANGLES = [9, 99, 189, 279] as const
export const CALIBRATION_LABELS = ['20 | 1', '6 | 10', '3 | 19', '11 | 14'] as const
export const CALIBRATION_BOARD_POINTS: [Pt, Pt, Pt, Pt] = [
  boardPoint(DOUBLE_OUTER_R, 9),
  boardPoint(DOUBLE_OUTER_R, 99),
  boardPoint(DOUBLE_OUTER_R, 189),
  boardPoint(DOUBLE_OUTER_R, 279),
]

export const makeDart = (score: number, multiplier: 1 | 2 | 3): Dart => ({
  score,
  multiplier,
  totalValue: calculateDartValue(score, multiplier),
  segment: getDartSegment(score, multiplier),
})

export const MISS: Dart = makeDart(0, 1)

/** Index into SEGMENT_ORDER for a clockwise angle in degrees. */
const segmentIndexAt = (deg: number): number => Math.floor((((deg + 9) % 360) + 360) % 360 / SEGMENT_DEG) % 20

/** Ring band index: 0 bull, 1 outer bull, 2 inner single, 3 triple, 4 outer single, 5 double, 6 outside. */
const bandAt = (r: number): number => {
  let band = 0
  while (band < RING_RADII.length && r > RING_RADII[band]!) band++
  return band
}

const fieldFor = (band: number, segmentIndex: number): Dart => {
  const n = SEGMENT_ORDER[segmentIndex]!
  switch (band) {
    case 0: return makeDart(25, 2)
    case 1: return makeDart(25, 1)
    case 3: return makeDart(n, 3)
    case 5: return makeDart(n, 2)
    case 6: return MISS
    default: return makeDart(n, 1)
  }
}

export interface BoardHit {
  dart: Dart
  /** Distance to the nearest wire in mm. */
  wireDistanceMm: number
  /** Field on the other side of that wire. */
  neighbour: Dart
}

export const scoreAt = (pt: Pt): BoardHit => {
  const r = Math.hypot(pt.x, pt.y)
  const deg = (Math.atan2(pt.x, -pt.y) / DEG + 360) % 360
  const band = bandAt(r)
  const segmentIndex = segmentIndexAt(deg)
  const dart = fieldFor(band, segmentIndex)

  // Nearest ring wire
  let ringDistance = Infinity
  let ringNeighbourBand = band
  RING_RADII.forEach((radius, i) => {
    const distance = Math.abs(r - radius)
    if (distance < ringDistance) {
      ringDistance = distance
      // Wire i separates band i (inside) from band i + 1 (outside)
      ringNeighbourBand = r > radius ? i : i + 1
    }
  })

  // Nearest radial wire (they only exist between the outer bull and the double ring)
  let radialDistance = Infinity
  let radialNeighbourIndex = segmentIndex
  if (band >= 2 && band <= 5) {
    const inSegment = (((deg + 9) % SEGMENT_DEG) + SEGMENT_DEG) % SEGMENT_DEG // 0..18 from the counter-clockwise wire
    const toPrev = inSegment
    const toNext = SEGMENT_DEG - inSegment
    const offsetDeg = Math.min(toPrev, toNext)
    radialDistance = r * Math.sin(offsetDeg * DEG)
    radialNeighbourIndex = (segmentIndex + (toPrev < toNext ? 19 : 1)) % 20
  }

  if (radialDistance < ringDistance) {
    return { dart, wireDistanceMm: radialDistance, neighbour: fieldFor(band, radialNeighbourIndex) }
  }
  return { dart, wireDistanceMm: ringDistance, neighbour: fieldFor(ringNeighbourBand, segmentIndex) }
}

export const sameField = (a: Dart, b: Dart): boolean => a.score === b.score && a.multiplier === b.multiplier

/**
 * Shortest distance in mm from `pt` to the field `target` (0 if `pt` is inside it).
 * Coarse polar search, meant for offline evaluation only.
 */
export const distanceToField = (pt: Pt, target: Dart): number => {
  if (sameField(scoreAt(pt).dart, target)) return 0
  let best = Infinity
  for (let r = 0.5; r <= 200; r += 0.5) {
    for (let deg = 0.25; deg < 360; deg += 0.5) {
      const candidate = boardPoint(r, deg)
      const distance = Math.hypot(candidate.x - pt.x, candidate.y - pt.y)
      if (distance < best && sameField(scoreAt(candidate).dart, target)) best = distance
    }
  }
  return best
}
