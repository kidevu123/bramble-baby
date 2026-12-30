/**
 * Screens left open: what the other phone logs shows by itself (Home, the wall), midnight moves them to the new day
 * (the wall, the Calendar tab, Play), a nursing timer paused for a while is saved as long as its clock said, a family that
 * feeds formula alone gets a formula bottle, and the two times of a sheet do not run into each other on a small phone.
 *   MOCK_BB=http://127.0.0.1:<bb-port> node e2e/left-open.mjs <out-dir> <base-url> [light|dark]
 */
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const OUT = process.argv[2] ?? './e2e/out/left-open'
const BASE = process.argv[3] ?? 'http://localhost:5173'
const SCHEME = process.argv[4] === 'dark' ? 'dark' : 'light'
const BB = process.env.MOCK_BB ?? 'http://127.0.0.1:8000'
if (![BASE, BB].every((u) => ['localhost', '127.0.0.1'].includes(new URL(u).hostname))) {
  console.error('Refusing to run against a non-local stack: this probe writes entries.')
  process.exit(2)
}
mkdirSync(OUT, { recursive: true })

let fails = 0
const problems = []
const check = (name, cond, detail) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} [${SCHEME}] ${name}${cond || detail === undefined ? '' : ` — ${detail}`}`)
  if (!cond) fails += 1
}
const squash = (t) => t.replace(/\s+/g, ' ').trim()
const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d }
const HOUR = 3_600_000

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const ctx = await browser.newContext({ ...devices['iPhone 14'], viewport: { width: 390, height: 844 }, colorScheme: SCHEME })
await ctx.addInitScript(() => { if (!localStorage.getItem('bramble.prefs')) localStorage.setItem('bramble.prefs', JSON.stringify({ theme: 'system', units: { volume: 'ml', weight: 'lb', length: 'in', temp: 'f' } })) })
const page = await ctx.newPage()
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push(`console: ${m.text().slice(0, 300)}`) })
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
page.on('response', (r) => { if (r.status() >= 400 && !/\/api\/profile|\/login\//.test(r.url())) problems.push(`http ${r.status()} ${r.request().method()} ${r.url()}`) })
const settle = (ms = 600) => page.waitForTimeout(ms)
let n = 0
const shot = async (name, fullPage = false) => { n += 1; await page.screenshot({ path: `${OUT}/${String(n).padStart(2, '0')}-${name}-${SCHEME}.png`, fullPage }) }
const sheet = () => page.locator('dialog[open]').last()
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)

// ---- sign in; a child of 5 weeks
await page.goto(BASE + '/signin')
await page.getByLabel('Username').fill('admin')
await page.getByLabel('Password').fill('admin')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL((u) => !u.pathname.startsWith('/signin'), { timeout: 15000 })
await settle(1200)
if (page.url().includes('/onboarding')) {
  await page.getByLabel('First name').fill('Ada')
  await page.getByLabel('Birth date or due date').fill(ymd(daysAgo(35)))
  await page.getByRole('button', { name: 'Start tracking' }).click()
  await page.waitForURL((u) => u.pathname === '/', { timeout: 15000 })
}
await settle(1200)
const token = await page.evaluate(() => localStorage.getItem('bramble.token'))
const headers = { Authorization: `Token ${token}`, 'Content-Type': 'application/json' }
const api = async (method, path, body) => {
  const r = await fetch(BB + path, { method, headers, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) }
}
const companion = async (method, path, body) => {
  const r = await fetch(`${BASE}/bramble${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, body: await r.json().catch(() => null) }
}
const child = (await api('GET', '/api/children/')).body.results[0]
const MIN = 60_000
const feed = (minAgo, amount, type = 'formula') => { const at = new Date(Date.now() - minAgo * MIN).toISOString(); return api('POST', '/api/feedings/', { child: child.id, start: at, end: at, type, method: 'bottle', amount, notes: '', tags: [] }) }

// ---- a formula-only family: the sheet opens on formula, and follows a breast-milk bottle back
await feed(300, 61)
await page.goto(BASE + '/')
await settle(1500)
await page.locator('.tile, .home-tile').filter({ hasText: 'Bottle' }).first().click()
await settle()
await sheet().getByLabel(/Amount in/).first().fill('77')
await sheet().getByRole('button', { name: 'Save', exact: true }).click()
await settle(1200)
let feeds = (await api('GET', `/api/feedings/?child=${child.id}`)).body.results
check('a new bottle of a formula-only family is formula', feeds.find((f) => f.amount === 77)?.type === 'formula', JSON.stringify(feeds.map((f) => [f.amount, f.type])))

// ---- a nursing timer paused a quarter of an hour ago, finished now
const t = (await api('POST', '/api/timers/', { child: child.id, name: 'nursing:L=600;R=0;A=-;S=0', start: new Date(Date.now() - 25 * MIN).toISOString() })).body
await page.goto(`${BASE}/timer/${t.id}`)
await settle(1200)
await page.getByRole('button', { name: /Finish/ }).click()
await settle(1200)
feeds = (await api('GET', `/api/feedings/?child=${child.id}`)).body.results
const nursed = feeds.find((f) => /breast/.test(f.method) && f.method !== 'bottle')
check('… is saved as the ten minutes its clock showed', nursed && Math.round((new Date(nursed.end) - new Date(nursed.start)) / MIN) === 10, JSON.stringify(nursed && [nursed.start, nursed.end]))

// ---- two times side by side on a small phone
await page.setViewportSize({ width: 320, height: 640 })
await page.goto(BASE + '/')
await settle(1000)
await page.locator('.tile, .home-tile').filter({ hasText: 'Sleep' }).first().click()
await settle()
const y = daysAgo(1)
const boxes = sheet().locator('.time-pair input[type=datetime-local]')
await boxes.nth(1).fill(`${ymd(y)}T23:21`)
await boxes.nth(0).fill(`${ymd(y)}T21:51`)
await settle(300)
const spill = await sheet().locator('.time-pair .time-field').evaluateAll((els) => els.slice(0, 2).map((el) => { const b = el.getBoundingClientRect(); const v = document.createRange(); v.selectNodeContents(el.querySelector('.time-field-value')); const rects = [...v.getClientRects()].filter((r) => r.width > 1 && r.height < 40); return Math.round(Math.max(...rects.map((r) => Math.max(r.right - b.right, b.left - r.left)))) }))
check('both times of last evening stay inside their boxes at 320', spill.length === 2 && spill.every((x) => x <= 0), JSON.stringify(spill))
await shot('times-320')
await page.setViewportSize({ width: 390, height: 844 })

// ---- left open: the other phone logs, a minute later it is here. The clock of the page is ours from now on.
const open = async (path, at) => {
  const p = await ctx.newPage()
  p.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
  await p.clock.install({ time: at })
  await p.goto(BASE + path)
  await p.waitForTimeout(1500)
  return p
}
const home = await open('/', new Date())
check('Home has no such bottle yet', !/111 mL/.test(await home.locator('main').innerText()))
await feed(3, 111)
await home.clock.runFor(61_000)
await home.waitForTimeout(1500)
check('a bottle logged on the other phone is on a Home left open within a minute', /111 mL/.test(squash(await home.locator('main').innerText())))
await home.close()

// ---- midnight
const eve = new Date(); eve.setHours(23, 58, 0, 0)
const next = new Date(eve.getTime() + 10 * MIN)
for (const [name, path] of [['the wall', '/wall'], ['the Calendar tab', '/calendar']]) {
  const p = await open(path, eve)
  if (path === '/calendar') await p.getByRole('tab', { name: 'Day', exact: true }).click()
  // The day in view is the one the page has chosen (a phone) or its today (the wall), and both must be the new one.
  const days = () => p.locator('.cal-head').evaluateAll((els) => ({ today: els.find((e) => e.classList.contains('is-today'))?.dataset.day, chosen: els.find((e) => e.classList.contains('is-chosen'))?.dataset.day }))
  const before = await days()
  await p.clock.runFor(4 * MIN)
  await p.waitForTimeout(1200)
  const after = await days()
  const on = (d, x) => d.today === ymd(x) && (path === '/wall' || d.chosen === ymd(x))
  check(`${name} is on the new day after midnight`, on(before, eve) && on(after, next), JSON.stringify([before, after]))
  await p.screenshot({ path: `${OUT}/midnight-${path.slice(1)}-${SCHEME}.png` })
  await p.close()
}
const play = await open('/play', eve)
const ideas = async () => (await play.locator('main button').allInnerTexts()).slice(0, 3).join('|')
const first = await ideas()
await play.clock.runFor(4 * MIN)
await play.waitForTimeout(800)
check('Play has the new day’s ideas after midnight', first !== (await ideas()), first)
await play.close()

check('nothing wider than the phone', !(await overflow()))
for (const p of problems) console.log('PROBLEM', p)
console.log(`\n${fails} failures, ${problems.length} problems (${SCHEME}); screenshots in ${OUT}`)
await browser.close()
process.exit(fails || problems.length ? 1 : 0)
