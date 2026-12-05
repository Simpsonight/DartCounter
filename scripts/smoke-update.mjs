// Usage: node scripts/smoke-update.mjs <outputDirA> <outputDirB> (two production builds, B newer; build A = copy of .output, bump a visible string, build B).
// Verifies the PWA update banner: serve build A, register SW, swap to build B, reload → banner → click → new version.
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const [outA, outB] = process.argv.slice(2)
const PORT = 3125, BASE = `http://127.0.0.1:${PORT}`
const serve = async (dir) => {
  const p = spawn('node', [`${dir}/server/index.mjs`], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' }, stdio: 'ignore' })
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE)).ok) break } catch {} await new Promise(r => setTimeout(r, 200)) }
  return p
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 430, height: 932 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))
let server = await serve(outA)
try {
  await page.goto(BASE)
  await page.getByText('v0.7.0', { exact: false }).first().waitFor({ timeout: 10000 })
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null || navigator.serviceWorker?.ready.then(() => true), null, { timeout: 15000 })
  await page.evaluate(() => navigator.serviceWorker.ready)
  await sleep(1500)
  const bannerBefore = await page.getByText('Neue Version verfügbar').count()
  console.log('A loaded, SW ready, banner visible before swap:', bannerBefore > 0)

  server.kill(); await sleep(500)
  server = await serve(outB)
  await page.reload()
  await page.getByText('Neue Version verfügbar').waitFor({ state: 'visible', timeout: 20000 })
  console.log('PASS  banner shown after new build is deployed')
  await page.screenshot({ path: '.smoke-shots/update-banner.png' })
  await page.getByRole('button', { name: 'Neu laden' }).click()
  await page.getByText('v0.7.0-b', { exact: false }).first().waitFor({ timeout: 20000 })
  await sleep(500)
  const bannerAfter = await page.getByText('Neue Version verfügbar').count()
  console.log('PASS  reload activated the new version; banner gone:', bannerAfter === 0)
  console.log('page errors:', errors.length ? errors : 'none')
  process.exitCode = bannerAfter === 0 && errors.length === 0 ? 0 : 1
} catch (e) {
  console.log('FAIL ', e.message.split('\n')[0])
  await page.screenshot({ path: '.smoke-shots/update-FAIL.png' })
  process.exitCode = 1
} finally {
  server.kill(); await browser.close()
}
