// Writes a synthetic camera clip (Y4M) for `npm run smoke:camera`: an empty board,
// three darts landing one after the other (T20, 19, 6), then the empty board again.
// Usage: tsx scripts/make-camera-clip.ts <out.y4m>   (prints the calibration as JSON)
import { closeSync, openSync, writeSync } from 'node:fs'
import { boardPoint } from '../core/vision/board'
import type { RoiFrame } from '../core/vision/types'
import { drawDart, makeCamera, renderBoard } from '../tests/unit/vision/synth'

const out = process.argv[2]
if (!out) {
  console.error('Usage: tsx scripts/make-camera-clip.ts <out.y4m>')
  process.exit(2)
}

// One picture per second keeps the file small; the page reads the video at its own pace anyway
const FPS = 1
const camera = makeCamera()
const { width, height } = camera
const empty = renderBoard(camera, 1, 0)
const one = drawDart(camera, empty, boardPoint(103, 0))
const two = drawDart(camera, one, boardPoint(60, 198))
const three = drawDart(camera, two, boardPoint(130, 90))

/** Full camera picture in YUV 4:2:0: wall colour around the board cut-out. */
const toYuv = (roi: RoiFrame): Uint8Array => {
  const rgb = new Uint8Array(width * height * 3)
  for (let i = 0; i < width * height; i++) rgb.set([205, 195, 175], i * 3)
  for (let y = 0; y < roi.height; y++) {
    for (let x = 0; x < roi.width; x++) {
      const from = (y * roi.width + x) * 4
      const to = ((roi.y + y) * width + roi.x + x) * 3
      rgb[to] = roi.data[from]!
      rgb[to + 1] = roi.data[from + 1]!
      rgb[to + 2] = roi.data[from + 2]!
    }
  }
  const yuv = new Uint8Array(width * height * 1.5)
  const chromaWidth = width / 2
  const uPlane = width * height
  const vPlane = uPlane + uPlane / 4
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 3
      const r = rgb[p]!
      const g = rgb[p + 1]!
      const b = rgb[p + 2]!
      yuv[y * width + x] = 16 + 0.257 * r + 0.504 * g + 0.098 * b
      if (y % 2 === 0 && x % 2 === 0) {
        const c = (y / 2) * chromaWidth + x / 2
        yuv[uPlane + c] = 128 - 0.148 * r - 0.291 * g + 0.439 * b
        yuv[vPlane + c] = 128 + 0.439 * r - 0.368 * g - 0.071 * b
      }
    }
  }
  return yuv
}

// [scene, seconds]: the long empty start leaves room for the calibration and the worker's
// warm-up (which takes 20 s and more in a cold headless Chrome on a busy machine)
const scenes: Array<[RoiFrame, number]> = [[empty, 45], [one, 5], [two, 5], [three, 5], [empty, 8]]
const file = openSync(out, 'w')
writeSync(file, `YUV4MPEG2 W${width} H${height} F${FPS}:1 Ip A1:1 C420jpeg\n`)
for (const [scene, seconds] of scenes) {
  const frame = toYuv(scene)
  for (let i = 0; i < seconds * FPS; i++) {
    writeSync(file, 'FRAME\n')
    writeSync(file, frame)
  }
}
closeSync(file)

console.log(JSON.stringify({
  seconds: scenes.reduce((sum, [, s]) => sum + s, 0),
  calibration: camera.calibration.points.map(p => ({ x: p.x / width, y: p.y / height })),
}))
