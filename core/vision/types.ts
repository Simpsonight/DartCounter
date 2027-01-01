/**
 * Camera scoring types. Pure data, no Vue/DOM imports allowed in core/.
 * Image coordinates are pixels of the full camera frame (x right, y down).
 * Board coordinates are millimetres from the bull (x right, y down, 20 at the top).
 */
import type { Dart } from '~/core/game/types'

export interface Pt {
  x: number
  y: number
}

/** Row-major 3x3 matrix. */
export type Mat3 = [number, number, number, number, number, number, number, number, number]

/** The four taps on the outer double wire (20|1, 6|10, 3|19, 11|14) in full-frame pixels. */
export interface BoardCalibration {
  points: [Pt, Pt, Pt, Pt]
  imageWidth: number
  imageHeight: number
}

export interface GrayImage {
  width: number
  height: number
  data: Uint8Array
}

/** RGBA cut-out of the camera frame; `x`/`y` is its top-left corner in the full frame. */
export interface RoiFrame {
  x: number
  y: number
  width: number
  height: number
  data: Uint8ClampedArray
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export type DartReason = 'near-wire' | 'occluded' | 'shadow' | 'weak-shape'

export interface DetectedDart {
  dart: Dart
  boardMm: Pt
  /** 0..1; below `UNCERTAIN_BELOW` the dart is shown as uncertain. */
  confidence: number
  /** Field across the nearest wire. */
  alternative?: Dart
  reasons: DartReason[]
}

export type VisionEvent =
  | { type: 'dart'; detected: DetectedDart }
  | { type: 'takeout' }
  /** `removed`: something left the board without a full takeout (dart fell out). */
  | { type: 'unclear'; reason: 'shape' | 'removed' }
  | { type: 'moved' }

export const UNCERTAIN_BELOW = 0.7

export const isUncertain = (d: DetectedDart): boolean => d.confidence < UNCERTAIN_BELOW
