import { describe, it, expect } from 'vitest'
import { CALIBRATION_BOARD_POINTS, boardPoint, distanceToField, makeDart, scoreAt } from '~/core/vision/board'

describe('scoreAt', () => {
  it('maps board positions to fields', () => {
    const cases: Array<[number, number, string, number]> = [
      [0, 0, 'Bull', 50],
      [10, 45, '25', 25],
      [50, 0, '20', 20],
      [103, 0, 'T20', 60],
      [130, 0, '20', 20],
      [166, 0, 'D20', 40],
      [180, 0, 'Miss', 0],
      [103, 18, 'T1', 3],
      [103, 90, 'T6', 18],
      [166, 180, 'D3', 6],
      [50, 270, '11', 11],
      [103, 342, 'T5', 15],
      [166, 162, 'D17', 34],
    ]
    for (const [radius, deg, segment, value] of cases) {
      const hit = scoreAt(boardPoint(radius, deg))
      expect(hit.dart.segment, `${radius} mm at ${deg}°`).toBe(segment)
      expect(hit.dart.totalValue).toBe(value)
    }
  })

  it('switches segments at the radial wires (9° + k * 18°)', () => {
    expect(scoreAt(boardPoint(130, 8.5)).dart.score).toBe(20)
    expect(scoreAt(boardPoint(130, 9.5)).dart.score).toBe(1)
    expect(scoreAt(boardPoint(130, 350.5)).dart.score).toBe(5)
    expect(scoreAt(boardPoint(130, 351.5)).dart.score).toBe(20)
  })

  it('reports the distance to the nearest wire and the field across it', () => {
    // 1 mm below the triple ring of the 20
    const belowTriple = scoreAt(boardPoint(98, 0))
    expect(belowTriple.dart.segment).toBe('20')
    expect(belowTriple.wireDistanceMm).toBeCloseTo(1, 5)
    expect(belowTriple.neighbour.segment).toBe('T20')

    // Just inside the 20 next to the wire to the 1
    const nearOne = scoreAt(boardPoint(130, 8.8))
    expect(nearOne.dart.segment).toBe('20')
    expect(nearOne.wireDistanceMm).toBeCloseTo(130 * Math.sin(0.2 * Math.PI / 180), 3)
    expect(nearOne.neighbour.segment).toBe('1')

    // ... and next to the wire to the 5
    expect(scoreAt(boardPoint(130, 351.2)).neighbour.segment).toBe('5')

    // Outside the double: the double is the alternative
    const outside = scoreAt(boardPoint(171, 90))
    expect(outside.dart.segment).toBe('Miss')
    expect(outside.wireDistanceMm).toBeCloseTo(1, 5)
    expect(outside.neighbour.segment).toBe('D6')

    // Bull and outer bull
    expect(scoreAt(boardPoint(6, 100)).neighbour.segment).toBe('25')
    expect(scoreAt(boardPoint(7, 100)).neighbour.segment).toBe('Bull')
    expect(scoreAt(boardPoint(15, 95)).neighbour.segment).toBe('6')
  })

  it('puts the calibration points on the outer double wire between the right segments', () => {
    for (const point of CALIBRATION_BOARD_POINTS) expect(Math.hypot(point.x, point.y)).toBeCloseTo(170, 6)
    const around = (deg: number) => [scoreAt(boardPoint(165, deg - 1)).dart.score, scoreAt(boardPoint(165, deg + 1)).dart.score]
    expect(around(9)).toEqual([20, 1])
    expect(around(99)).toEqual([6, 10])
    expect(around(189)).toEqual([3, 19])
    expect(around(279)).toEqual([11, 14])
  })
})

describe('distanceToField', () => {
  it('is 0 inside the field and the gap to it otherwise', () => {
    expect(distanceToField(boardPoint(103, 0), makeDart(20, 3))).toBe(0)
    expect(distanceToField(boardPoint(97, 0), makeDart(20, 3))).toBeGreaterThan(1.9)
    expect(distanceToField(boardPoint(97, 0), makeDart(20, 3))).toBeLessThan(2.6)
  })
})
