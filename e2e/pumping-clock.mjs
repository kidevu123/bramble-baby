/**
 * The pumping timer's clock: a tap on Stop stops it at once, before any volume is typed, so the time spent pouring and
 * measuring is not counted as pumping; the volume and Save come after. The finish can be corrected, taken back ("Keep
 * going"), and is seen by every phone; a volume typed first still makes Stop save in one tap.
 *   MOCK_BB=http://127.0.0.1:<bb-port> node e2e/pumping-clock.mjs <out-dir> <base-url> [light|dark]
 */
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const OUT = process.argv[2] ?? './e2e/out/pumping-clock'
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
for (const t of (await api('GET', '/api/timers/')).body.results ?? []) await api('DELETE', `/api/timers/${t.id}/`)
const MIN = 60_000
const real = Date.now()
const sessions = async () => ((await api('GET', `/api/pumping/?child=${child.id}`)).body.results ?? []).sort((a, b) => b.id - a.id)
const minutes = (p) => (p ? Math.round((new Date(p.end) - new Date(p.start)) / 6000) / 10 : null)
const timer = async (startedMinAgo) => (await api('POST', '/api/timers/', { child: child.id, name: 'pumping', start: new Date(real - startedMinAgo * MIN).toISOString() })).body
const clock = async () => squash(await page.locator('.timer-clock').innerText())

// ---- the report: two minutes of pumping, the milk measured and typed 28 minutes later
let t = await timer(32)
await page.clock.install({ time: new Date(real - 30 * MIN) }) // the phone's clock: two minutes in
await page.goto(`${BASE}/timer/${t.id}`)
await settle(1200)
const round = page.locator('.stop-btn')
check('two minutes in, the clock says so', /^00:02:0\d$/.test(await clock()), await clock())
check('Stop can be tapped before any volume is typed', !(await round.isDisabled()), squash(await round.innerText()))
await shot('running')
if (!(await round.isDisabled())) await round.click()
await settle(700)
await page.clock.fastForward(28 * MIN)
await settle(700)
check('28 minutes later the clock still says two', /^00:02:0\d$/.test(await clock()), await clock())
await shot('stopped')
await page.getByLabel('Volume in mL').fill('30')
await settle(300)
await round.click()
await page.waitForURL((u) => u.pathname === '/', { timeout: 10000 })
await settle(800)
const [first] = await sessions()
check('saved as two minutes, not thirty', minutes(first) >= 2 && minutes(first) < 2.3, `${minutes(first)} min`)
await page.keyboard.press('Escape')
await settle(400)

// ---- stopped is said everywhere, corrected, and taken back
const local = (ms) => { const d = new Date(ms); return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}` }
t = await timer(20)
await page.goto(`${BASE}/timer/${t.id}`)
await settle(1000)
await round.click()
await settle(800)
check('the button is now Save, waiting for the volume, and the cursor is in it', /Save Volume first/.test(squash(await round.innerText())) && (await round.isDisabled()) && (await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Volume in mL' || document.activeElement?.tagName === 'INPUT')))
const fit = []
await page.setViewportSize({ width: 390, height: 764 })
await page.evaluate(() => window.scrollTo(0, 0))
await settle(300)
for (const [name, loc] of [['clock', page.locator('.timer-clock')], ['times', page.locator('.timer-times')], ['Save', round], ['volume', page.getByLabel('Volume in mL')], ['keep going', page.getByRole('button', { name: /Keep going/ })], ['place', page.getByRole('radiogroup', { name: 'Milk goes in' })]]) {
  const b = await loc.boundingBox()
  if (!b || b.y < 0 || b.y + b.height > 764 || b.x < 0 || b.x + b.width > 390) fit.push(`${name} ${b ? `${Math.round(b.y)}–${Math.round(b.y + b.height)}` : 'missing'}`)
}
check('everything a stopped session needs is on one screen at 390 × 764', fit.length === 0, fit.join(', '))
await shot('stopped-764')
await page.setViewportSize({ width: 320, height: 640 })
await settle(300)
check('nothing wider than the screen at 320', !(await overflow()))
await shot('stopped-320')
await page.setViewportSize({ width: 390, height: 844 })
// the finish set by hand: ten minutes after the start
await page.getByLabel('Finished').fill(local(real - 10 * MIN))
await settle(700)
const fixed = await clock()
check('a finish set by hand makes it about ten minutes', /^00:(09|10):\d\d$/.test(fixed), fixed)
await page.getByLabel('Finished').fill(local(real - 25 * MIN))
await settle(500)
check('a finish before the start is refused in words', /not after the start/.test(await page.locator('.timer-times').innerText()) && (await clock()) === fixed, await clock())
await page.goto(BASE + '/')
await settle(1000)
const card = page.locator('.active-timer')
check('Home says it is stopped and waits for the volume, at the same length', /Stopped · add the volume to save it/.test(await card.innerText()) && squash(await card.innerText()).includes(fixed), squash(await card.innerText()))
await shot('home')
await page.locator('.tile-pumping .tile-main').click()
await settle(600)
check('the pumping sheet opens the one there is, never a second', (await sheet().getByRole('button', { name: /Pumping timer already running/ }).count()) === 1)
await page.keyboard.press('Escape')
await settle(400)
// another phone, signed in as the same family
const other = await ctx.browser().newContext({ storageState: await ctx.storageState(), viewport: { width: 390, height: 844 } })
const phone2 = await other.newPage()
await phone2.goto(`${BASE}/timer/${t.id}`)
await phone2.waitForTimeout(1500)
check('the other phone sees the same stopped clock', squash(await phone2.locator('.timer-clock').innerText()) === fixed, squash(await phone2.locator('.timer-clock').innerText()))
await other.close()
await card.click()
await settle(800)
await page.getByRole('button', { name: /Keep going/ }).click()
await settle(800)
check('Keep going: the clock runs again from the start, with Stop back', /^Stop$/.test(squash(await round.innerText())) && !(await page.getByLabel('Finished').count()) && (await clock()) !== fixed, `${await clock()} ${squash(await round.innerText())}`)

// ---- a volume typed first: Stop still saves in one tap
const before = (await sessions()).length
await page.getByLabel('Volume in mL').fill('45')
await settle(200)
await round.click()
await page.waitForURL((u) => u.pathname === '/', { timeout: 10000 })
await settle(800)
await page.keyboard.press('Escape')
check('with the volume typed, Stop saves at once', (await sessions()).length === before + 1 && ((await api('GET', '/api/timers/')).body.results ?? []).length === 0)

// ---- no connection at the tap: the finish is kept on this phone and used
for (const p of await sessions()) await api('DELETE', `/api/pumping/${p.id}/`) // Baby Buddy refuses overlapping sessions
t = await timer(6)
await page.goto(`${BASE}/timer/${t.id}`)
await settle(1000)
await page.route('**/api/timers/**', (r) => (r.request().method() === 'PATCH' ? r.abort() : r.continue()))
await round.click()
await settle(800)
const held = await clock()
check('without a connection the clock still stops, and says where', /No connection: stopped on this phone only/.test(await page.locator('main').innerText()))
await page.clock.fastForward(5 * MIN)
await settle(500)
check('… and stays stopped', (await clock()) === held, `${held} → ${await clock()}`)
await page.unroute('**/api/timers/**')
await page.getByLabel('Volume in mL').fill('20')
await round.click()
await page.waitForURL((u) => u.pathname === '/', { timeout: 10000 })
await settle(800)
const [kept] = await sessions()
const heldMin = Number(held.slice(3, 5)) + Number(held.slice(6)) / 60
check('… and is what is saved', Math.abs(minutes(kept) - heldMin) < 0.2, `${minutes(kept)} min, clock ${held}`)
check('no page errors', problems.length === 0, problems.slice(0, 5).join(' | '))
await browser.close()
console.log(fails ? `${fails} failed` : 'all passed')
process.exit(fails ? 1 : 0)
