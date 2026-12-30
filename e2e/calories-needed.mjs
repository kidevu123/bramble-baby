/**
 * What a day needs beside what was taken in (Settings › Calories & fortifying on): the FAO/WHO average for the age and
 * weight in History › Trends › Feeding's tiles and as a line across the days, the readout of a day, History › Day, the
 * pediatrician report and the goal field; the doctor's goal in its place once there is one; the caution beside a baby
 * the average leaves out; nothing by age in the NICU; solids and nursing never judged.
 *   MOCK_BB=http://127.0.0.1:<bb-port> node e2e/calories-needed.mjs <out-dir> <base-url> [light|dark]
 * Start from a fresh mock stack.
 */
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const OUT = process.argv[2] ?? './e2e/out/calories-needed'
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
for (const f of (await api('GET', `/api/feedings/?child=${child.id}`)).body.results ?? []) await api('DELETE', `/api/feedings/${f.id}/`)
for (const w of (await api('GET', `/api/weight/?child=${child.id}`)).body.results ?? []) await api('DELETE', `/api/weight/${w.id}/`)
const set = (patch) => companion('PUT', `/settings/${child.id}`, patch)
await set({ caloriesOn: true, calorieGoal: null, fortify: null, formulaKcalPerOz: null, sex: 'female', nicu: null, bornAtDays: null })
const at = (n, h) => { const d = daysAgo(n); d.setHours(h, 0, 0, 0); return d.toISOString() }
const feed = (n, h, extra = {}) => api('POST', '/api/feedings/', { child: child.id, start: at(n, h), end: at(n, h), type: 'formula', method: 'bottle', amount: 90, notes: '', tags: [], ...extra })
const weigh = (n, weight) => api('POST', '/api/weight/', { child: child.id, weight, date: ymd(daysAgo(n)), notes: '9:00 AM' })
// 8 lb 12 oz (3.97 kg); each of the last six full days seven or six bottles of 90 mL at 20 kcal/oz
let weighing = (await weigh(20, 8.75)).body
for (let n = 1; n <= 6; n += 1) for (const h of [7, 9, 11, 13, 15, 17, 19].slice(0, n % 2 ? 7 : 6)) await feed(n, h)

const openFeeding = async () => {
  await page.goto(BASE + '/reports')
  await settle(1000)
  await page.getByRole('tab', { name: 'Trends' }).click()
  await settle(500)
  await page.getByRole('button', { name: 'Feeding', exact: true }).click()
  await settle(1200)
}

const tile = async (id) => ((await page.getByTestId(id).count()) ? squash(await page.getByTestId(id).innerText()) : 'missing')
// What the table gives at 5 weeks and 3.97 kg: 252 burned and about 167 for growing.
const near = (text, want, by) => Math.abs(Number(/(\d+) kcal/.exec(text)?.[1]) - want) <= by

await openFeeding()
const taken = await tile('kcal-per-day')
check('taken in: 396 kcal a day by bottle', near(taken, 396, 1), taken)
const needed = await tile('kcal-needed')
check('needed: about 420 kcal, the average for this age and weight', /^Needed \/ day \d+0 kcal average at this age and weight$/.test(needed) && near(needed, 420, 6), needed)
const perKg = await tile('kcal-per-kg')
check('per kg beside the average per kg, and no verdict on either', /^kcal \/ kg \/ day 100 average 10[56]$/.test(perKg) && (await page.getByTestId('kcal-verdict').count()) === 0 && !(await page.getByTestId('kcal-per-kg').evaluate((e) => /is-(missed|met)/.test(e.className))), perKg)
check('no caution beside a baby born at term on the chart', (await page.getByTestId('kcal-caution').count()) === 0)
check('the chart is the calories a day with the need across it', (await page.getByRole('tab', { name: 'Calories' }).getAttribute('aria-selected')) === 'true' && (await page.getByTestId('bars-need').count()) === 1 && /By bottle\s*Needed on average/.test(squash(await page.getByTestId('chart-key').innerText())))
await page.locator('.bars').first().scrollIntoViewIfNeeded()
await settle(200)
const line = await page.getByTestId('bars-need').boundingBox()
const plot = await page.locator('.bars').first().boundingBox()
check('… the line runs the width of the days, inside the plot', line.width > plot.width * 0.8 && line.y > plot.y && line.y < plot.y + plot.height, JSON.stringify({ line, plot }))
await page.mouse.click(plot.x + plot.width * 0.7, plot.y + plot.height * 0.6)
await settle(300)
const tip = await tile('chart-tip')
check('a tapped day says what was taken, needed and per kg', /^\d{3} kcal \w{3}, \w{3} \d+ needed \d{3} · \d+ kcal\/kg$/.test(tip), tip)
await shot('tapped')
await page.getByTestId('kcal-per-day').scrollIntoViewIfNeeded()
await shot('average')
check('nothing wider than the screen', !(await overflow()))
await page.setViewportSize({ width: 320, height: 640 })
await settle(400)
check('… nor at 320', !(await overflow()))
await shot('average-320')
await page.setViewportSize({ width: 390, height: 844 })
check('the fold says whose average it is and who it leaves out', /FAO\/WHO average/.test(await page.getByTestId('need-note').textContent()) && /born early or small/.test(await page.getByTestId('need-note').textContent()))
await page.getByRole('tab', { name: 'Feeds', exact: true }).last().click()
await settle(300)
check('another chart drops the line', (await page.getByTestId('bars-need').count()) === 0)

// ---- History › Day
await page.goto(BASE + '/reports')
await settle(1200)
await page.getByRole('tab', { name: 'Day', exact: true }).click()
await settle(400)
await page.getByRole('button', { name: 'Previous day' }).click()
await settle(1000)
const day = await tile('extra-calories')
check('History › Day sets the total beside the need', /^Calories \d{3} kcal about 4\d0 needed on average · \d+ kcal\/kg · \d bottles/.test(day), day)

// ---- the pediatrician report
await page.goto(BASE + '/report')
await settle(1500)
const report = squash(await page.locator('main').innerText())
check('the pediatrician report has it per kg', /kcal per kg a day \d+ typical 1\d\d for this age and weight/i.test(report), report.match(/.{0,20}kcal per kg.{0,60}/i)?.[0])

// ---- a small baby: the average is said not to cover her
await api('DELETE', `/api/weight/${weighing.id}/`)
weighing = (await weigh(20, 6)).body
await openFeeding()
const caution = await tile('kcal-caution')
check('a baby under the lowest line: the average does not cover her, ask the doctor for a goal', /healthy babies born at term\. .+ is under the lowest line on the growth chart, and catching up takes more: ask the doctor for a goal/.test(caution), caution)
await shot('small')

// ---- the doctor's goal takes its place
await page.goto(BASE + '/settings')
await settle(1000)
await page.getByRole('button', { name: /Calories & fortifying/ }).click()
await settle(800)
const goalNeed = await tile('goal-need')
check("the goal field shows the average at this weight", /^The average need for this age and weight is about \d{3} a day, \d+ per kg\.$/.test(goalNeed), goalNeed)
await sheet().getByLabel('kcal per kg a day').fill('150')
await settle(300)
const goalSays = await tile('goal-need')
check('a goal typed says what it comes to in a day', /^That is 408 kcal a day at 6 lb\. The average for this age and weight is about \d{3} a day/.test(goalSays), goalSays)
await shot('goal')
await sheet().getByRole('button', { name: 'Save', exact: true }).click()
await settle(1000)
await openFeeding()
const goal = await tile('kcal-needed')
check("needed is now the doctor's goal, with the average beside it", /^Needed \/ day 408 kcal doctor's goal · average \d{3}$/.test(goal), goal)
check('… judged, with no caution left', (await tile('kcal-verdict')) !== 'missing' && (await page.getByTestId('kcal-caution').count()) === 0 && /Doctor's goal/.test(await page.getByTestId('chart-key').innerText()))
await shot('doctor')

// ---- solid food is not counted, so the goal is not judged
await feed(2, 12, { type: 'solid food', method: 'self fed', amount: null })
await openFeeding()
const solid = await tile('kcal-verdict')
check('a day with solid food is not judged', /^Solid food is not counted, so bottles alone cannot show whether/.test(solid) && /bottles only/.test(await tile('kcal-per-day')), solid)

// ---- in the NICU: nothing by age
await set({ calorieGoal: null, bornAtDays: 210, nicu: { since: ymd(daysAgo(35)), home: null } })
await openFeeding()
check('in the NICU no need by age is shown', (await tile('kcal-per-day')) !== 'missing' && (await page.getByTestId('kcal-needed').count()) === 0 && (await page.getByTestId('bars-need').count()) === 0 && !/average/.test(await tile('kcal-per-kg')), await tile('kcal-needed'))

// ---- no weighing: nothing to work a need from
await set({ bornAtDays: null, nicu: null })
await api('DELETE', `/api/weight/${weighing.id}/`)
await openFeeding()
check('with no weight there is the intake alone', (await tile('kcal-per-day')) !== 'missing' && (await page.getByTestId('kcal-needed').count()) === 0)

check('no page errors', problems.length === 0, problems.slice(0, 5).join(' | '))
await browser.close()
console.log(fails ? `${fails} failed` : 'all passed')
process.exit(fails ? 1 : 0)
