import { describe, it, expect } from 'vitest'
import { close3, connectedComponents, countChanged, cropFrame, downscaleGray, median, pca, toGray } from '~/core/vision/image'
import type { GrayImage } from '~/core/vision/types'

const gray = (width: number, height: number, fill = 0): GrayImage => ({ width, height, data: new Uint8Array(width * height).fill(fill) })

describe('image operations', () => {
  it('converts to luminance and crops with the position kept', () => {
    const data = new Uint8ClampedArray(4 * 4 * 4)
    for (let i = 0; i < 16; i++) data.set([i * 10, i * 10, i * 10, 255], i * 4)
    const frame = { width: 4, height: 4, data }
    expect(Array.from(toGray(frame).data.slice(0, 3))).toEqual([0, 10, 20])
    const cut = cropFrame(frame, { x: 1, y: 2, width: 2, height: 2 })
    expect(cut).toMatchObject({ x: 1, y: 2, width: 2, height: 2 })
    expect(Array.from(toGray(cut).data)).toEqual([90, 100, 130, 140])
  })

  it('downscales with a box filter', () => {
    const src = gray(8, 4)
    src.data.fill(100, 0, 16)
    const small = downscaleGray(src, 4)
    expect(small.width).toBe(4)
    expect(small.height).toBe(2)
    expect(small.data[0]).toBe(100)
    expect(small.data[4]).toBe(0)
    expect(downscaleGray(src, 8)).toBe(src)
  })

  it('finds the median', () => {
    expect(median(new Uint8Array([5, 1, 9, 3, 7]))).toBe(5)
  })

  it('labels 8-connected components and drops small ones', () => {
    const mask = new Uint8Array(6 * 6)
    for (const i of [0, 7, 14]) mask[i] = 1 // diagonal
    for (const i of [4, 5]) mask[i] = 1
    mask[35] = 1
    const all = connectedComponents(mask, 6, 6)
    expect(all.map(c => c.area).sort()).toEqual([1, 2, 3])
    expect(connectedComponents(mask, 6, 6, 2)).toHaveLength(2)
    const diagonal = all.find(c => c.area === 3)!
    expect(diagonal).toMatchObject({ minX: 0, minY: 0, maxX: 2, maxY: 2 })
  })

  it('closes small gaps', () => {
    const mask = new Uint8Array(7 * 3)
    for (const x of [1, 2, 4, 5]) mask[7 + x] = 1
    expect(connectedComponents(mask, 7, 3)).toHaveLength(2)
    expect(connectedComponents(close3(mask, 7, 3), 7, 3)).toHaveLength(1)
  })

  it('finds the main axis of an elongated shape', () => {
    const width = 60
    const pixels: number[] = []
    // A 40 x 3 bar along the diagonal
    for (let s = 0; s < 40; s++) {
      for (let w = -1; w <= 1; w++) pixels.push((10 + s + w) * width + (10 + s - w))
    }
    const shape = pca(pixels, width)
    expect(Math.abs(shape.ux)).toBeCloseTo(Math.SQRT1_2, 2)
    expect(Math.abs(shape.uy)).toBeCloseTo(Math.SQRT1_2, 2)
    expect(shape.ux * shape.uy).toBeGreaterThan(0)
    expect(shape.elongation).toBeGreaterThan(8)
    expect(shape.cx).toBeCloseTo(29.5, 1)
  })

  it('counts changed pixels after matching brightness', () => {
    const a = gray(20, 20, 100)
    const brighter = gray(20, 20, 120)
    expect(countChanged(a, brighter, 18)).toBe(0)
    const withObject = gray(20, 20, 100)
    withObject.data.fill(200, 0, 10)
    expect(countChanged(a, withObject, 18)).toBe(10)
  })
})
