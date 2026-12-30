/**
 * Formula made ahead with water, for a family that feeds formula (Stash › Make bottles / Make a batch): offered once a
 * formula bottle is logged, the formula chosen in place, water and whole level scoops for all the bottles or for each,
 * grams when it is not whole scoops, fed as formula from its spot, undone with nothing put back, never with breast milk.
 *   MOCK_BB=http://127.0.0.1:<bb-port> node e2e/formula-ahead.mjs <out-dir> <base-url> [light|dark]
 * Start from a fresh mock stack.
 */
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const OUT = process.argv[2] ?? './e2e/out/formula-ahead'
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
for (const b of (await companion('GET', `/milk?child=${child.id}`)).body ?? []) await companion('DELETE', `/milk/${b.id}`)
await companion('PUT', `/settings/${child.id}`, { caloriesOn: null, calorieGoal: null, fortify: null, formulaKcalPerOz: null, formula: null })


const width = async (name) => check(`${name}: nothing wider than the phone`, !(await overflow()))
const list = async () => (await companion('GET', `/milk?child=${child.id}`)).body
const feeds = async () => (await api('GET', `/api/feedings/?child=${child.id}`)).body.results
const feed = (ago, amount, type = 'formula') => {
  const at = new Date(Date.now() - ago * HOUR).toISOString()
  return api('POST', '/api/feedings/', { child: child.id, start: at, end: at, type, method: 'bottle', amount, tags: [] })
}
const stashTab = async () => { await page.goto(BASE + '/milk'); await settle(1300) }
const make = async (name) => { await page.getByTestId('night-bottles').getByRole('button', { name }).click(); await settle(700) }
const val = async (id) => squash(await sheet().getByTestId(id).innerText())

// ---- a household with no formula and no stash is offered nothing new
await stashTab()
check('no formula logged, none set up: nothing is offered', (await page.getByTestId('night-bottles').count()) === 0)

// ---- a family that feeds formula: its first formula bottle is enough to offer it
await feed(3, 125)
await feed(27, 115)
await stashTab()
await shot('stash-empty', true)
check('the Stash tab says what a formula family can do, not that it has no milk', /Nothing made ahead yet/.test(await page.locator('main').innerText()) && (await page.getByTestId('stash-runway').count()) === 0)
await make('Make premade bottles')
check('with no formula chosen it asks which, and gives no measure', (await sheet().getByTestId('formula-unset').count()) === 1 && (await sheet().getByTestId('formula-steps').count()) === 0)
await sheet().getByRole('button', { name: 'Choose your formula' }).click()
await settle(700)
await sheet().getByRole('radio', { name: 'Another can' }).click()
check('another can is typed in: no number is assumed', /how much water one level scoop/.test(await sheet().innerText()) && (await sheet().getByRole('button', { name: 'Save', exact: true }).isDisabled()))
await sheet().getByRole('spinbutton', { name: /Water for 1 scoop/ }).fill('30')
check('its own scoop is what it says', /1 level scoop to 30 mL of water/.test(await val('formula-measure')))
await sheet().getByRole('radio', { name: 'Bobbie' }).click()
await settle(300)
check('a named one says its scoop, to check against the can', /1 level scoop to 60 mL of water/.test(await val('formula-measure')) && /Check it against your can/.test(await val('formula-measure')))
await shot('choose-formula')
await sheet().getByRole('button', { name: 'Save', exact: true }).click()
await settle(900)

// ---- five bottles at once
check('back in the same sheet, on a usual bottle in whole scoops', (await sheet().getByRole('spinbutton', { name: 'Water in each bottle in mL' }).inputValue()) === '120')
await sheet().getByRole('radio', { name: '5 bottles' }).click()
await settle(400)
check('all the water, all the scoops, and what each bottle gets', (await val('formula-water')) === '600 mL' && (await val('formula-add')) === '10 level scoops' && (await val('formula-pour')) === '133 mL', [await val('formula-water'), await val('formula-add'), await val('formula-pour')].join(' / '))
check('5 weeks old: the boiled-water line is in sight', /boil the water/.test(await val('formula-careful')))
await shot('five-bottles')
await sheet().getByRole('spinbutton', { name: 'Water in each bottle in mL' }).fill('90')
await settle(300)
check('not whole scoops: grams for a scale, never part of a scoop', (await val('formula-add')) === '64.5\u00a0g'.replace('\u00a0', ' ') && !/[½¼¾]|\d\.\d (level )?scoop/.test(await sheet().innerText()))
await shot('not-whole-scoops')
await sheet().getByRole('button', { name: 'Make it 96 mL' }).click()
await settle(300)
check('one tap makes it whole scoops', (await val('formula-add')) === '8 level scoops' && (await val('formula-water')) === '480 mL')
await sheet().getByRole('tab', { name: 'Bottle by bottle' }).click()
await sheet().getByRole('button', { name: 'Water in each bottle: 60 mL more' }).click()
await settle(300)
check('bottle by bottle: each its own water and scoops', (await val('formula-water')) === '120 mL' && (await val('formula-add')) === '2 level scoops')
await sheet().getByRole('radio', { name: '2 bottles' }).click()
await settle(300)
await width('Make premade bottles')
await sheet().getByRole('button', { name: 'Make 2 bottles' }).click()
await settle(1200)
let rows = await list()
check('two bottles of formula in spots 1 and 2, good for a day', rows.length === 2 && rows.every((b) => b.formula && b.kind === 'bottle' && b.volume_ml === 133 && b.kcal_per_oz === null && Math.abs(new Date(b.expires_at) - Date.now() - 24 * HOUR) < 120_000) && rows.map((b) => b.spot).sort().join() === '1,2', JSON.stringify(rows))
await shot('on-the-shelf', true)

// ---- the bottle's own sheet, and undo
await page.getByRole('button', { name: /Premade bottle 2, 133 mL, formula/ }).click()
await settle(600)
const own = squash(await sheet().innerText())
check('its sheet says what went in, and nothing about old milk or bags', /2 scoops of Bobbie in 120 mL of water/.test(own) && !/Oldest milk|bags/.test(own), own)
await shot('bottle-sheet')
await sheet().getByRole('button', { name: 'Undo this bottle' }).click()
check('undo takes it off the list; there is no milk to put back', /Take this bottle off the list and free spot 2/.test(await sheet().innerText()))
await sheet().getByRole('button', { name: 'Take it off' }).click()
await settle(900)
check('gone, and spot 1 is untouched', (await list()).filter((b) => b.status === 'stored').map((b) => b.spot).join() === '1')

// ---- a batch
await make('Make a batch')
check('the batch opens on about a day, in whole scoops', /level scoops?$/.test(await val('formula-add')))
await sheet().getByRole('spinbutton', { name: 'Water in the batch in mL' }).fill('480')
await settle(300)
check('its water and scoops', (await val('formula-add')) === '8 level scoops' && (await val('formula-pour')) === '534 mL', await val('formula-pour'))
await shot('batch')
await sheet().getByRole('button', { name: /Make the batch · 534 mL/ }).click()
await settle(1200)
const batch = (await list()).find((b) => b.kind === 'batch')
check('made as formula', batch?.formula === true && batch.volume_ml === 534)

// ---- feeding it
await page.goto(BASE + '/')
await settle(900)
await page.getByRole('button', { name: /^Feeding|^Bottle|Feed/ }).first().click()
await settle(700)
if (await sheet().getByRole('tab', { name: 'Bottle' }).count()) await sheet().getByRole('tab', { name: 'Bottle' }).click()
await settle(500)
await shot('bottle-sheet-offers')
await sheet().getByRole('button', { name: /Premade bottle 1/ }).click()
await settle(400)
check('one tap on its spot: the feed is formula, the amount filled', (await sheet().getByRole('radio', { name: 'Formula' }).getAttribute('aria-checked')) === 'true' && /133/.test(await sheet().getByRole('spinbutton', { name: 'Amount in mL' }).inputValue()))
await shot('picked')
await sheet().getByRole('button', { name: 'Save', exact: true }).click()
await settle(1300)
const last = (await feeds()).sort((a, b) => b.id - a.id)[0]
check('saved as formula with no strength of its own, and the bottle has left its spot', last.type === 'formula' && !last.tags.some((t) => t.startsWith('kcal:')) && !(await list()).some((b) => b.kind === 'bottle' && b.status === 'stored'), JSON.stringify(last))

// ---- the entry opened again keeps its milk; turned into breast milk it gives the formula back
await page.goto(BASE + '/')
await settle(1000)
await page.locator('.tl-row, [data-testid="timeline"] button').filter({ hasText: /Bottle/ }).first().click()
await settle(1200)
check('opened again: still formula, from bottle 1', /Premade bottle 1/.test(await sheet().innerText()), squash(await sheet().innerText()).slice(0, 300))
await sheet().getByRole('radio', { name: 'Breast milk' }).click()
await settle(300)
await sheet().getByRole('button', { name: 'Save', exact: true }).click()
await settle(1300)
check('turned into breast milk: the formula is back in its spot', (await list()).some((b) => b.kind === 'bottle' && b.status === 'stored' && b.spot === 1))

// ---- beside breast milk
await companion('POST', '/milk', { child: child.id, pumped_at: new Date(Date.now() - 6 * HOUR).toISOString(), volume_ml: 200, location: 'fridge', client_key: `formula-bag-${Date.now()}` })
await stashTab()
await shot('with-breast-milk', true)
check('with breast milk about, the spot says it is formula', /formula/.test(await page.getByTestId('night-bottles').locator('.spot.is-filled').first().innerText()))
await make('Make premade bottles')
check('both possible: one choice, on the stash', (await sheet().getByRole('tab', { name: 'From the stash' }).getAttribute('aria-selected')) === 'true')
await sheet().getByRole('button', { name: 'Bags' }).click()
await settle(300)
check('the batch of formula and the bags are never picked together', (await sheet().getByRole('button', { name: /The batch/ }).getAttribute('aria-pressed')) === 'false')
await sheet().getByRole('tab', { name: 'New formula' }).click()
await settle(400)
check('a tap to new formula', (await sheet().getByTestId('formula-steps').count()) === 1)
await sheet().getByRole('button', { name: 'Close' }).first().click()
await settle(500)

// ---- stronger, on the doctor's word; and one the maker rules out
await companion('PUT', `/settings/${child.id}`, { caloriesOn: true, formulaKcalPerOz: 24, formula: { kind: 'enfamil-gentlease' } })
await stashTab()
await make('Make a batch')
await sheet().getByRole('tab', { name: 'Formula', exact: true }).click()
await sheet().getByRole('spinbutton', { name: 'Water in the batch in mL' }).fill('482')
await settle(300)
check('24 kcal/oz: less water to a scoop, as the maker tables it', (await val('formula-add')) === '10 level scoops')
await sheet().getByRole('button', { name: 'Close' }).first().click()
await companion('PUT', `/settings/${child.id}`, { formulaKcalPerOz: 26, formula: { kind: 'enfamil-ar' } })
await stashTab()
await make('Make a batch')
await sheet().getByRole('tab', { name: 'Formula', exact: true }).click()
await settle(300)
check('A.R. past 24 is refused in words, with no measure', /should not be mixed stronger than 24/.test(await val('formula-unset')) && (await sheet().getByTestId('formula-steps').count()) === 0)

// ---- the setting, and the smallest phone in ounces
await companion('PUT', `/settings/${child.id}`, { caloriesOn: false, formula: { kind: 'bobbie' } })
await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('bramble.prefs')); p.units.volume = 'oz'; localStorage.setItem('bramble.prefs', JSON.stringify(p)) })
await page.setViewportSize({ width: 320, height: 640 })
await page.goto(BASE + '/settings')
await settle(1000)
check('Settings says it', /Bobbie · 1 scoop to 2 oz of water/.test(await page.locator('main').innerText()))
await width('Settings at 320')
await stashTab()
await make('Make premade bottles')
await sheet().getByRole('tab', { name: 'New formula' }).click()
await settle(400)
const water = Number(await sheet().getByRole('spinbutton', { name: 'Water in each bottle in oz' }).inputValue())
check('in ounces, whole scoops as well', water % 2 === 0 && (await val('formula-add')) === `${(water / 2) * 4} level scoops`, `${water} / ${await val('formula-add')}`)
await shot('oz-320')
await width('Make premade bottles at 320')

check('no page errors', problems.length === 0, problems.slice(0, 5).join(' | '))
console.log(fails ? `${fails} failures` : 'all good')
await browser.close()
process.exit(fails ? 1 : 0)
