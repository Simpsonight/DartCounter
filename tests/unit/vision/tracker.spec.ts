import { describe, it, expect } from 'vitest'
import { boardPoint } from '~/core/vision/board'
import { downscaleGray, toGray } from '~/core/vision/image'
import { createTracker } from '~/core/vision/tracker'
import type { RoiFrame, VisionEvent } from '~/core/vision/types'
import { drawBlob, drawDart, makeCamera, renderBoard, renoise, scaleBrightness, shiftFrame } from './synth'

const camera = makeCamera()
const empty = renderBoard(camera)
const guardOf = (frame: RoiFrame) => downscaleGray(toGray(frame), 320)

const one = drawDart(camera, empty, boardPoint(103, 0))
const two = drawDart(camera, one, boardPoint(60, 198))
const three = drawDart(camera, two, boardPoint(130, 90))

const segments = (events: VisionEvent[]) => events.map(e => (e.type === 'dart' ? e.detected.dart.segment : e.type))

describe('tracker.evaluate (quiet full-resolution frames)', () => {
  it('reports three darts and the takeout, then starts over', () => {
    const tracker = createTracker(camera.board)
    tracker.start(empty, null, 0)
    expect(tracker.evaluate(renoise(empty, 2), 1)).toEqual([])
    expect(segments(tracker.evaluate(renoise(one, 3), 2))).toEqual(['T20'])
    expect(segments(tracker.evaluate(renoise(two, 4), 3))).toEqual(['19'])
    expect(segments(tracker.evaluate(renoise(three, 5), 4))).toEqual(['6'])
    expect(tracker.dartsOnBoard).toBe(3)
    expect(tracker.evaluate(renoise(three, 6), 5)).toEqual([])
    expect(segments(tracker.evaluate(renoise(empty, 7), 6))).toEqual(['takeout'])
    expect(tracker.dartsOnBoard).toBe(0)
    // Next player
    expect(segments(tracker.evaluate(renoise(drawDart(camera, empty, boardPoint(166, 180)), 8), 7))).toEqual(['D3'])
  })

  it('does not report a takeout for an empty board that never had darts', () => {
    const tracker = createTracker(camera.board)
    tracker.start(empty, null, 0)
    expect(tracker.evaluate(scaleBrightness(renoise(empty, 2), 1.1), 1)).toEqual([])
  })

  it('waits while a hand covers the board and keeps its reference', () => {
    const tracker = createTracker(camera.board)
    tracker.start(empty, null, 0)
    tracker.evaluate(renoise(one, 3), 1)
    expect(tracker.evaluate(drawBlob(renoise(one, 4)), 2)).toEqual([])
    expect(tracker.state).toBe('blocked')
    // Hand gone, a second dart is in: still compared with the frame before the hand
    expect(segments(tracker.evaluate(renoise(two, 5), 3))).toEqual(['19'])
    expect(tracker.state).toBe('idle')
  })

  it('reports a takeout after the hand pulled the darts', () => {
    const tracker = createTracker(camera.board)
    tracker.start(empty, null, 0)
    tracker.evaluate(renoise(one, 3), 1)
    tracker.evaluate(renoise(two, 4), 2)
    expect(tracker.evaluate(drawBlob(renoise(two, 5)), 3)).toEqual([])
    expect(segments(tracker.evaluate(renoise(empty, 6), 4))).toEqual(['takeout'])
  })

  it('does not take a second dart right next to the first one for a takeout', () => {
    const tracker = createTracker(camera.board)
    tracker.start(empty, null, 0)
    expect(segments(tracker.evaluate(renoise(one, 3), 1))).toEqual(['T20'])
    const tight = drawDart(camera, one, boardPoint(104, 1))
    const events = segments(tracker.evaluate(renoise(tight, 4), 2))
    expect(events).not.toContain('takeout')
    expect(tracker.dartsOnBoard).toBeGreaterThanOrEqual(1)
    // The real takeout still works afterwards
    expect(segments(tracker.evaluate(renoise(empty, 5), 3))).toEqual(['takeout'])
  })

  it('notices after a rebase that the darts were pulled meanwhile', () => {
    const tracker = createTracker(camera.board)
    tracker.start(empty, null, 0)
    tracker.evaluate(renoise(one, 3), 1)
    tracker.rebase()
    // Swallowed by the rebase: no takeout event, but the board counts as empty again
    expect(tracker.evaluate(renoise(empty, 4), 2)).toEqual([])
    expect(tracker.dartsOnBoard).toBe(0)
    // Same spot as the dart before: a new dart, not a "removed" one
    expect(segments(tracker.evaluate(renoise(one, 5), 3))).toEqual(['T20'])
  })

  it('keeps its darts across a rebase while they are still in the board', () => {
    const tracker = createTracker(camera.board)
    tracker.start(empty, null, 0)
    tracker.evaluate(renoise(one, 3), 1)
    tracker.rebase()
    expect(tracker.evaluate(renoise(one, 4), 2)).toEqual([])
    expect(tracker.dartsOnBoard).toBe(1)
    expect(segments(tracker.evaluate(renoise(empty, 5), 3))).toEqual(['takeout'])
  })

  it('reports a dart that fell out as unclear/removed', () => {
    const tracker = createTracker(camera.board)
    tracker.start(empty, null, 0)
    tracker.evaluate(renoise(one, 3), 1)
    tracker.evaluate(renoise(two, 4), 2)
    expect(tracker.evaluate(renoise(one, 5), 3)).toEqual([{ type: 'unclear', reason: 'removed' }])
    expect(tracker.dartsOnBoard).toBe(1)
    expect(segments(tracker.evaluate(renoise(empty, 6), 4))).toEqual(['takeout'])
  })

  it('notices that the camera was moved', () => {
    const tracker = createTracker(camera.board)
    tracker.start(empty, null, 0)
    expect(tracker.evaluate(shiftFrame(renoise(empty, 3), 5, 2), 1)).toEqual([{ type: 'moved' }])
    expect(tracker.state).toBe('moved')
    expect(tracker.evaluate(renoise(one, 4), 2)).toEqual([])
  })

  it('takes the next frame as reference after rebase without events', () => {
    const tracker = createTracker(camera.board)
    tracker.start(empty, null, 0)
    tracker.rebase()
    expect(tracker.evaluate(renoise(one, 3), 1)).toEqual([])
    expect(segments(tracker.evaluate(renoise(two, 4), 2))).toEqual(['19'])
  })
})

describe('tracker guard frames', () => {
  /** Feed guard frames of one scene at 8 fps until the tracker asks for a full frame. */
  const feed = (tracker: ReturnType<typeof createTracker>, frame: RoiFrame, from: number, count: number): number | null => {
    for (let i = 0; i < count; i++) {
      const t = from + i * 125
      if (tracker.pushGuard(guardOf(renoise(frame, t)), t)) return t
    }
    return null
  }

  it('stays silent while nothing happens', () => {
    const tracker = createTracker(camera.board)
    tracker.start(empty, guardOf(empty), 0)
    expect(feed(tracker, empty, 125, 24)).toBeNull()
  })

  it('asks for a frame once the scene is quiet after a dart landed', () => {
    const tracker = createTracker(camera.board)
    tracker.start(empty, guardOf(empty), 0)
    feed(tracker, empty, 125, 4)
    const asked = feed(tracker, one, 625, 12)
    expect(asked).not.toBeNull()
    // Four quiet frames after the impact: about half a second
    expect(asked! - 625).toBeGreaterThanOrEqual(400)
    expect(asked! - 625).toBeLessThanOrEqual(750)
    expect(segments(tracker.pushFrame(renoise(one, 99), guardOf(renoise(one, 98)), asked! + 10))).toEqual(['T20'])
    // Reference updated: quiet again, no further requests
    expect(feed(tracker, one, asked! + 125, 24)).toBeNull()
  })

  it('discards the frame if the scene moved again in the meantime', () => {
    const tracker = createTracker(camera.board)
    tracker.start(empty, guardOf(empty), 0)
    const asked = feed(tracker, one, 125, 12)!
    expect(tracker.pushFrame(renoise(two, 5), guardOf(two), asked + 10)).toEqual([])
    const again = feed(tracker, two, asked + 125, 12)!
    expect(segments(tracker.pushFrame(renoise(two, 6), guardOf(renoise(two, 7)), again + 10)).sort()).toEqual(['19', 'T20'])
  })

  it('armed: takes the first frame of a quiet scene as the empty board', () => {
    const tracker = createTracker(camera.board)
    tracker.arm()
    expect(tracker.state).toBe('waiting')
    // The tripod still shakes for two frames
    tracker.pushGuard(guardOf(shiftFrame(empty, 6, 0)), 0)
    tracker.pushGuard(guardOf(shiftFrame(empty, -5, 3)), 125)
    const asked = feed(tracker, empty, 250, 20)!
    expect(asked - 250).toBeGreaterThanOrEqual(1000)
    expect(tracker.pushFrame(renoise(empty, 3), guardOf(renoise(empty, asked)), asked)).toEqual([])
    expect(tracker.state).toBe('idle')
    const next = feed(tracker, one, asked + 125, 12)!
    expect(segments(tracker.pushFrame(renoise(one, 5), guardOf(renoise(one, next)), next))).toEqual(['T20'])
  })

  it('looks again every two seconds while the board is covered', () => {
    const tracker = createTracker(camera.board)
    tracker.start(empty, guardOf(empty), 0)
    const covered = drawBlob(empty)
    const asked = feed(tracker, covered, 125, 12)!
    expect(tracker.pushFrame(covered, guardOf(renoise(covered, asked)), asked)).toEqual([])
    expect(tracker.state).toBe('blocked')
    const again = feed(tracker, covered, asked + 125, 40)
    expect(again).not.toBeNull()
    expect(again! - asked).toBeGreaterThanOrEqual(2000)
  })
})
