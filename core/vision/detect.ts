/**
 * Difference-image detection: what changed between two quiet frames, and if it
 * is a dart, where its tip sits on the board.
 *
 * All thresholds live in `DetectOptions`; the defaults are educated guesses and
 * are meant to be tuned against real recordings (`npm run vision:eval`).
 */
import type { DartReason, DetectedDart, Pt, RoiFrame } from './types'
import type { CalibratedBoard } from './homography'
import { scoreAt } from './board'
import { boxBlur3, close3, connectedComponents, luma, median, pca } from './image'
import type { Component } from './image'

export interface DetectOptions {
  /** Threshold = clamp(noiseFactor * median(diff) + thresholdOffset, minThreshold, maxThreshold). */
  noiseFactor: number
  thresholdOffset: number
  minThreshold: number
  maxThreshold: number
  /** Shadow: darker by this ratio range with nearly unchanged colour, on a bright enough background. */
  shadowMinRatio: number
  shadowMaxRatio: number
  shadowMinLuma: number
  shadowChromaTolerance: number
  /** Share of changed pixels above which the change is a hand or a person. */
  largeFraction: number
  /** Areas in mm² on the board (scaled with the measured px/mm). */
  minAreaMm2: number
  seedAreaMm2: number
  unclearAreaMm2: number
  minElongation: number
  maxAxisDeviationDeg: number
  /** Accepted length relative to the predicted projected dart length. */
  minLengthRatio: number
  maxLengthRatio: number
  /** Half width of the corridor along the axis in which the tip is searched. */
  tipCorridorPx: number
  tipMaxGapPx: number
  /** The thin tip is followed beyond the mask while the difference stays above threshold * tipLowLevel ... */
  tipLowLevel: number
  /** ... for at most this distance on the board. */
  tipExtendMm: number
  /** Distance to a wire below which confidence drops, and by how much at the wire itself. */
  wirePenaltyMm: number
  wirePenalty: number
  occludedPenalty: number
  shadowPenalty: number
  weakShapePenalty: number
  shadowFractionLimit: number
}

export const DEFAULT_DETECT_OPTIONS: DetectOptions = {
  noiseFactor: 4,
  thresholdOffset: 10,
  minThreshold: 22,
  maxThreshold: 70,
  shadowMinRatio: 0.4,
  shadowMaxRatio: 0.95,
  shadowMinLuma: 50,
  shadowChromaTolerance: 0.035,
  largeFraction: 0.12,
  minAreaMm2: 8,
  seedAreaMm2: 40,
  unclearAreaMm2: 120,
  minElongation: 3,
  maxAxisDeviationDeg: 40,
  minLengthRatio: 0.3,
  maxLengthRatio: 1.5,
  tipCorridorPx: 2,
  tipMaxGapPx: 4,
  tipLowLevel: 0.45,
  tipExtendMm: 35,
  wirePenaltyMm: 3,
  wirePenalty: 0.5,
  occludedPenalty: 0.4,
  shadowPenalty: 0.15,
  weakShapePenalty: 0.2,
  shadowFractionLimit: 0.35,
}

export interface FrameDiff {
  width: number
  height: number
  /** Blurred per-pixel difference (max over the colour channels). */
  diff: Uint8Array
  /** Changed pixels that are not shadow, small gaps closed. */
  mask: Uint8Array
  /** Changed pixels that look like shadow. */
  shadow: Uint8Array
  threshold: number
  /** Share of changed pixels (solid + shadow). */
  changedFraction: number
}

/** Difference of two equally sized cut-outs after matching overall brightness. */
export const diffFrames = (ref: RoiFrame, cur: RoiFrame, opts: DetectOptions = DEFAULT_DETECT_OPTIONS): FrameDiff => {
  const { width, height } = ref
  const n = width * height
  if (cur.width !== width || cur.height !== height) throw new Error('Frames must have the same size')

  // Brightness match against auto exposure: ratio of the median luminance
  const lumaRef = new Uint8Array(n)
  const lumaCur = new Uint8Array(n)
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    lumaRef[i] = luma(ref.data[p]!, ref.data[p + 1]!, ref.data[p + 2]!)
    lumaCur[i] = luma(cur.data[p]!, cur.data[p + 1]!, cur.data[p + 2]!)
  }
  const medianCur = median(lumaCur)
  const gain = medianCur > 0 ? Math.min(1.5, Math.max(0.67, median(lumaRef) / medianCur)) : 1

  const raw = new Uint8Array(n)
  const shadowLike = new Uint8Array(n)
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r1 = ref.data[p]!
    const g1 = ref.data[p + 1]!
    const b1 = ref.data[p + 2]!
    const r2 = cur.data[p]! * gain
    const g2 = cur.data[p + 1]! * gain
    const b2 = cur.data[p + 2]! * gain
    const d = Math.max(Math.abs(r1 - r2), Math.abs(g1 - g2), Math.abs(b1 - b2))
    raw[i] = d > 255 ? 255 : d

    const l1 = lumaRef[i]!
    if (l1 >= opts.shadowMinLuma) {
      const ratio = (lumaCur[i]! * gain) / l1
      if (ratio >= opts.shadowMinRatio && ratio <= opts.shadowMaxRatio) {
        const s1 = r1 + g1 + b1
        const s2 = r2 + g2 + b2
        if (s2 > 0
          && Math.abs(r1 / s1 - r2 / s2) < opts.shadowChromaTolerance
          && Math.abs(g1 / s1 - g2 / s2) < opts.shadowChromaTolerance) {
          shadowLike[i] = 1
        }
      }
    }
  }

  const diff = boxBlur3(raw, width, height)
  const threshold = Math.min(opts.maxThreshold, Math.max(opts.minThreshold, opts.noiseFactor * median(diff) + opts.thresholdOffset))

  const solid = new Uint8Array(n)
  const shadow = new Uint8Array(n)
  let changed = 0
  for (let i = 0; i < n; i++) {
    if (diff[i]! <= threshold) continue
    changed++
    if (shadowLike[i]) shadow[i] = 1
    else solid[i] = 1
  }

  return { width, height, diff, mask: close3(solid, width, height), shadow, threshold, changedFraction: changed / n }
}

export type ChangeResult =
  | { kind: 'none' }
  /** Hand, person or anything else that covers a large part of the board. */
  | { kind: 'large' }
  | { kind: 'unclear' }
  | {
    kind: 'darts'
    darts: DetectedDart[]
    /** Dart-shaped changes that are gone compared to the empty board (a dart fell out). */
    removed: number
    /** Pixels of everything that changed, for occlusion checks of later darts. */
    mask: Uint8Array
  }

export interface ChangeContext {
  /** Pixels covered by darts that already stick in the board (same cut-out as the frames). */
  occupied?: Uint8Array
  /** The board without darts. Needed to tell a new dart from one that disappeared. */
  emptyRef?: RoiFrame
  /** Difference between the empty board and the current frame, if the caller computes it anyway. */
  emptyDiff?: () => FrameDiff
}

const sampleBilinear = (img: Uint8Array, width: number, height: number, x: number, y: number): number => {
  const x0 = Math.min(width - 2, Math.max(0, Math.floor(x)))
  const y0 = Math.min(height - 2, Math.max(0, Math.floor(y)))
  const fx = Math.min(1, Math.max(0, x - x0))
  const fy = Math.min(1, Math.max(0, y - y0))
  const i = y0 * width + x0
  return (img[i]! * (1 - fx) + img[i + 1]! * fx) * (1 - fy) + (img[i + width]! * (1 - fx) + img[i + width + 1]! * fx) * fy
}

const concatPixels = (parts: Component[]): Int32Array => {
  const out = new Int32Array(parts.reduce((sum, part) => sum + part.area, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part.pixels, offset)
    offset += part.area
  }
  return out
}

interface Candidate {
  pixels: Int32Array
  dart?: DetectedDart
  /** Too big to ignore, not shaped like a dart. */
  unclear: boolean
}

/**
 * Follow the object's axis against the shaft direction to its last pixel and
 * refine that end on the blurred difference image. Returns cut-out coordinates.
 */
export const locateTip = (
  pixels: Int32Array,
  diff: FrameDiff,
  axis: { cx: number; cy: number; ux: number; uy: number },
  sMin: number,
  length: number,
  /** How far beyond the last mask pixel the tip may be followed. */
  maxExtendPx: number,
  opts: DetectOptions = DEFAULT_DETECT_OPTIONS,
): { tip: Pt; ux: number; uy: number; lowerElongation: number } => {
  const { width, height } = diff
  let { cx, cy, ux, uy } = axis

  // Re-fit the line on the tip-side part only: the flight is wide and would skew it
  const limit = sMin + 0.5 * length
  let lowerElongation = 0
  const lower: number[] = []
  for (let k = 0; k < pixels.length; k++) {
    const i = pixels[k]!
    const x = i % width
    const y = (i - x) / width
    if ((x - cx) * ux + (y - cy) * uy <= limit) lower.push(i)
  }
  if (lower.length >= 12) {
    const fit = pca(lower, width)
    lowerElongation = fit.elongation
    if (fit.elongation >= 2.5) {
      const sign = fit.ux * ux + fit.uy * uy < 0 ? -1 : 1
      cx = fit.cx
      cy = fit.cy
      ux = fit.ux * sign
      uy = fit.uy * sign
    }
  }

  // Positions along the axis of all pixels inside the corridor
  const along: number[] = []
  const source = lower.length >= 12 ? lower : Array.from(pixels)
  for (const i of source) {
    const x = i % width
    const y = (i - x) / width
    const dx = x - cx
    const dy = y - cy
    if (Math.abs(dx * uy - dy * ux) <= opts.tipCorridorPx) along.push(dx * ux + dy * uy)
  }
  along.sort((a, b) => b - a)
  let s = along.length > 0 ? along[0]! : sMin
  for (let k = 1; k < along.length; k++) {
    if (s - along[k]! > opts.tipMaxGapPx) break
    s = along[k]!
  }

  // The steel tip is thin and often below the threshold. Follow the axis outwards on the
  // difference image with a lower level (hysteresis), bridging short gaps, then place
  // the end between the last sample above and the first below that level.
  const level = diff.threshold * opts.tipLowLevel
  const strength = (position: number): number => {
    const x = cx + ux * position
    const y = cy + uy * position
    return Math.max(
      sampleBilinear(diff.diff, width, height, x, y),
      sampleBilinear(diff.diff, width, height, x - uy, y + ux),
      sampleBilinear(diff.diff, width, height, x + uy, y - ux),
    )
  }
  const step = 0.5
  let lastAbove = s
  let valueAbove = strength(s)
  if (valueAbove >= level) {
    let gap = 0
    for (let position = s - step; position >= s - maxExtendPx && gap <= opts.tipMaxGapPx; position -= step) {
      const value = strength(position)
      if (value >= level) {
        lastAbove = position
        valueAbove = value
        gap = 0
      } else {
        gap += step
      }
    }
    // The blur smears the end over ~1 px. The true end is where the profile crosses
    // half of its strength just inside the object, not where it fades into the noise.
    let plateau = valueAbove
    for (let position = lastAbove; position <= lastAbove + 3; position += step) plateau = Math.max(plateau, strength(position))
    const half = Math.max(level, plateau / 2)
    let outerValue = strength(lastAbove - step)
    s = lastAbove
    for (let position = lastAbove; position <= lastAbove + 3; position += step) {
      const value = strength(position)
      if (value >= half) {
        const fraction = value - outerValue > 1e-6 ? Math.min(1, Math.max(0, (value - half) / (value - outerValue))) : 0
        s = position - step * fraction
        break
      }
      outerValue = value
    }
  }

  return { tip: { x: cx + ux * s, y: cy + uy * s }, ux, uy, lowerElongation }
}

const touchesOccupied = (occupied: Uint8Array, width: number, height: number, tip: Pt, ux: number, uy: number): boolean => {
  // Look at the tip and a few pixels beyond it: does the object end at an older dart?
  for (let step = 0; step <= 6; step++) {
    const px = tip.x - ux * step
    const py = tip.y - uy * step
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = Math.round(px + dx)
        const y = Math.round(py + dy)
        if (x >= 0 && y >= 0 && x < width && y < height && occupied[y * width + x]) return true
      }
    }
  }
  return false
}

const shadowFractionAround = (diff: FrameDiff, pixels: Int32Array): number => {
  const { width, height, shadow } = diff
  let minX = width
  let minY = height
  let maxX = 0
  let maxY = 0
  for (let k = 0; k < pixels.length; k++) {
    const i = pixels[k]!
    const x = i % width
    const y = (i - x) / width
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  let count = 0
  for (let y = Math.max(0, minY - 3); y <= Math.min(height - 1, maxY + 3); y++) {
    for (let x = Math.max(0, minX - 3); x <= Math.min(width - 1, maxX + 3); x++) {
      if (shadow[y * width + x]) count++
    }
  }
  return count / (count + pixels.length)
}

const assess = (
  pixels: Int32Array,
  diff: FrameDiff,
  roi: { x: number; y: number },
  board: CalibratedBoard,
  ctx: ChangeContext,
  opts: DetectOptions,
  unclearArea: number,
): Candidate => {
  const { width, height } = diff
  const fail: Candidate = { pixels, unclear: pixels.length >= unclearArea }
  const shape = pca(pixels, width)
  const toBoard = (x: number, y: number): Pt => board.toBoard({ x: roi.x + x + 0.5, y: roi.y + y + 0.5 })

  // Orient the axis from tip to flight using the predicted shaft direction
  const atCentre = board.shaftAt(toBoard(shape.cx, shape.cy))
  let ux = shape.ux
  let uy = shape.uy
  if (ux * atCentre.dir.x + uy * atCentre.dir.y < 0) {
    ux = -ux
    uy = -uy
  }
  let sMin = Infinity
  let sMax = -Infinity
  for (let k = 0; k < pixels.length; k++) {
    const i = pixels[k]!
    const x = i % width
    const s = (x - shape.cx) * ux + ((i - x) / width - shape.cy) * uy
    if (s < sMin) sMin = s
    if (s > sMax) sMax = s
  }
  const length = sMax - sMin

  const predicted = board.shaftAt(toBoard(shape.cx + ux * sMin, shape.cy + uy * sMin))
  const deviationDeg = Math.acos(Math.min(1, Math.max(-1, ux * predicted.dir.x + uy * predicted.dir.y))) * 180 / Math.PI
  const lengthRatio = predicted.lengthPx > 10 ? length / predicted.lengthPx : 0
  if (deviationDeg > opts.maxAxisDeviationDeg || lengthRatio < opts.minLengthRatio || lengthRatio > opts.maxLengthRatio) return fail

  const located = locateTip(pixels, diff, { cx: shape.cx, cy: shape.cy, ux, uy }, sMin, length, opts.tipExtendMm * board.quality.pxPerMm, opts)
  // The flight is a wide blob at one end; the tip-side half (tip and barrel) is what has to be slim
  const elongation = Math.max(shape.elongation, located.lowerElongation)
  if (elongation < opts.minElongation) return fail
  const boardMm = toBoard(located.tip.x, located.tip.y)
  const hit = scoreAt(boardMm)

  const reasons: DartReason[] = []
  let confidence = 1
  if (hit.wireDistanceMm < opts.wirePenaltyMm) {
    reasons.push('near-wire')
    confidence -= opts.wirePenalty * (1 - hit.wireDistanceMm / opts.wirePenaltyMm)
  }
  if (ctx.occupied && touchesOccupied(ctx.occupied, width, height, located.tip, located.ux, located.uy)) {
    reasons.push('occluded')
    confidence -= opts.occludedPenalty
  }
  if (shadowFractionAround(diff, pixels) > opts.shadowFractionLimit) {
    reasons.push('shadow')
    confidence -= opts.shadowPenalty
  }
  const tipAtBorder = located.tip.x < 3 || located.tip.y < 3 || located.tip.x > width - 4 || located.tip.y > height - 4
  if (elongation < 4 || lengthRatio < 0.45 || deviationDeg > 25 || tipAtBorder) {
    reasons.push('weak-shape')
    confidence -= opts.weakShapePenalty
  }

  return {
    pixels,
    unclear: false,
    dart: {
      dart: hit.dart,
      boardMm,
      confidence: Math.min(1, Math.max(0.05, confidence)),
      alternative: hit.neighbour,
      reasons,
    },
  }
}

/** Group components that lie on one line (barrel and flight of the same dart). */
const groupComponents = (
  components: Component[],
  width: number,
  roi: { x: number; y: number },
  board: CalibratedBoard,
  seedArea: number,
  pxPerMm: number,
): Int32Array[] => {
  const sorted = [...components].sort((a, b) => b.area - a.area)
  const shapes = sorted.map(component => pca(component.pixels, width))
  const used = new Array<boolean>(sorted.length).fill(false)
  const groups: Int32Array[] = []

  for (let i = 0; i < sorted.length; i++) {
    if (used[i] || sorted[i]!.area < seedArea) continue
    used[i] = true
    const seed = shapes[i]!
    const predicted = board.shaftAt(board.toBoard({ x: roi.x + seed.cx + 0.5, y: roi.y + seed.cy + 0.5 }))
    const ux = seed.elongation >= 2.5 ? seed.ux : predicted.dir.x
    const uy = seed.elongation >= 2.5 ? seed.uy : predicted.dir.y
    const maxAlong = Math.max(predicted.lengthPx * 1.4, 20)
    const members = [sorted[i]!]
    for (let j = 0; j < sorted.length; j++) {
      if (used[j]) continue
      const dx = shapes[j]!.cx - seed.cx
      const dy = shapes[j]!.cy - seed.cy
      const along = Math.abs(dx * ux + dy * uy)
      const across = Math.abs(dx * uy - dy * ux)
      if (along <= maxAlong && across <= Math.max(8 * pxPerMm, 0.2 * along)) {
        used[j] = true
        members.push(sorted[j]!)
      }
    }
    groups.push(members.length === 1 ? members[0]!.pixels : concatPixels(members))
  }
  return groups
}

/** What changed between the reference and the current quiet frame. */
export const detectChange = (
  ref: RoiFrame,
  cur: RoiFrame,
  board: CalibratedBoard,
  ctx: ChangeContext = {},
  opts: DetectOptions = DEFAULT_DETECT_OPTIONS,
): ChangeResult => {
  const diff = diffFrames(ref, cur, opts)
  if (diff.changedFraction > opts.largeFraction) return { kind: 'large' }

  const pxPerMm = board.quality.pxPerMm
  const area = (mm2: number) => Math.max(4, mm2 * pxPerMm * pxPerMm)
  const components = connectedComponents(diff.mask, diff.width, diff.height, area(opts.minAreaMm2))
  const groups = groupComponents(components, diff.width, cur, board, area(opts.seedAreaMm2), pxPerMm)
  if (groups.length === 0) return { kind: 'none' }

  const candidates = groups.map(pixels => assess(pixels, diff, cur, board, ctx, opts, area(opts.unclearAreaMm2)))
  const found = candidates.filter(candidate => candidate.dart)
  if (found.length === 0) return candidates.some(candidate => candidate.unclear) ? { kind: 'unclear' } : { kind: 'none' }
  if (found.length > 3) return { kind: 'unclear' }

  // A dart that fell out looks exactly like a new one in the difference image;
  // against the empty board the place is unchanged then.
  let removed = 0
  const againstEmpty = ctx.emptyRef && ctx.emptyRef !== ref ? (ctx.emptyDiff?.() ?? diffFrames(ctx.emptyRef, cur, opts)) : null
  const appeared = found.filter((candidate) => {
    if (!againstEmpty) return true
    const total = candidate.pixels.length
    let stillThere = 0
    for (let k = 0; k < total; k++) {
      if (againstEmpty.diff[candidate.pixels[k]!]! > againstEmpty.threshold) stillThere++
    }
    const gone = stillThere / total < 0.3
    if (gone) removed++
    return !gone
  })

  const mask = new Uint8Array(diff.mask.length)
  for (const candidate of appeared) {
    for (let k = 0; k < candidate.pixels.length; k++) mask[candidate.pixels[k]!] = 1
  }
  return { kind: 'darts', darts: appeared.map(candidate => candidate.dart!), removed, mask }
}

/** True if nothing dart-sized differs from the empty board. `diff` = diffFrames(emptyRef, cur). */
export const isEmptyDiff = (diff: FrameDiff, board: CalibratedBoard, opts: DetectOptions = DEFAULT_DETECT_OPTIONS): boolean => {
  if (diff.changedFraction > opts.largeFraction) return false
  const scale = board.quality.pxPerMm * board.quality.pxPerMm
  const seedArea = Math.max(4, opts.seedAreaMm2 * scale)
  const components = connectedComponents(diff.mask, diff.width, diff.height, seedArea)
  let total = 0
  for (const component of components) {
    total += component.area
    if (pca(component.pixels, diff.width).elongation >= 2.5) return false
  }
  return total < 400 * scale
}

export const isBoardEmpty = (
  emptyRef: RoiFrame,
  cur: RoiFrame,
  board: CalibratedBoard,
  opts: DetectOptions = DEFAULT_DETECT_OPTIONS,
): boolean => isEmptyDiff(diffFrames(emptyRef, cur, opts), board, opts)
