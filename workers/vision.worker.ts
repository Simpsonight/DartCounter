/** Runs the tracker off the main thread. Protocol: `core/vision/protocol.ts`. */
import { calibrateBoard } from '../core/vision/homography'
import { createTracker } from '../core/vision/tracker'
import { warmUp } from '../core/vision/warmup'
import type { Tracker, TrackerState } from '../core/vision/tracker'
import type { FromVisionWorker, ToVisionWorker } from '../core/vision/protocol'

const scope = self as unknown as {
  postMessage: (message: FromVisionWorker) => void
  onmessage: ((event: MessageEvent<ToVisionWorker>) => void) | null
}

let tracker: Tracker | null = null
let reported: TrackerState | null = null

const reportState = () => {
  if (!tracker || tracker.state === reported) return
  reported = tracker.state
  scope.postMessage({ type: 'state', state: reported })
}

scope.onmessage = (event) => {
  const message = event.data
  if (message.type === 'init') {
    const board = calibrateBoard(message.calibration)
    tracker = board ? createTracker(board, message.options) : null
    reported = null
    tracker?.arm()
    reportState()
    // The page holds back its frames until the ack
    if (board) warmUp(board, () => performance.now(), message.options)
    scope.postMessage({ type: 'ack' })
    return
  }
  if (!tracker) {
    // Never leave the page waiting for an answer
    if (message.type !== 'rebase') scope.postMessage({ type: 'ack' })
    return
  }
  if (message.type === 'guard') {
    if (tracker.pushGuard(message.guard, message.t)) scope.postMessage({ type: 'need-frame' })
    reportState()
    scope.postMessage({ type: 'ack' })
  } else if (message.type === 'frame') {
    const started = performance.now()
    const events = tracker.pushFrame(message.frame, message.guard, message.t)
    reported = tracker.state
    scope.postMessage({
      type: 'result',
      id: message.id,
      evaluated: tracker.evaluated,
      events,
      ms: performance.now() - started,
      state: tracker.state,
      dartsOnBoard: tracker.dartsOnBoard,
    })
  } else if (message.type === 'rebase') {
    tracker.rebase()
  }
}
