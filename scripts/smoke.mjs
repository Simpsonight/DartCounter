// Browser smoke test for DartCounter.
// Usage: npm run build && npm run smoke   (needs Google Chrome installed; uses playwright-core, channel "chrome")
// Set BASE=http://host:port to test a running server instead of the local .output build.
// Screenshots land in .smoke-shots/ (git-ignored).
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { spawn } from 'node:child_process'

const PORT = 3123
const BASE = process.env.BASE ?? `http://127.0.0.1:${PORT}`
const OUT = new URL('../.smoke-shots/', import.meta.url).pathname
mkdirSync(OUT, { recursive: true })

let server = null
if (!process.env.BASE) {
  server = spawn('node', ['.output/server/index.mjs'], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' }, stdio: 'ignore' })
  const until = Date.now() + 10_000
  while (Date.now() < until) {
    try { await fetch(BASE); break } catch { await new Promise(r => setTimeout(r, 200)) }
  }
}

const results = []
const consoleErrors = []
let shotNo = 0

// Fake camera (moving test pattern) for the camera-mode scenario
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const context = await browser.newContext({ viewport: { width: 430, height: 932 }, permissions: ['camera'] })
const page = await context.newPage()
page.on('console', msg => { if (msg.type() === 'error' && !msg.text().includes('_vercel/insights')) consoleErrors.push(msg.text()) })
page.on('pageerror', err => consoleErrors.push(`pageerror: ${err.message}`))

const shot = async (name) => {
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
    await shot(`FAIL-${name.replace(/\W+/g, '_')}`)
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg) }
const sleep = ms => new Promise(r => setTimeout(r, ms))

// ---------- UI helpers ----------
const numpadBtn = (label) => page.getByRole('button', { name: label, exact: true })

const dart = async (score, mult = 1) => {
  if (mult === 2) await numpadBtn('Double').click()
  if (mult === 3) await numpadBtn('Triple').click()
  await numpadBtn(String(score)).click()
}

/** Score shown on the card that carries this player name. */
const cardScore = async (name) => {
  const card = page.locator('div.rounded-lg').filter({ has: page.locator('div.text-lg', { hasText: name }) }).first()
  const txt = await card.locator('div.text-5xl').first().innerText()
  return Number(txt.trim())
}
const isActive = async (name) => {
  const card = page.locator('div.rounded-lg').filter({ has: page.locator('div.text-lg', { hasText: name }) }).first()
  const cls = await card.getAttribute('class')
  return cls.includes('border-l-primary-500')
}
const turn = async (darts) => {
  for (const [s, m] of darts) await dart(s, m)
  await sleep(600) // 300ms auto-submit + persistence
}
const waitForToast = async (title, timeout = 3000) => {
  await page.getByText(title, { exact: false }).first().waitFor({ state: 'visible', timeout })
}
const matchStatus = async () => {
  const el = page.getByText(/Set \d+ - Leg \d+/)
  return (await el.count()) ? (await el.first().innerText()).trim() : ''
}

const T180 = [[20, 3], [20, 3], [20, 3]]
const TO40 = [[20, 3], [20, 1], [7, 3]] // 101: 141 → 40

/** Create a game via the UI. players: names (created once, then reused). */
const createdPlayers = new Set()
const newGame = async ({ mode = '501', players = [], bot = null, sets = 1, legs = 1 }) => {
  await page.goto(`${BASE}/game/new`)
  await page.getByRole('button', { name: mode, exact: false }).first().click()
  for (const name of players) {
    if (createdPlayers.has(name)) {
      await page.getByRole('button', { name, exact: false }).first().click()
    } else {
      await page.getByRole('button', { name: '+ Create New Player' }).click()
      await page.fill('#player-name', name)
      await page.getByRole('button', { name: 'Create & Add Player' }).click()
      createdPlayers.add(name)
    }
  }
  if (bot) {
    await page.getByRole('button', { name: 'Gegen Bot spielen' }).click()
    await page.getByRole('button', { name: bot, exact: false }).first().click()
  }
  if (sets > 1) await page.getByRole('button', { name: `Best of ${sets}`, exact: true }).first().click()
  if (legs > 1) await page.getByRole('button', { name: `Best of ${legs}`, exact: true }).last().click()
  await page.getByRole('button', { name: 'Start Game' }).click()
  await page.waitForURL(/\/game\/[0-9a-f-]{36}$/)
  await page.locator('.numpad-btn').first().waitFor({ state: 'visible', timeout: 5000 }).catch(() => {})
  return page.url()
}

// ---------- Scenarios ----------
await page.goto(BASE)
await shot('home')

// 1-3: two humans, best of 3 legs
let gameUrl
await step('1. Best of 3 legs: checkout → LEG WON toast, scores reset, player 2 starts leg 2', async () => {
  gameUrl = await newGame({ players: ['Anna', 'Ben'], legs: 3 })
  await turn(T180); await turn(T180) // A 321, B 321
  await turn(T180); await turn(T180) // A 141, B 141
  await turn(TO40) // A 40
  await turn([[1, 1], [0, 1], [0, 1]]) // B 140
  assert((await cardScore('Anna')) === 40, `Anna should be 40, is ${await cardScore('Anna')}`)
  assert((await cardScore('Ben')) === 140, `Ben should be 140, is ${await cardScore('Ben')}`)
  await dart(20, 2) // checkout
  await waitForToast('LEG WON')
  await shot('leg-won')
  await sleep(600)
  assert((await cardScore('Anna')) === 501 && (await cardScore('Ben')) === 501, 'scores reset to 501')
  assert((await matchStatus()).includes('Leg 2'), `status should show Leg 2: ${await matchStatus()}`)
  assert(await isActive('Ben'), 'Ben should start leg 2')
})

await step('2. Undo right after the checkout restores both scores and leg 1', async () => {
  await numpadBtn('⌫ Delete').click()
  await sleep(500)
  assert((await cardScore('Anna')) === 40, `Anna should be back at 40, is ${await cardScore('Anna')}`)
  assert((await cardScore('Ben')) === 140, `Ben should be back at 140, is ${await cardScore('Ben')}`)
  assert((await matchStatus()).includes('Leg 1'), `status should show Leg 1: ${await matchStatus()}`)
  assert(await isActive('Anna'), 'Anna should be on throw again')
  await shot('after-undo')
})

await step('3. Other player wins leg 2 → leg 3 starts with player 1', async () => {
  await turn([[20, 2]]) // Anna checkout again → leg 2, Ben starts
  await sleep(300)
  assert(await isActive('Ben'), 'Ben starts leg 2')
  await turn(T180); await turn(T180) // B 321, A 321
  await turn(T180); await turn(T180) // B 141, A 141
  await turn(TO40) // B 40
  await turn([[1, 1], [0, 1], [0, 1]]) // A 140
  await turn([[20, 2]]) // Ben checkout
  await sleep(300)
  assert((await matchStatus()).includes('Leg 3'), `status should show Leg 3: ${await matchStatus()}`)
  assert(await isActive('Anna'), 'Anna starts leg 3')
  await turn([[1, 1], [0, 1], [0, 1]])
  assert((await cardScore('Anna')) === 500, 'Anna threw first in leg 3')
  await shot('leg3')
})

await step('4. Best of 3 sets, 1 leg: first checkout shows SET WON', async () => {
  await newGame({ players: ['Anna', 'Ben'], sets: 3 })
  await turn(T180); await turn(T180); await turn(T180); await turn(T180); await turn(TO40); await turn([[1, 1], [0, 1], [0, 1]])
  await dart(20, 2)
  await waitForToast('SET WON')
  await shot('set-won')
  await sleep(600)
  assert((await matchStatus()).includes('Set 2'), `status should show Set 2: ${await matchStatus()}`)
})

await step('5. Exit while bot is throwing: no error, home, game gone after reload', async () => {
  const url = await newGame({ players: ['Anna'], bot: 'Anfänger' })
  await turn(T180) // Anna, then bot starts after 500ms
  await page.getByText(/wirft|ist am Zug/).first().waitFor({ state: 'visible', timeout: 5000 })
  await sleep(1500) // bot mid-turn (easy: 1-2s per dart)
  const errorsBefore = consoleErrors.length
  await page.getByTitle('Exit game').click()
  await page.getByRole('button', { name: 'Exit Game', exact: true }).click()
  await page.waitForURL(`${BASE}/`)
  await sleep(2500) // let any zombie bot timers fire
  assert(consoleErrors.length === errorsBefore, `console errors after exit: ${consoleErrors.slice(errorsBefore).join(' | ')}`)
  await page.goto(url)
  await page.getByText('Game Not Found').waitFor({ state: 'visible', timeout: 5000 })
  await shot('exit-during-bot')
})

await step('6. Reload mid-game keeps scores, drops pending darts', async () => {
  const url = await newGame({ players: ['Anna', 'Ben'] })
  await turn(T180); await turn([[5, 1], [0, 1], [0, 1]]) // A 321, B 496
  await dart(20, 3) // pending for Anna
  assert((await cardScore('Anna')) === 261, 'provisional score shown while dart pending')
  await page.reload()
  await page.locator('.numpad-btn').first().waitFor({ state: 'visible', timeout: 5000 })
  assert((await cardScore('Anna')) === 321, `Anna after reload should be 321, is ${await cardScore('Anna')}`)
  assert((await cardScore('Ben')) === 496, `Ben after reload should be 496, is ${await cardScore('Ben')}`)
  assert(await isActive('Anna'), 'Anna still on throw')
  assert(page.url() === url, 'same game url')
  await shot('after-reload')
})

await step('7. Training (1 player) checkout → match toast without -Infinity', async () => {
  await newGame({ mode: '301', players: ['Anna'] })
  await turn(T180) // 121
  await turn(TO40) // 20
  await dart(10, 2)
  await waitForToast('MATCH WON')
  const toast = await page.getByText(/wins the match/).first().innerText()
  assert(!toast.includes('Infinity'), `toast contains Infinity: ${toast}`)
  assert(toast.includes('1-0'), `toast should read 1-0: ${toast}`)
  await page.getByText('Congratulations!').waitFor({ state: 'visible', timeout: 3000 })
  await shot('training-won')
})

await step('8. Human + bot, best of 3 legs: bot wins leg 1 and opens leg 2 by itself', async () => {
  await newGame({ players: ['Anna'], bot: 'Profi', legs: 3 })
  const deadline = Date.now() + 120_000
  while (!(await matchStatus()).includes('Leg 2')) {
    assert(Date.now() < deadline, 'bot did not win leg 1 within 2 minutes')
    // human throws three misses, then wait until the numpad is back (bot done) or leg changed
    await page.locator('.numpad-btn').first().waitFor({ state: 'visible', timeout: 15000 })
    await turn([[0, 1], [0, 1], [0, 1]])
    await sleep(500)
    const t0 = Date.now()
    while (Date.now() - t0 < 15000) {
      if ((await matchStatus()).includes('Leg 2')) break
      if (await page.locator('.numpad-btn').first().isVisible()) break
      await sleep(250)
    }
  }
  await shot('bot-won-leg1')
  // Bot must start leg 2 on its own: its score must drop below 501 without any human input
  const botName = 'Profi Bot'
  const t0 = Date.now()
  let botScore = 501
  while (Date.now() - t0 < 15000) {
    botScore = await cardScore(botName)
    if (botScore < 501) break
    await sleep(300)
  }
  assert(botScore < 501, `bot did not throw in leg 2 (still ${botScore}) — stall`)
  assert(!(await page.locator('.numpad-btn').first().isVisible()) || (await cardScore(botName)) < 501, 'bot turn happened')
  await shot('bot-opens-leg2')
})

await step('9. /online without Supabase config shows the hint, no errors', async () => {
  await page.goto(`${BASE}/online`)
  await page.getByText('Online-Modus ist nicht konfiguriert').waitFor({ state: 'visible', timeout: 5000 })
  await page.goto(`${BASE}/online/join/ABCD23`)
  await page.getByText('Online-Modus ist nicht konfiguriert').waitFor({ state: 'visible', timeout: 5000 })
  await shot('online-unconfigured')
})

await step('10. Camera mode: calibrate with the fake camera, numpad fallback without auto-submit, correct a dart, cancel recalibration, camera off mid-turn', async () => {
  // A stored calibration in the green range (40° from the right, 0.8 m) is the starting position of the four points
  await page.goto(BASE)
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('DartCounterDB')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const store = open.result.transaction('settings', 'readwrite').objectStore('settings')
      const get = store.get('app-settings')
      get.onsuccess = () => {
        const value = {
          ...(get.result?.value ?? {}),
          cameraCalibration: [{ x: 0.519, y: 0.222 }, { x: 0.6355, y: 0.5498 }, { x: 0.4818, y: 0.7664 }, { x: 0.3967, y: 0.462 }],
        }
        const put = store.put({ key: 'app-settings', value })
        put.onsuccess = () => resolve(true)
        put.onerror = () => reject(put.error)
      }
    }
  }))
  const errorsBefore = consoleErrors.length
  await newGame({ players: ['Anna', 'Ben'] })
  await page.getByTestId('camera-toggle').click()
  await page.getByTestId('calibration').waitFor({ state: 'visible', timeout: 5000 })
  await page.getByTestId('calibration-quality').waitFor({ state: 'visible', timeout: 5000 })
  const level = await page.getByTestId('calibration-quality').getAttribute('data-level')
  await shot('camera-calibration')
  assert(level === 'green', `stored calibration should be rated green, is ${level}`)
  await page.getByRole('button', { name: 'Übernehmen' }).click()
  await page.getByTestId('camera-panel').waitFor({ state: 'visible', timeout: 5000 })
  await sleep(1500)
  // The worker runs (a failed worker would switch the status to "Kamera aus")
  const status = await page.getByTestId('camera-status').innerText()
  assert(!status.includes('Kamera aus'), `vision worker not running: ${status}`)

  // Numpad fallback: three darts stay pending until the button is pressed
  await page.getByTestId('camera-numpad-toggle').click()
  await dart(20, 3); await dart(20); await dart(5)
  await sleep(700)
  assert(await isActive('Anna'), 'no auto-submit in camera mode')
  assert((await cardScore('Anna')) === 416, `provisional score should be 416, is ${await cardScore('Anna')}`)
  await shot('camera-pending')
  await page.getByTestId('camera-submit').click()
  await sleep(500)
  assert((await cardScore('Anna')) === 416 && await isActive('Ben'), 'turn submitted by the button, Ben on throw')

  // Correct the second dart: select its chip, pick the right field
  await dart(20); await dart(20); await dart(20)
  await page.getByTestId('camera-chip-1').click()
  await dart(20, 3)
  const chip = await page.getByTestId('camera-chip-1').innerText()
  assert(chip.includes('T20'), `chip should show T20, shows ${chip}`)
  await page.getByTestId('camera-submit').click()
  await sleep(500)
  assert((await cardScore('Ben')) === 401, `Ben should be 401, is ${await cardScore('Ben')}`)

  // "Kalibrieren" and then "Abbrechen" returns to the running camera mode
  await page.getByRole('button', { name: 'Kalibrieren' }).click()
  await page.getByTestId('calibration').waitFor({ state: 'visible', timeout: 3000 })
  await page.getByRole('button', { name: 'Abbrechen' }).click()
  await page.getByTestId('calibration').waitFor({ state: 'detached', timeout: 3000 })
  await sleep(300)
  assert(await page.getByTestId('camera-panel').isVisible(), 'camera mode still on after cancelling the recalibration')
  assert(!(await page.getByTestId('camera-status').innerText()).includes('Kamera aus'), 'vision still running after cancelling')

  // Camera off with a complete turn pending: the numpad offers a submit button
  await dart(20, 3); await dart(20, 3); await dart(20, 3)
  await page.getByTestId('camera-toggle').click()
  await page.getByTestId('camera-panel').waitFor({ state: 'detached', timeout: 3000 })
  assert(await isActive('Anna'), 'turn still pending after switching the camera off')
  await page.getByTestId('score-submit').click()
  await sleep(500)
  assert((await cardScore('Anna')) === 236 && await isActive('Ben'), `Anna should be 236 and Ben on throw, Anna is ${await cardScore('Anna')}`)
  // The normal numpad with auto-submit is back
  await turn(T180)
  assert((await cardScore('Ben')) === 221, `Ben should be 221, is ${await cardScore('Ben')}`)
  assert(consoleErrors.length === errorsBefore, `console errors in camera mode: ${consoleErrors.slice(errorsBefore).join(' | ')}`)
  await shot('camera-off')
})

await shot('final')
await browser.close()
server?.kill()

console.log('\nConsole errors:', consoleErrors.length ? consoleErrors : 'none')
const failed = results.filter(r => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} steps passed`)
process.exit(failed.length ? 1 : 0)
