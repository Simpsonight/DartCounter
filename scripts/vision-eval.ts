// Offline evaluation of camera-scoring recordings (spec phase 0).
// Usage: npm run vision:eval -- <export.zip | unpacked folder> [more ...] [--set option=value] [--details]
// Recordings come from the capture page /vision-lab ("Exportieren").
// --set overrides a detection threshold for tuning, e.g. --set wirePenaltyMm=4 --set minThreshold=26
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { RoiFrame } from '../core/vision/types'
import { criteria, emptyMetrics, evaluateSession } from '../core/vision/evaluation'
import type { LabSession } from '../core/vision/evaluation'
import { DEFAULT_DETECT_OPTIONS } from '../core/vision/detect'
import type { DetectOptions } from '../core/vision/detect'
import { unzipStore } from '../utils/zipStore'

const args = process.argv.slice(2)
const inputs: string[] = []
const detect: DetectOptions = { ...DEFAULT_DETECT_OPTIONS }
let showDetails = false

for (let i = 0; i < args.length; i++) {
  const arg = args[i]!
  if (arg === '--details') {
    showDetails = true
  } else if (arg === '--set') {
    const [key, value] = (args[++i] ?? '').split('=')
    if (!key || !(key in detect) || !Number.isFinite(Number(value))) {
      console.error(`Unknown option "${args[i]}". Available: ${Object.keys(detect).join(', ')}`)
      process.exit(2)
    }
    detect[key as keyof DetectOptions] = Number(value)
  } else {
    inputs.push(arg)
  }
}

if (inputs.length === 0) {
  console.error('Usage: npm run vision:eval -- <export.zip | folder> [...] [--set option=value] [--details]')
  process.exit(2)
}

/** Read a file of a recording, from a ZIP written by the capture page or from a folder. */
const openRecording = (path: string): ((name: string) => Uint8Array) => {
  if (!existsSync(path)) throw new Error(`Not found: ${path}`)
  if (statSync(path).isDirectory()) return name => readFileSync(join(path, name))
  const entries = new Map(unzipStore(readFileSync(path)).map(entry => [entry.name, entry.data]))
  return (name) => {
    const data = entries.get(name)
    if (!data) throw new Error(`${name} is missing in ${path}`)
    return data
  }
}

const metrics = emptyMetrics()
for (const input of inputs) {
  const read = openRecording(input)
  const session = JSON.parse(new TextDecoder().decode(read('session.json'))) as LabSession
  const loadFrame = (name: string): RoiFrame => {
    const png = PNG.sync.read(Buffer.from(read(name)))
    return { x: session.roi.x, y: session.roi.y, width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) }
  }
  const before = metrics.details.length
  evaluateSession(session, loadFrame, metrics, { detect })
  const labelled = session.records.filter(r => r.truth && r.truth.kind !== 'skip').length
  console.log(`${input}: ${session.records.length} Aufnahmen, ${labelled} gelabelt, ${session.video.width}x${session.video.height}${session.note ? `, "${session.note}"` : ''}`)
  if (showDetails) metrics.details.slice(before).forEach(line => console.log(`  ${line}`))
}

const mark = (ok: boolean | null): string => (ok === null ? '  –  ' : ok ? ' ja  ' : ' NEIN')
console.log('\nKriterium                                 Ergebnis                      Go    Wunsch')
for (const criterion of criteria(metrics)) {
  console.log(`${criterion.name.padEnd(41)} ${criterion.text.padEnd(29)} ${mark(criterion.go)} ${mark(criterion.wish)}`)
}

const errors = [...metrics.wrongErrorsMm].sort((a, b) => a - b)
const at = (q: number) => (errors.length ? errors[Math.min(errors.length - 1, Math.floor(q * errors.length))]!.toFixed(1) : 'n/a')
console.log(`\nFalsche Felder: ${metrics.wrong}, davon Nachbarfeld als Alternative angeboten: ${metrics.wrongNeighbour}, als unsicher markiert: ${metrics.wrongFlagged}`)
console.log(`Abstand zum wahren Feld bei falschen Darts (mm): Median ${at(0.5)}, p90 ${at(0.9)}`)
console.log(`Richtige Darts trotzdem als unsicher markiert: ${metrics.correctFlagged} von ${metrics.correct}`)
console.log(`Falsche Takeouts: ${metrics.falseTakeouts}, ungelabelte Aufnahmen: ${metrics.unlabelled}`)
if (metrics.darts < 300) console.log(`\nHinweis: ${metrics.darts} Darts sind für eine Go/No-Go-Entscheidung zu wenig (Spec: mindestens 300).`)
if (!showDetails && metrics.details.length) console.log(`${metrics.details.length} Einzelfälle: mit --details anzeigen.`)

const verdicts = criteria(metrics).map(c => c.go)
process.exit(verdicts.some(v => v === false) ? 1 : 0)
