// End-to-end check of camera scoring: Chrome plays a synthetic clip as its camera
// (empty board, three darts, empty board), the app must score the turn by itself.
// Usage: npm run build && npm run smoke:camera   (needs Google Chrome; the clip is ~95 MB, written to .smoke-shots/)
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { execFileSync, spawn } from 'node:child_process'

const PORT = 3125
const BASE = process.env.BASE ?? `http://127.0.0.1:${PORT}`
const OUT = new URL('../.smoke-shots/', import.meta.url).pathname
mkdirSync(OUT, { recursive: true })
const CLIP = `${OUT}camera-clip.y4m`

const clip = JSON.parse(execFileSync('npx', ['tsx', 'scripts/make-camera-clip.ts', CLIP], { encoding: 'utf8' }).trim().split('\n').pop())

let server = null
if (!process.env.BASE) {
  server = spawn('node', ['.output/server/index.mjs'], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' }, stdio: 'ignore' })
  const until = Date.now() + 10_000
  while (Date.now() < until) {
    try { await fetch(BASE); break } catch { await new Promise(r => setTimeout(r, 200)) }
  }
}

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${CLIP}`],
})
const context = await browser.newContext({ viewport: { width: 430, height: 932 }, permissions: ['camera'] })
const page = await context.newPage()
const consoleErrors = []
page.on('console', msg => { if (msg.type() === 'error' && !msg.text().includes('_vercel/insights')) consoleErrors.push(msg.text()) })
page.on('pageerror', err => consoleErrors.push(`pageerror: ${err.message}`))

const sleep = ms => new Promise(r => setTimeout(r, ms))
const cardScore = async (name) => {
  const card = page.locator('div.rounded-lg').filter({ has: page.locator('div.text-lg', { hasText: name }) }).first()
  return Number((await card.locator('div.text-5xl').first().innerText()).trim())
}
const chips = async () => (await Promise.all([0, 1, 2].map(i => page.getByTestId(`camera-chip-${i}`).innerText()))).map(t => t.split('\n')[0].trim())

let failure = null
try {
  // Stored calibration = where the four points sit in the clip
  await page.goto(BASE)
  await page.evaluate(calibration => new Promise((resolve, reject) => {
    const open = indexedDB.open('DartCounterDB')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const store = open.result.transaction('settings', 'readwrite').objectStore('settings')
      const get = store.get('app-settings')
      get.onsuccess = () => {
        const put = store.put({ key: 'app-settings', value: { ...(get.result?.value ?? {}), cameraCalibration: calibration, soundEnabled: false } })
        put.onsuccess = () => resolve(true)
        put.onerror = () => reject(put.error)
      }
    }
  }), clip.calibration)

  await page.goto(`${BASE}/game/new`)
  await page.getByRole('button', { name: '501', exact: false }).first().click()
  for (const name of ['Anna', 'Ben']) {
    await page.getByRole('button', { name: '+ Create New Player' }).click()
    await page.fill('#player-name', name)
    await page.getByRole('button', { name: 'Create & Add Player' }).click()
  }
  await page.getByRole('button', { name: 'Start Game' }).click()
  await page.waitForURL(/\/game\/[0-9a-f-]{36}$/)

  // The clip starts with a long empty board when the camera opens: calibrate right away, the worker warms up meanwhile
  await page.getByTestId('camera-toggle').click()
  await page.getByTestId('calibration-quality').waitFor({ state: 'visible', timeout: 15000 })
  await page.getByRole('button', { name: 'Übernehmen' }).click()
  await page.getByTestId('camera-panel').waitFor({ state: 'visible', timeout: 15000 })

  // One pass of the clip: three darts appear as chips, pulling them submits the turn
  const seen = new Set()
  const statuses = []
  const started = Date.now()
  const deadline = Date.now() + (clip.seconds + 30) * 1000
  while (Date.now() < deadline) {
    // Score before chips: a dart that lands between the two reads must not look like a submitted turn
    const score = await cardScore('Anna')
    const now = await chips()
    seen.add(now.join(' '))
    const status = (await page.getByTestId('camera-status').innerText()).trim()
    if (statuses.at(-1)?.status !== status) statuses.push({ status, at: ((Date.now() - started) / 1000).toFixed(1) })
    // Submitted: Anna's score dropped and the chips (now Ben's) are empty again
    if (score !== 501 && now.every(c => c === '–')) break
    await sleep(200)
  }
  await page.screenshot({ path: `${OUT}camera-e2e.png` })
  const anna = await cardScore('Anna')
  console.log('Chip states seen:', [...seen].join(' | '))
  console.log('Status:', statuses.map(s => `${s.at}s ${s.status}`).join(' | '))
  if (!seen.has('T20 19 6')) throw new Error(`the three darts T20, 19, 6 never showed as chips (seen: ${[...seen].join(' | ')})`)
  if (anna !== 416) throw new Error(`Anna should be at 416 after the takeout, is ${anna}`)
  if (consoleErrors.length) throw new Error(`console errors: ${consoleErrors.join(' | ')}`)
  console.log('PASS  camera clip: T20, 19, 6 detected, takeout submitted the turn (Anna 416)')
} catch (e) {
  failure = e
  await page.screenshot({ path: `${OUT}camera-e2e-FAIL.png` }).catch(() => {})
  console.log(`FAIL  ${e.message.split('\n')[0]}`)
}

await browser.close()
server?.kill()
process.exit(failure ? 1 : 0)
