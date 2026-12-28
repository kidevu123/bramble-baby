/**
 * Every main screen of a household that lives in the app: a made-up baby (Leo) on fortified milk, with a batch, premade
 * bottles in the fridge spots, a full stash, pumping and weighings. For looking at the design as a whole, before and after.
 *   node e2e/design-tour.mjs seed  <out-dir> <base-url>
 *   node e2e/design-tour.mjs shots <out-dir> <base-url> [light|dark] [width] [full]
 * `seed` once on a fresh mock stack, then `shots` as often as wanted. Never run against a real Baby Buddy.
 */
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const [, , MODE = 'shots', OUT = './e2e/out/design-tour', BASE = 'http://localhost:5173', THEME = 'light', WIDTH = '390', FULL = ''] = process.argv
if (!['localhost', '127.0.0.1'].includes(new URL(BASE).hostname)) {
  console.error(`Refusing to run against ${BASE}: this script writes made-up entries.`)
  process.exit(2)
}
const SCHEME = THEME === 'dark' ? 'dark' : 'light'
mkdirSync(OUT, { recursive: true })
const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const at = (back, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() - back); d.setHours(h, m, 0, 0); return d }
const ago = (min) => new Date(Date.now() - min * 60_000)
const BORN = 92

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const ctx = await browser.newContext({ ...devices['iPhone 14'], viewport: { width: Number(WIDTH), height: Number(WIDTH) < 360 ? 640 : 844 }, deviceScaleFactor: 2, colorScheme: SCHEME })
await ctx.addInitScript(() => {
  if (!localStorage.getItem('bramble.prefs')) localStorage.setItem('bramble.prefs', JSON.stringify({ theme: 'system', units: { volume: 'ml', weight: 'lb', length: 'in', temp: 'f' } }))
})
const page = await ctx.newPage()
const problems = []
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push(`console: ${m.text().slice(0, 200)}`) })
const settle = (ms = 700) => page.waitForTimeout(ms)

await page.goto(BASE + '/signin')
await settle(600)
if (MODE === 'shots') await page.screenshot({ path: `${OUT}/00-signin.png` })
await page.getByLabel('Username').fill('admin')
await page.getByLabel('Password').fill('admin')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL((u) => !u.pathname.startsWith('/signin'), { timeout: 15000 })
await settle(1200)
if (page.url().includes('/onboarding')) {
  await page.getByLabel('First name').fill('Leo')
  await page.getByLabel('Birth date or due date').fill(ymd(at(BORN, 12)))
  await page.getByRole('button', { name: 'Start tracking' }).click()
  await page.waitForURL((u) => u.pathname === '/', { timeout: 15000 })
  await settle(1000)
}

if (MODE === 'seed') {
  const token = await page.evaluate(() => localStorage.getItem('bramble.token'))
  const headers = { Authorization: `Token ${token}`, 'Content-Type': 'application/json' }
  const child = (await (await page.request.get(BASE + '/api/children/', { headers })).json()).results[0]
  const call = async (method, path, data) => {
    const r = await page.request.fetch(BASE + path, { method, headers, data })
    if (!r.ok()) console.log('refused', method, path, r.status(), (await r.text()).slice(0, 160))
    return r.json().catch(() => null)
  }
  const post = (path, data) => call('POST', path, { child: child.id, ...data })
  const user = 'admin'
  await call('PUT', `/bramble/settings/${child.id}`, {
    sex: 'female', weightGoalGPerDay: 25, weightGoalSince: ymd(at(40, 12)), caloriesOn: true, calorieGoal: 130, stashOnSave: true,
    fortify: { kcalPerOz: 24, with: 'powder', powder: 'enfamil-gentlease', since: ymd(at(20, 12)) },
    pumps: [{ name: 'Spectra', minutes: 20 }, { name: 'Medela', minutes: 20 }, { name: 'Eufy', minutes: 30 }], pumpsDecided: 2,
  })
  const now = Date.now()
  const past = (d) => d.getTime() < now - 25 * 60_000
  for (let d = 13; d >= 0; d--) {
    for (const [h, ml] of [[1, 90], [4, 85], [7, 100], [10, 95], [13, 100], [16, 90], [19, 105], [22, 95]]) {
      const s = at(d, h, 10 + (d % 4) * 6)
      if (past(s)) await post('/api/feedings/', { start: s.toISOString(), end: new Date(s.getTime() + 20 * 60_000).toISOString(), type: 'fortified breast milk', method: 'bottle', amount: ml + (d % 3) * 5, notes: '', tags: [`caregiver:${user}`, 'kcal:24'] })
    }
    for (const [h, wet, solid] of [[2, true, false], [6, true, true], [9, true, false], [12, true, false], [15, false, true], [18, true, false], [21, true, false]]) {
      const t = at(d, h, 30)
      if (past(t)) await post('/api/changes/', { time: t.toISOString(), wet, solid, color: '', amount: null, notes: '', tags: [`caregiver:${user}`] })
    }
    for (const [h0, m0, h1, m1] of [[8, 0, 9, 30], [11, 15, 12, 45], [14, 30, 16, 0], [17, 30, 18, 10]]) {
      const s = at(d, h0, m0), e = at(d, h1, m1)
      if (past(e)) await post('/api/sleep/', { start: s.toISOString(), end: e.toISOString(), nap: true, notes: '', tags: [`caregiver:${user}`] })
    }
    const ns = at(d + 1, 22, 40), ne = at(d, 6, 0)
    if (past(ne)) await post('/api/sleep/', { start: ns.toISOString(), end: ne.toISOString(), nap: false, notes: '', tags: [`caregiver:${user}`] })
    for (const [h, ml, pump] of [[3, 120, 'Spectra'], [7, 140, 'Spectra'], [11, 110, 'Medela'], [15, 100, 'Eufy'], [19, 115, 'Medela'], [23, 95, 'Spectra']]) {
      const s = at(d, h)
      if (past(s)) await post('/api/pumping/', { start: s.toISOString(), end: new Date(s.getTime() + 20 * 60_000).toISOString(), amount: ml, notes: '', tags: [`pump:${pump}`, `caregiver:${user}`] })
    }
  }
  let lb = 6.4
  for (let d = BORN; d >= 0; d -= 3) {
    const t = at(d, 0, 5)
    if (past(t)) await post('/api/weight/', { weight: Math.round(lb * 100) / 100, date: ymd(t), notes: '12:05 AM' })
    lb += 0.17 + ((d % 5) - 2) * 0.012
  }
  const milk = (when, ml, location) => call('POST', '/bramble/milk', { child: child.id, pumped_at: when.toISOString(), volume_ml: ml, location, client_key: `tour-${when.getTime()}-${ml}` })
  const batchBags = [await milk(ago(60 * 30), 220, 'fridge'), await milk(ago(60 * 27), 200, 'fridge')]
  const bags = [await milk(ago(60 * 20), 140, 'fridge'), await milk(ago(60 * 14), 110, 'fridge'), await milk(ago(60 * 8), 120, 'fridge')]
  void bags
  for (let i = 0; i < 9; i++) await milk(at(8 + i * 3, (i * 5) % 24), 120 + (i % 4) * 10, 'freezer')
  await milk(ago(55), 90, 'room')
  const batch = await call('POST', '/bramble/milk/batch', { child: child.id, takes: batchBags.map((b) => ({ bag: b.id, amount_ml: b.remaining_ml })), kcal_per_oz: 24, added_ml: 10, client_key: `tour-batch-${now}` })
  await call('POST', '/bramble/milk/bottles', { child: child.id, bottles: [1, 2, 3].map((spot) => ({ spot, takes: [{ bag: batch.id, amount_ml: 90 }], client_key: `tour-b${spot}-${now}` })) })
  console.log('seeded')
} else {
  await page.getByRole('button', { name: 'Got it' }).click({ timeout: 1500 }).catch(() => {})
  let n = 0
  const shot = async (name) => { n += 1; await page.screenshot({ path: `${OUT}/${pad(n)}-${name}.png`, fullPage: Boolean(FULL) }) }
  const go = async (path, name, ms = 1500) => { await page.goto(BASE + path); await settle(ms); if (name) await shot(name) }
  const close = async () => { await page.keyboard.press('Escape'); await settle(450) }
  const step = async (name, fn) => { try { await fn() } catch (e) { problems.push(`${name}: ${String(e.message).split('\n')[0]}`) } }
  const tile = (name) => page.locator('main').getByRole('button', { name }).first()

  await go('/', 'home', 2000)
  await step('home-list', async () => { await page.evaluate(() => window.scrollTo(0, 640)); await settle(300); await shot('home-scrolled') })
  for (const [name, re] of [['sheet-bottle', /^Bottle/], ['sheet-nursing', /^Nurs/], ['sheet-diaper', /^Diaper/], ['sheet-pumping', /^Pump/], ['sheet-sleep', /^Sleep/], ['sheet-growth', /^Growth/]]) {
    await step(name, async () => { await go('/', null, 900); await tile(re).click({ timeout: 2500 }); await settle(700); await shot(name); await close() })
  }
  await go('/reports', 'reports-day')
  await step('summary', async () => {
    await page.getByRole('tab', { name: 'Trends' }).click(); await settle(900); await shot('reports-overview')
    for (const c of ['Feeding', 'Pumping', 'Growth']) { await page.getByRole('button', { name: c, exact: true }).click(); await settle(1100); await shot(`reports-${c.toLowerCase()}`) }
  })
  await step('week', async () => { await page.getByRole('tab', { name: 'Week' }).click(); await settle(900); await shot('reports-week') })
  await go('/milk', 'stash')
  await step('stash-list', async () => { await page.evaluate(() => window.scrollTo(0, 620)); await settle(300); await shot('stash-scrolled') })
  await step('premade', async () => { await go('/milk', null, 900); await page.getByRole('button', { name: /^Premade bottle 1,/ }).click(); await settle(700); await shot('sheet-premade'); await close() })
  await step('make', async () => { await page.getByRole('button', { name: 'Make premade bottles' }).click(); await settle(800); await shot('sheet-make-bottles'); await close() })
  await go('/play', 'play')
  await go('/calendar', 'calendar')
  await go('/child', 'child')
  await go('/guide', 'guide')
  await go('/settings', 'settings')
  await go('/insights', 'insights')
  await go('/report', 'report')
  await go('/nap', 'nap')
}
await browser.close()
for (const p of problems) console.log('problem:', p)
console.log(`done (${MODE} ${SCHEME} ${WIDTH}) ${OUT}`)
