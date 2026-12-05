// Two-browser smoke test for the online mode (host + guest) against the production build.
// Needs NUXT_PUBLIC_SUPABASE_URL / NUXT_PUBLIC_SUPABASE_KEY (from .env or the environment);
// without them it prints a hint and exits 0 so CI stays green.
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'

// ---- env -------------------------------------------------------------------
const loadDotEnv = () => {
  if (!existsSync('.env')) return
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
loadDotEnv()
const URL_ = process.env.NUXT_PUBLIC_SUPABASE_URL
const KEY = process.env.NUXT_PUBLIC_SUPABASE_KEY
if (!URL_ || !KEY) {
  console.log('smoke:online skipped — NUXT_PUBLIC_SUPABASE_URL / NUXT_PUBLIC_SUPABASE_KEY not set')
  process.exit(0)
}

// ---- server ----------------------------------------------------------------
const PORT = 3124
const BASE = process.env.BASE ?? `http://127.0.0.1:${PORT}`
let server = null
if (!process.env.BASE) {
  server = spawn('node', ['.output/server/index.mjs'], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', NUXT_PUBLIC_SUPABASE_URL: URL_, NUXT_PUBLIC_SUPABASE_KEY: KEY },
    stdio: 'ignore',
  })
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    try {
      const r = await fetch(BASE)
      if (r.ok) break
    } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 200))
  }
}

const OUT = '.smoke-shots/online/'
mkdirSync(OUT, { recursive: true })
const results = []
const consoleErrors = []
let shotNo = 0

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const newPage = async (label) => {
  const context = await browser.newContext({ viewport: { width: 430, height: 932 } })
  const page = await context.newPage()
  page.on('console', msg => {
    if (msg.type() === 'error' && !msg.text().includes('_vercel/insights')) consoleErrors.push(`[${label}] ${msg.text()}`)
  })
  page.on('pageerror', err => consoleErrors.push(`[${label}] pageerror: ${err.message}`))
  return page
}
const host = await newPage('host')
const guest = await newPage('guest')

const shot = async (page, name) => {
  shotNo++
  await page.screenshot({ path: `${OUT}${String(shotNo).padStart(2, '0')}-${name}.png` })
}
const step = async (name, fn) => {
  try {
    await fn()
    results.push({ name, ok: true })
    console.log(`PASS  ${name}`)
  } catch (e) {
    results.push({ name, ok: false, error: e.message })
    console.log(`FAIL  ${name}\n      ${e.message.split('\n')[0]}`)
    await shot(host, `FAIL-host-${name.replace(/\W+/g, '_')}`)
    await shot(guest, `FAIL-guest-${name.replace(/\W+/g, '_')}`)
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg) }
const sleep = ms => new Promise(r => setTimeout(r, ms))
/** Wait until Vue has mounted (SSR markup is clickable before hydration, clicks would be lost). */
const hydrated = page => page.waitForFunction(() => !!document.querySelector('#__nuxt')?.__vue_app__, null, { timeout: 15000 })
const open = async (page, url) => {
  await page.goto(url)
  await hydrated(page)
}

// ---- UI helpers (same markup as the local smoke test) ------------------------
const numpadBtn = (page, label) => page.getByRole('button', { name: label, exact: true })
const dart = async (page, score, mult = 1) => {
  if (mult === 2) await numpadBtn(page, 'Double').click()
  if (mult === 3) await numpadBtn(page, 'Triple').click()
  await numpadBtn(page, String(score)).click()
}
const turn = async (page, darts) => {
  for (const [s, m] of darts) await dart(page, s, m)
  await sleep(800) // 300ms auto-submit + round trip
}
const card = (page, name) => page.locator('div.rounded-lg').filter({ has: page.locator('div.text-lg', { hasText: name }) }).first()
const cardScore = async (page, name) => Number((await card(page, name).locator('div.text-5xl').first().innerText()).trim())
const waitForScore = async (page, name, expected, timeout = 8000) => {
  const t0 = Date.now()
  let last = NaN
  while (Date.now() - t0 < timeout) {
    last = await cardScore(page, name).catch(() => NaN)
    if (last === expected) return
    await sleep(200)
  }
  throw new Error(`${name} should show ${expected}, shows ${last}`)
}
const createPlayer = async (page, name) => {
  await page.getByRole('button', { name: '+ Neuer Spieler' }).click()
  await page.fill('#player-name', name)
  await page.getByRole('button', { name: 'Anlegen', exact: true }).click()
  await page.getByRole('button', { name, exact: false }).first().waitFor({ state: 'visible', timeout: 5000 })
}

const HOST = 'Hanna'
const GUEST = 'Gustav'
let code = ''

// ---- scenarios -------------------------------------------------------------
await step('1. Host creates a room', async () => {
  await open(host, `${BASE}/online`)
  await host.getByText('Wer bist du?').waitFor({ state: 'visible', timeout: 10000 })
  await createPlayer(host, HOST)
  await host.getByRole('button', { name: 'Raum erstellen' }).click()
  await host.waitForURL(/\/online\/[A-HJ-NP-Z2-9]{6}$/, { timeout: 15000 })
  code = host.url().split('/').pop()
  await host.getByText('Verbunden').waitFor({ state: 'visible', timeout: 15000 })
  await shot(host, 'host-lobby')
})

await step('2. Guest types the code into the boxes, lands on the join page, both lobbies show both players', async () => {
  await open(guest, `${BASE}/online`)
  await guest.getByText('Wer bist du?').waitFor({ state: 'visible', timeout: 10000 })
  await guest.getByLabel('Zeichen 1 von 6').click()
  await guest.keyboard.type(code.slice(0, 3), { delay: 50 })
  await guest.keyboard.press('Backspace') // one correction
  await guest.keyboard.type(code.slice(2), { delay: 50 })
  await guest.waitForURL(`${BASE}/online/join/${code}`, { timeout: 10000 })
  await guest.getByText('Wer bist du?').waitFor({ state: 'visible', timeout: 10000 })
  await createPlayer(guest, GUEST)
  await guest.getByRole('button', { name: 'Beitreten', exact: true }).click()
  await guest.waitForURL(`${BASE}/online/${code}`, { timeout: 15000 })
  await guest.getByText(HOST, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 })
  await host.getByText(GUEST, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 })
  await shot(guest, 'guest-lobby')
})

await step('3. Host picks 301 and starts; guest lands in the game and waits for the host', async () => {
  await host.getByRole('button', { name: '301', exact: true }).click()
  await host.getByRole('button', { name: 'Spiel starten' }).click()
  await host.waitForURL(/\/game\/[0-9a-f-]{36}$/, { timeout: 15000 })
  await guest.getByText(`${HOST} wirft...`).waitFor({ state: 'visible', timeout: 15000 })
  assert((await cardScore(guest, HOST)) === 301, 'guest sees host at 301')
  assert((await cardScore(guest, GUEST)) === 301, 'guest sees himself at 301')
  await shot(guest, 'guest-waiting')
})

await step('4. Host throws 180, guest sees it live', async () => {
  await turn(host, [[20, 3], [20, 3], [20, 3]])
  await waitForScore(guest, HOST, 121)
  await guest.locator('.numpad-btn').first().waitFor({ state: 'visible', timeout: 8000 })
})

await step('4b. Host corrects the last dart of his turn while the guest is on throw', async () => {
  await host.getByRole('button', { name: 'Letzten Dart korrigieren' }).click()
  await host.locator('.numpad-btn').first().waitFor({ state: 'visible', timeout: 8000 })
  await waitForScore(host, HOST, 181) // two darts pending again
  await waitForScore(guest, HOST, 181)
  await guest.getByText(`${HOST} wirft...`).waitFor({ state: 'visible', timeout: 8000 })
  await dart(host, 20, 3) // third dart again → auto-submit
  await waitForScore(guest, HOST, 121)
  await guest.locator('.numpad-btn').first().waitFor({ state: 'visible', timeout: 8000 })
})

await step('5. Guest enters a dart, deletes it, then throws 15; host card updates', async () => {
  await dart(guest, 20, 3)
  await waitForScore(host, GUEST, 241) // provisional on the host card
  await numpadBtn(guest, '⌫ Delete').click()
  await waitForScore(host, GUEST, 301)
  await turn(guest, [[5, 1], [5, 1], [5, 1]])
  await waitForScore(host, GUEST, 286)
  await waitForScore(guest, GUEST, 286)
  await shot(host, 'host-after-guest-turn')
})

await step('5b. Guest corrects the last dart of his turn while the host is on throw', async () => {
  await guest.getByText(`${HOST} wirft...`).waitFor({ state: 'visible', timeout: 8000 })
  await guest.getByRole('button', { name: 'Letzten Dart korrigieren' }).click()
  await guest.locator('.numpad-btn').first().waitFor({ state: 'visible', timeout: 8000 })
  await waitForScore(host, GUEST, 291) // two darts pending again (301 - 10)
  await waitForScore(guest, GUEST, 291)
  await dart(guest, 5, 1) // third dart again → auto-submit
  await waitForScore(host, GUEST, 286)
  await waitForScore(guest, GUEST, 286)
  await host.locator('.numpad-btn').first().waitFor({ state: 'visible', timeout: 8000 })
  await shot(guest, 'guest-after-correction')
})

await step('6. Host throws to 40; guest reloads and rejoins with the same state', async () => {
  await turn(host, [[20, 3], [13, 1], [4, 2]]) // 121 → 40
  await waitForScore(guest, HOST, 40)
  await guest.reload()
  await hydrated(guest)
  await guest.waitForURL(`${BASE}/online/join/${code}`, { timeout: 15000 })
  await guest.getByRole('button', { name: 'Beitreten', exact: true }).click()
  await guest.waitForURL(`${BASE}/online/${code}`, { timeout: 15000 })
  await waitForScore(guest, HOST, 40, 15000)
  await waitForScore(guest, GUEST, 286)
  await shot(guest, 'guest-after-reload')
})

await step('7. Guest throws, host checks out, both see MATCH WON and the result screen', async () => {
  await turn(guest, [[5, 1], [5, 1], [5, 1]]) // 286 → 271
  await waitForScore(host, GUEST, 271)
  await dart(host, 20, 2) // checkout
  await host.getByText('MATCH WON').waitFor({ state: 'visible', timeout: 8000 })
  await guest.getByText('MATCH WON').waitFor({ state: 'visible', timeout: 8000 })
  await host.getByText('Congratulations!').waitFor({ state: 'visible', timeout: 8000 })
  await guest.getByText('Congratulations!').waitFor({ state: 'visible', timeout: 8000 })
  await shot(guest, 'guest-completed')
})

await step('8. Both histories contain the match', async () => {
  await open(host, `${BASE}/history`)
  await host.getByText(GUEST, { exact: false }).first().waitFor({ state: 'visible', timeout: 10000 })
  await open(guest, `${BASE}/history`)
  await guest.getByText(HOST, { exact: false }).first().waitFor({ state: 'visible', timeout: 10000 })
  await shot(guest, 'guest-history')
})

await browser.close()
server?.kill()

console.log('\nConsole errors:', consoleErrors.length ? consoleErrors : 'none')
const failed = results.filter(r => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} steps passed`)
process.exit(failed.length || consoleErrors.length ? 1 : 0)
