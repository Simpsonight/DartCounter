/**
 * Small image operations on typed arrays. Everything is a plain linear pass;
 * no allocation-heavy abstractions, because this runs on a phone.
 */
import type { GrayImage, RoiFrame } from './types'

export const luma = (r: number, g: number, b: number): number => (r * 77 + g * 150 + b * 29) >> 8

export const toGray = (frame: { width: number; height: number; data: Uint8ClampedArray }): GrayImage => {
  const { width, height, data } = frame
  const out = new Uint8Array(width * height)
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = luma(data[p]!, data[p + 1]!, data[p + 2]!)
  return { width, height, data: out }
}

/** Cut a rectangle out of an RGBA image; the result keeps its position in the source frame. */
export const cropFrame = (
  src: { width: number; height: number; data: Uint8ClampedArray },
  rect: { x: number; y: number; width: number; height: number },
): RoiFrame => {
  const out = new Uint8ClampedArray(rect.width * rect.height * 4)
  for (let row = 0; row < rect.height; row++) {
    const start = ((rect.y + row) * src.width + rect.x) * 4
    out.set(src.data.subarray(start, start + rect.width * 4), row * rect.width * 4)
  }
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, data: out }
}

/** Box-filter downscale so that the longer side becomes `maxSide` (or smaller). */
export const downscaleGray = (src: GrayImage, maxSide: number): GrayImage => {
  const factor = Math.max(1, Math.ceil(Math.max(src.width, src.height) / maxSide))
  if (factor === 1) return src
  const width = Math.floor(src.width / factor)
  const height = Math.floor(src.height / factor)
  const out = new Uint8Array(width * height)
  const area = factor * factor
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0
      for (let dy = 0; dy < factor; dy++) {
        const row = (y * factor + dy) * src.width + x * factor
        for (let dx = 0; dx < factor; dx++) sum += src.data[row + dx]!
      }
      out[y * width + x] = sum / area
    }
  }
  return { width, height, data: out }
}

export const median = (data: Uint8Array): number => {
  const hist = new Uint32Array(256)
  for (let i = 0; i < data.length; i++) hist[data[i]!]!++
  const half = data.length / 2
  let seen = 0
  for (let value = 0; value < 256; value++) {
    seen += hist[value]!
    if (seen >= half) return value
  }
  return 255
}

/** 3x3 box blur (borders are copied). */
export const boxBlur3 = (src: Uint8Array, width: number, height: number): Uint8Array => {
  const out = new Uint8Array(src)
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x
      out[i] = (
        src[i - width - 1]! + src[i - width]! + src[i - width + 1]!
        + src[i - 1]! + src[i]! + src[i + 1]!
        + src[i + width - 1]! + src[i + width]! + src[i + width + 1]!
      ) / 9
    }
  }
  return out
}

/**
 * 3x3 dilation. Masks here are sparse (a dart covers 1-3 % of the picture), so
 * the set pixels are scattered instead of gathering nine neighbours for every pixel.
 */
export const dilate3 = (mask: Uint8Array, width: number, height: number): Uint8Array => {
  const out = new Uint8Array(mask.length)
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue
    const x = i % width
    const y = (i - x) / width
    const x0 = x > 0 ? x - 1 : x
    const x1 = x < width - 1 ? x + 1 : x
    const y0 = y > 0 ? y - 1 : y
    const y1 = y < height - 1 ? y + 1 : y
    for (let yy = y0; yy <= y1; yy++) {
      const row = yy * width
      for (let xx = x0; xx <= x1; xx++) out[row + xx] = 1
    }
  }
  return out
}

/** 3x3 erosion; pixels outside the picture do not count as unset. */
export const erode3 = (mask: Uint8Array, width: number, height: number): Uint8Array => {
  const out = new Uint8Array(mask.length)
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue
    const x = i % width
    const y = (i - x) / width
    const x0 = x > 0 ? x - 1 : x
    const x1 = x < width - 1 ? x + 1 : x
    const y0 = y > 0 ? y - 1 : y
    const y1 = y < height - 1 ? y + 1 : y
    let keep = 1
    for (let yy = y0; yy <= y1 && keep; yy++) {
      const row = yy * width
      for (let xx = x0; xx <= x1; xx++) {
        if (!mask[row + xx]) {
          keep = 0
          break
        }
      }
    }
    out[i] = keep
  }
  return out
}

/** Dilate then erode: closes 1-2 px gaps without thickening the shape. */
export const close3 = (mask: Uint8Array, width: number, height: number): Uint8Array =>
  erode3(dilate3(mask, width, height), width, height)

export interface Component {
  /** Pixel indices (y * width + x). */
  pixels: Int32Array
  area: number
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** 8-connected components of the non-zero pixels, smallest ones dropped. */
export const connectedComponents = (mask: Uint8Array, width: number, height: number, minArea = 1): Component[] => {
  const seen = new Uint8Array(mask.length)
  const stack = new Int32Array(mask.length)
  const components: Component[] = []
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue
    let top = 0
    let count = 0
    stack[top++] = start
    seen[start] = 1
    let minX = width
    let minY = height
    let maxX = 0
    let maxY = 0
    // The stack doubles as the pixel list: processed entries stay below `count`
    while (count < top) {
      const i = stack[count++]!
      const x = i % width
      const y = (i - x) / width
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= height) continue
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= width) continue
          const j = yy * width + xx
          if (mask[j] && !seen[j]) {
            seen[j] = 1
            stack[top++] = j
          }
        }
      }
    }
    if (count >= minArea) {
      components.push({ pixels: stack.slice(0, count), area: count, minX, minY, maxX, maxY })
    }
  }
  return components
}

export interface Pca {
  cx: number
  cy: number
  /** Unit vector of the main axis. */
  ux: number
  uy: number
  /** Standard deviations along and across the main axis. */
  major: number
  minor: number
  /** major / minor. */
  elongation: number
}

/** Principal axis of a pixel set (indices y * width + x). */
export const pca = (pixels: ArrayLike<number>, width: number): Pca => {
  const n = pixels.length
  let sx = 0
  let sy = 0
  for (let k = 0; k < n; k++) {
    const i = pixels[k]!
    const x = i % width
    sx += x
    sy += (i - x) / width
  }
  const cx = sx / n
  const cy = sy / n
  let sxx = 0
  let syy = 0
  let sxy = 0
  for (let k = 0; k < n; k++) {
    const i = pixels[k]!
    const x = i % width
    const dx = x - cx
    const dy = (i - x) / width - cy
    sxx += dx * dx
    syy += dy * dy
    sxy += dx * dy
  }
  sxx /= n
  syy /= n
  sxy /= n
  const trace = sxx + syy
  const disc = Math.sqrt(Math.max(0, (sxx - syy) ** 2 + 4 * sxy * sxy))
  const l1 = (trace + disc) / 2
  const l2 = Math.max(0, (trace - disc) / 2)
  // Eigenvector of the larger eigenvalue
  let ux = sxy
  let uy = l1 - sxx
  if (Math.abs(ux) + Math.abs(uy) < 1e-9) {
    ux = sxx >= syy ? 1 : 0
    uy = sxx >= syy ? 0 : 1
  }
  const norm = Math.hypot(ux, uy)
  const major = Math.sqrt(l1)
  const minor = Math.sqrt(l2)
  // A one-pixel-wide line has minor = 0; 0.29 is the std dev of a single pixel's width
  return { cx, cy, ux: ux / norm, uy: uy / norm, major, minor, elongation: major / Math.max(minor, 0.29) }
}

/**
 * Number of pixels that differ by more than `threshold` after matching the
 * overall brightness of `b` to `a` (auto exposure). Both images have the same size.
 */
export const countChanged = (a: GrayImage, b: GrayImage, threshold: number): number => {
  let sumA = 0
  let sumB = 0
  for (let i = 0; i < a.data.length; i++) {
    sumA += a.data[i]!
    sumB += b.data[i]!
  }
  const gain = sumB > 0 ? Math.min(1.5, Math.max(0.67, sumA / sumB)) : 1
  let count = 0
  for (let i = 0; i < a.data.length; i++) {
    if (Math.abs(a.data[i]! - b.data[i]! * gain) > threshold) count++
  }
  return count
}
