/**
 * Calories and fortified breast milk. Settings › Calories & fortifying takes the doctor's goal (kcal per kg a day) and
 * the fortification (22 kcal/oz with Bobbie); the recipe chart is folded into the sheets where milk is mixed (not the
 * Stash tab); premade bottles can be made fortified (24 hours from mixing, the strength on the spot); a fortified bottle logged from the
 * bottle sheet says its calories and keeps its strength as a `kcal:24` tag; History › Trends › Feeding leads with the calories
 * a day and per kg against the goal.
 *   MOCK_BB=http://127.0.0.1:<bb-port> node e2e/fortify.mjs <out-dir> <base-url> [light|dark]
 * Start from a fresh mock stack.
 */
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const OUT = process.argv[2] ?? './e2e/out/fortify'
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

// ---- sign in; a child of 5 weeks, 6 lb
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
await companion('PUT', `/settings/${child.id}`, { caloriesOn: null, calorieGoal: null, fortify: null, formulaKcalPerOz: null })
// 6 lb (2.72 kg) weighed three days ago; yesterday five 90 mL bottles fortified to 24 kcal/oz (365 kcal, 134 kcal/kg)
await api('POST', '/api/weight/', { child: child.id, weight: 6, date: ymd(daysAgo(3)), notes: '9:00 AM' })
// The mock child's day starts at 7 AM: before then the report's "today" began yesterday morning, so the full day
// before it (what History averages, and "Previous day" shows) is the calendar day before that.
const yesterday = (h) => { const d = daysAgo(new Date().getHours() < 7 ? 2 : 1); d.setHours(h, 0, 0, 0); return d.toISOString() }
for (const h of [9, 11, 13, 15, 17]) await api('POST', '/api/feedings/', { child: child.id, start: yesterday(h), end: yesterday(h), type: 'fortified breast milk', method: 'bottle', amount: 90, notes: '', tags: ['kcal:24'] })

const openFeeding = async () => {
  await page.goto(BASE + '/reports')
  await settle(1000)
  await page.getByRole('tab', { name: 'Trends' }).click()
  await settle(500)
  await page.getByRole('button', { name: 'Feeding', exact: true }).click()
  await settle(1200)
}

// ---- off by default: no calories anywhere
await openFeeding()
check('calories are off by default: no calorie tiles in History › Trends › Feeding', (await page.getByTestId('by-weight-band').count()) === 1 && (await page.getByTestId('kcal-per-day').count()) === 0 && (await page.getByTestId('kcal-per-kg').count()) === 0)
await page.goto(BASE + '/')
await settle(1000)
await page.getByRole('button', { name: /^Bottle/ }).first().click()
await settle(800)
await sheet().getByRole('spinbutton', { name: 'Amount in mL' }).fill('60')
await settle(300)
check('… and no calorie line in the bottle sheet', (await sheet().getByTestId('bottle-kcal').count()) === 0 && !/kcal/.test(await sheet().innerText()))
await page.keyboard.press('Escape')
await settle(500)

// ---- Settings › Calories & fortifying
await page.goto(BASE + '/settings')
await settle(1000)
const row = page.getByRole('button', { name: /Calories & fortifying/ })
check('Settings has a Calories & fortifying row, off', (await row.count()) === 1 && /Off · for babies who need more calories/.test(squash(await row.innerText())), (await row.count()) ? squash(await row.innerText()) : 'missing')
await row.click()
await settle(700)
check('the sheet starts on Off with nothing else in it', (await sheet().getByRole('tab', { name: 'Off', exact: true }).getAttribute('aria-selected')) === 'true' && (await sheet().getByLabel('kcal per kg a day').count()) === 0)
await sheet().getByRole('tab', { name: 'On', exact: true }).click()
await settle(300)
check('formula starts at 20, the can\'s own recipe', (await sheet().getByRole('radio', { name: '20 · as the can says' }).getAttribute('aria-checked')) === 'true')
await sheet().getByRole('radio', { name: '22', exact: true }).first().click()
await sheet().getByLabel('kcal per kg a day').fill('150')
await sheet().getByRole('tab', { name: 'Fortifying', exact: true }).click()
await settle(300)
check('fortifying starts at 24 kcal/oz with formula powder', (await sheet().getByRole('radio', { name: '24', exact: true }).last().getAttribute('aria-checked')) === 'true' && (await sheet().getByRole('tab', { name: 'Formula powder' }).getAttribute('aria-selected')) === 'true')
const preview = sheet().getByTestId('fortify-preview')
check('… and previews the recipe for 120 mL', /^120 mL of breast milk takes 1⅝ teaspoons of powder, or 3\.6 g on a scale for 24 kcal\/oz/.test(squash(await preview.innerText())), squash(await preview.innerText()))
await sheet().getByRole('tab', { name: 'Liquid concentrate' }).click()
await settle(200)
check('liquid concentrate is one part to four: 30 mL for 120 mL', /takes 30 mL of liquid concentrate for 24 kcal\/oz/.test(squash(await preview.innerText())), squash(await preview.innerText()))
await sheet().getByRole('tab', { name: 'Formula powder' }).click()
check('Bobbie is one of the powders', (await sheet().getByRole('radio', { name: 'Bobbie' }).count()) === 1)
// the family's choice: Bobbie at 22 kcal/oz
await sheet().getByRole('radio', { name: 'Bobbie' }).click()
await sheet().getByRole('radio', { name: '22', exact: true }).last().click()
await settle(200)
check("… Bobbie's recipe for 120 mL is ¾ teaspoon (2.49 g a teaspoon), with the grams for a scale", /^120 mL of breast milk takes ¾ teaspoon of Bobbie, or 1\.8 g on a scale for 22 kcal\/oz/.test(squash(await preview.innerText())), squash(await preview.innerText()))
const settingsChart = sheet().locator('.fortify-table')
check('Settings shows the recipe chart for the chosen strength and formula: 60 mL is 0.9 g on a scale, ⅜ teaspoon rounded', (await settingsChart.count()) === 1 && squash(await settingsChart.locator('tbody tr').first().innerText()) === '60 mL 0.9 g ⅜ teaspoon' && (await settingsChart.locator('tbody tr').count()) === 6, (await settingsChart.count()) ? squash(await settingsChart.locator('tbody tr').first().innerText()) : 'missing')
await shot('settings-sheet')
check('the sheet folds its research and safety notes away', (await sheet().locator('details:not([open])').count()) >= 1 && /CDC advises liquid rather than powdered formula/.test(await sheet().locator('details').first().textContent()))
await sheet().getByRole('button', { name: 'Save', exact: true }).click()
await settle(1000)
check('the row now says on, the strength, the powder and the goal', /22 kcal\/oz · Bobbie · goal 150 kcal\/kg/.test(squash(await row.innerText())), squash(await row.innerText()))
const stored = (await companion('GET', `/settings/${child.id}`)).body
check('… shared on the server for every phone', stored.caloriesOn === true && stored.formulaKcalPerOz === 22 && stored.calorieGoal === 150 && stored.fortify?.kcalPerOz === 22 && stored.fortify?.powder === 'bobbie' && stored.fortify?.with === 'powder', JSON.stringify(stored.fortify))

// ---- Stash: no recipe card (the recipe lives, folded, where milk is mixed)
const bags = []
for (const [ml, key] of [[120, 'a'], [100, 'b']]) bags.push((await companion('POST', '/milk', { child: child.id, pumped_at: new Date(Date.now() - 30 * HOUR).toISOString(), volume_ml: ml, location: 'fridge', client_key: `fortify-${key}-${Date.now()}` })).body)
await page.goto(BASE + '/milk')
await settle(1200)
check('the Stash tab carries no recipe card or chart while fortifying', (await page.getByTestId('fortify-card').count()) === 0 && (await page.getByTestId('recipe-fold').count()) === 0 && (await page.getByRole('table', { name: 'Recipe for common amounts' }).count()) === 0)
check('nothing wider than the screen on the Stash tab', !(await overflow()))

// ---- premade bottles, fortified: the recipe per bottle, 24 hours from mixing
await page.getByTestId('night-bottles').getByRole('button', { name: 'Make premade bottles' }).click()
await settle(800)
await sheet().getByRole('spinbutton', { name: 'Each bottle in mL' }).fill('90')
await sheet().getByRole('radio', { name: '2 bottles' }).click()
await settle(300)
check('the make sheet fortifies by default, at the household strength', (await sheet().getByRole('tab', { name: 'Fortified · 22' }).getAttribute('aria-selected')) === 'true')
// Two or more fortified bottles are mixed as one batch unless told otherwise: the milk together, one measure, then poured.
const steps = sheet().getByTestId('batch-steps')
check('… two bottles are mixed as one batch: 180 mL of milk, 1⅛ teaspoons of Bobbie (or 2.7 g), 91 mL in each', (await sheet().getByRole('tab', { name: 'All together' }).getAttribute('aria-selected')) === 'true' && squash(await steps.getByTestId('batch-milk').innerText()) === '180 mL' && squash(await steps.getByTestId('batch-add').innerText()) === '1⅛ teaspoons' && /^Level and unpacked, or 2\.7 g on a scale\.$/.test(squash(await steps.getByTestId('batch-add-note').innerText())) && squash(await steps.getByTestId('batch-pour').innerText()) === '91 mL', (await steps.count()) ? squash(await steps.innerText()) : 'missing')
await shot('make-batch')
await sheet().getByRole('tab', { name: 'Bottle by bottle' }).click()
await settle(300)
check('… Bottle by bottle puts the measure on each bottle instead', (await sheet().getByTestId('batch-steps').count()) === 0)
const planText = squash(await sheet().getByTestId('night-plan').innerText())
check('… each bottle says what to stir in', (planText.match(/Add ½ teaspoon of Bobbie, or 1\.3 g on a scale/g) ?? []).length === 2, planText)
check('… and until when it keeps, with the 24 hours from mixing in the fold', (planText.match(/Good until /g) ?? []).length === 2 && /Fortified bottles keep 24 hours from now/.test(await sheet().locator('.about', { hasText: 'About premade bottles' }).textContent()))
const makeFold = sheet().getByTestId('recipe-fold')
check('… with the recipe chart folded at the bottom, closed', (await makeFold.count()) === 1 && (await makeFold.getAttribute('open')) === null && /Recipe chart · 22 kcal\/oz with Bobbie/.test(squash(await makeFold.innerText())), (await makeFold.count()) ? squash(await makeFold.innerText()) : 'missing')
await shot('make-fortified')
await makeFold.locator('summary').click()
await settle(300)
check('… one tap opens the chart of common amounts, scale first then spoons: 60 mL is 0.9 g, ⅜ teaspoon', (await makeFold.locator('tbody tr').count()) === 6 && squash(await makeFold.locator('tbody tr').first().innerText()) === '60 mL 0.9 g ⅜ teaspoon', squash(await makeFold.locator('tbody tr').first().innerText()))
check('… 150 mL is 2.2 g, ⅞ teaspoon', squash(await makeFold.locator('tbody tr').nth(3).innerText()) === '150 mL 2.2 g ⅞ teaspoon', squash(await makeFold.locator('tbody tr').nth(3).innerText()))
check('… and says the scale is exact and the spoons are rounded, with how far they drift', /The scale is exact\. Spoons are rounded to the nearest level ⅛ teaspoon.*within 0\.[1-3] kcal\/oz of 22/.test(squash(await makeFold.getByTestId('spoon-note').innerText())), squash(await makeFold.getByTestId('spoon-note').innerText()))
check('nothing wider than the screen in the make sheet', !(await overflow()))
await makeFold.scrollIntoViewIfNeeded()
await shot('make-fold-open')
await makeFold.locator('summary').click()
await sheet().getByRole('button', { name: 'Make 2 bottles' }).click()
await settle(1500)
const made = (await companion('GET', `/milk?child=${child.id}&status=stored`)).body.filter((b) => b.kind === 'bottle')
const keeps = made.map((b) => (new Date(b.expires_at) - new Date(b.mixed_at)) / HOUR)
check('the bottles are fortified to 22 and keep 24 hours from mixing', made.length === 2 && made.every((b) => b.kcal_per_oz === 22) && keeps.every((h) => Math.abs(h - 24) < 0.01), JSON.stringify(made.map((b) => [b.spot, b.kcal_per_oz, b.volume_ml])))
check('… holding the milk plus what the powder takes up', made.every((b) => b.volume_ml > 90 && b.volume_ml < 95), made.map((b) => b.volume_ml).join(', '))
const spot1 = page.getByRole('button', { name: /^Premade bottle 1, .* fortified to 22 kcal\/oz/ })
check('the spot tile names its strength', (await spot1.count()) === 1 && /22 kcal/.test(squash(await spot1.innerText())), (await spot1.count()) ? squash(await spot1.innerText()) : 'missing')
await page.getByTestId('night-bottles').scrollIntoViewIfNeeded()
await shot('spots')

// ---- a fortified bottle past its day: nothing "unexpires" it but the one fact that can be wrong, when it was mixed
const pad2 = (n) => String(n).padStart(2, '0')
const localInput = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
const b1 = made.find((b) => b.spot === 1)
await companion('PATCH', `/milk/${b1.id}`, { mixed_at: new Date(Date.now() - 25 * HOUR).toISOString() }) // as if made in the app 25 hours ago
await page.goto(BASE + '/milk')
await settle(1200)
await page.getByTestId('night-bottles').getByRole('button', { name: /^Premade bottle 1/ }).click()
await settle(700)
const mixedPanel = sheet().getByRole('region', { name: 'When it was mixed' })
const setMixed = mixedPanel.getByRole('button', { name: 'Set the mixing time' })
const fedPanel = sheet().getByRole('region', { name: 'Fed before it expired' })
check('an expired fortified bottle offers a feed that was never logged, Discard and its mixing time as a quiet line, and no Feed', /Expired 1h ago/.test(squash(await sheet().innerText())) && (await sheet().getByRole('button', { name: 'Feed this bottle' }).count()) === 0 && (await sheet().getByRole('button', { name: /Discard expired bottle/ }).count()) === 1 && (await fedPanel.getByRole('button', { name: 'Log that feed' }).count()) === 1 && /^Fed before \d{1,2}:\d\d [AP]M\?/.test(squash(await fedPanel.innerText())) && (await mixedPanel.count()) === 0 && (await sheet().getByTestId('mixed-time-link').count()) === 1, squash(await sheet().innerText()).slice(0, 400))
// An expired bottle is never "put back": undone, its milk would be on its bags as good milk again.
check('an expired bottle has no Undo', (await sheet().getByRole('button', { name: 'Undo this bottle' }).count()) === 0 && (await sheet().getByRole('button', { name: 'Put it back' }).count()) === 0)
{
  const log = await fedPanel.getByRole('button', { name: 'Log that feed' }).boundingBox()
  const bin = await sheet().getByRole('button', { name: /Discard expired bottle/ }).boundingBox()
  check('logging the feed leads, above Discard', Boolean(log && bin && log.y + log.height <= bin.y), JSON.stringify([log, bin]))
}
await shot('expired-bottle')
await sheet().getByTestId('mixed-time-link').click()
await settle(300)
check('… the line opens the mixing time', (await mixedPanel.count()) === 1)
await mixedPanel.getByLabel('Formula went in at').fill(localInput(new Date(Date.now() - 26 * HOUR)))
await settle(300)
check('a time more than 24 hours ago changes nothing: discard it', /more than 24 hours ago as well/.test(await mixedPanel.innerText()) && (await setMixed.isDisabled()))
const really = new Date(Date.now() - 3 * HOUR)
really.setSeconds(0, 0)
await mixedPanel.getByLabel('Formula went in at').fill(localInput(really))
await settle(300)
check('a later mixing time says until when it then keeps', /Then it keeps until .* at the latest\./.test(await mixedPanel.innerText()) && (await setMixed.isEnabled()), squash(await mixedPanel.innerText()).slice(-80))
await shot('mixed-time')
await setMixed.click()
await settle(1000)
const fixed = (await companion('GET', `/milk/${b1.id}`)).body
check('the bottle keeps 24 hours from the corrected time, with the correction on record', Math.abs(new Date(fixed.expires_at) - (really.getTime() + 24 * HOUR)) < 61_000 && /\(time set by hand\)/.test(fixed.notes) && /Fortified to 22 kcal\/oz/.test(fixed.notes), `${fixed.expires_at} · ${fixed.notes}`)
await page.getByTestId('night-bottles').getByRole('button', { name: /^Premade bottle 1/ }).click()
await settle(700)
check('it can be fed again, and its mixing time is a quiet line', (await sheet().getByRole('button', { name: 'Feed this bottle' }).count()) === 1 && (await sheet().getByTestId('mixed-time-link').count()) === 1 && (await sheet().getByRole('region', { name: 'When it was mixed' }).count()) === 0)
await sheet().getByLabel('Close').click()
await settle(400)

// ---- the bottle sheet: a fortified premade bottle is fortified milk with its calories
await page.goto(BASE + '/')
await settle(1200)
await page.getByRole('button', { name: /^Bottle/ }).first().click()
await settle(900)
await sheet().getByRole('button', { name: /^Premade bottle 1/ }).click()
await settle(500)
check('picking the fortified bottle makes the feed Fortified', (await sheet().getByRole('radio', { name: 'Fortified' }).getAttribute('aria-checked')) === 'true')
await sheet().getByRole('spinbutton', { name: 'Amount in mL' }).fill('60')
await settle(300)
check('… and says its calories at the bottle strength (60 mL at 22: 45 kcal), no mixing line or recipe chart (it is mixed)', (await sheet().getByTestId('bottle-mix').count()) === 0 && (await sheet().getByTestId('recipe-fold').count()) === 0 && /^About 45 kcal · 22 kcal\/oz$/.test(squash(await sheet().getByTestId('bottle-kcal').innerText())), squash(await sheet().getByTestId('bottle-kcal').innerText()))
await shot('bottle-sheet')
await sheet().getByRole('button', { name: 'Save', exact: true }).click()
await settle(1500)
const latest = (await api('GET', `/api/feedings/?child=${child.id}`)).body.results.sort((a, b) => b.start.localeCompare(a.start))[0]
check('the feeding is saved as fortified with its strength tag beside the caregiver', latest.type === 'fortified breast milk' && latest.tags.includes('kcal:22') && latest.tags.some((t) => t.startsWith('caregiver:')), JSON.stringify(latest.tags))
// a fortified bottle mixed by hand: the sheet says how much Bobbie goes into it
await page.getByRole('button', { name: /^Bottle/ }).first().click()
await settle(800)
await sheet().getByRole('radio', { name: 'Fortified', exact: true }).click()
await sheet().getByRole('spinbutton', { name: 'Amount in mL' }).fill('90')
await settle(300)
check('with mixed bottles ready and no milk picked, no measure is given', (await sheet().getByTestId('bottle-mix').count()) === 0 && /formula in them already\. Add none/.test(squash(await sheet().getByTestId('bottle-mixed').innerText())))
await sheet().getByRole('button', { name: /pick a bag from the stash/ }).click()
await settle(500)
await page.locator('dialog[open]').last().locator('.bag-row').filter({ hasNotText: /bottle|batch/i }).first().click()
await settle(600)
check('a new fortified bottle says how to mix it: 90 mL takes 1.3 g of Bobbie on a scale, ½ teaspoon rounded', /^To mix 90 mL of plain milk: add ½ teaspoon of Bobbie, or 1\.3 g on a scale$/.test(squash(await sheet().getByTestId('bottle-mix').innerText())), (await sheet().getByTestId('bottle-mix').count()) ? squash(await sheet().getByTestId('bottle-mix').innerText()) : 'missing')
const feedFold = sheet().getByTestId('recipe-fold')
check('… with the recipe chart folded under the note, closed', (await feedFold.count()) === 1 && (await feedFold.getAttribute('open')) === null)
await shot('bottle-mix')
await feedFold.locator('summary').click()
await settle(300)
check('… which opens to the six common amounts', (await feedFold.locator('tbody tr').count()) === 6)
await sheet().getByRole('radio', { name: 'Breast milk', exact: true }).click()
await settle(200)
check('… and goes away for plain breast milk', (await sheet().getByTestId('recipe-fold').count()) === 0)
await page.keyboard.press('Escape')
await settle(500)
// a formula bottle takes the household's formula strength (22) as its tag
await page.getByRole('button', { name: /^Bottle/ }).first().click()
await settle(800)
await sheet().getByRole('radio', { name: 'Formula', exact: true }).click()
await sheet().getByRole('spinbutton', { name: 'Amount in mL' }).fill('90')
await settle(300)
check('a formula bottle counts at the formula strength (90 mL at 22: 67 kcal)', /^About 67 kcal · 22 kcal\/oz$/.test(squash(await sheet().getByTestId('bottle-kcal').innerText())), squash(await sheet().getByTestId('bottle-kcal').innerText()))
await sheet().getByRole('button', { name: 'Save', exact: true }).click()
await settle(1500)
const formulaFeed = (await api('GET', `/api/feedings/?child=${child.id}`)).body.results.find((f) => f.type === 'formula')
check('… and keeps it as its tag', formulaFeed?.tags.includes('kcal:22'), JSON.stringify(formulaFeed?.tags))
check('the timeline names the strength', /fortified 22/.test(squash(await page.locator('.tl-row', { hasText: 'fortified' }).first().innerText())), squash(await page.locator('.tl-row', { hasText: 'Bottle' }).first().innerText()))

// ---- History › Day: the day's total
await page.goto(BASE + '/reports')
await settle(1200)
await page.getByRole('tab', { name: 'Day', exact: true }).click()
await settle(600)
await page.getByRole('button', { name: 'Previous day' }).click()
await settle(1200)
const dayRow = page.getByTestId('extra-calories')
check("History › Day has yesterday's total calories", (await dayRow.count()) === 1 && /^Calories 365 kcal doctor's goal 408 · 134 kcal\/kg · 5 bottles$/.test(squash(await dayRow.innerText())), (await dayRow.count()) ? squash(await dayRow.innerText()) : 'missing')
await shot('reports-day')

// ---- History › Trends › Feeding leads with the calories against the goal
await openFeeding()
const names = (await page.locator('section.card', { has: page.getByTestId('kcal-per-day') }).locator(':scope > .stat-grid .stat-name').allInnerTexts()).map(squash)
check('the Feeding tiles lead with the calories while fortifying', JSON.stringify(names.slice(0, 3)) === JSON.stringify(['Calories / day', 'Needed / day', 'kcal / kg / day']), names.join(', '))
check('… 365 kcal a day, 73 a bottle', /^Calories \/ day 365 kcal about 73 a bottle$/.test(squash(await page.getByTestId('kcal-per-day').innerText())), squash(await page.getByTestId('kcal-per-day').innerText()))
check("… 408 kcal needed: the doctor's 150 per kg at 6 lb, with the average beside it", /^Needed \/ day 408 kcal doctor's goal · average \d{3}$/.test(squash(await page.getByTestId('kcal-needed').innerText())), squash(await page.getByTestId('kcal-needed').innerText()))
check('… 134 kcal/kg against the doctor goal of 150, marked under', /^kcal \/ kg \/ day 134 goal 150$/.test(squash(await page.getByTestId('kcal-per-kg').innerText())) && (await page.getByTestId('kcal-per-kg').evaluate((e) => e.classList.contains('is-missed'))), squash(await page.getByTestId('kcal-per-kg').innerText()))
check('… the verdict says how much a day reaches it', /^Under the doctor's goal\. At 24 kcal\/oz, 150 kcal\/kg is about 50\d mL a day at 6 lb\.$/.test(squash(await page.getByTestId('kcal-verdict').innerText())), squash(await page.getByTestId('kcal-verdict').innerText()))
check('nothing wider than the screen on History', !(await overflow()))
await shot('reports-feeding')

// ---- the pediatrician report carries it
await page.goto(BASE + '/report')
await settle(1500)
const report = squash(await page.locator('main').innerText())
check('the pediatrician report carries kcal per kg a day against the goal, and by week', /kcal per kg a day 134 goal 150/i.test(report) && /kcal\/kg/i.test(report), report.match(/.{0,40}kcal.{0,60}/i)?.[0] ?? report.slice(0, 200))

// ---- fed in time, logged late (the phone was offline): the milk is judged at the time of the feed, not now
const b2 = made.find((b) => b.spot === 2)
await companion('PATCH', `/milk/${b2.id}`, { mixed_at: new Date(Date.now() - 25 * HOUR).toISOString() }) // ran out an hour ago
const feedsBefore = (await api('GET', `/api/feedings/?child=${child.id}`)).body.results.length
await page.goto(BASE + '/')
await settle(1200)
await page.getByRole('button', { name: /^Bottle/ }).first().click()
await settle(900)
const spot2 = () => sheet().getByRole('button', { name: /^Premade bottle 2,/ })
check('a bottle logged for now is not offered the bottle that ran out an hour ago', (await spot2().count()) === 0)
const fedWhen = new Date(Date.now() - 3 * HOUR)
fedWhen.setSeconds(0, 0)
await sheet().getByLabel('Time:').fill(localInput(fedWhen))
await settle(500)
check('… one logged for three hours ago is: it was good then', (await spot2().count()) === 1)
await page.keyboard.press('Escape')
await settle(500)
await page.goto(BASE + '/milk')
await settle(1200)
await page.getByTestId('night-bottles').getByRole('button', { name: /^Premade bottle 2/ }).click()
await settle(700)
await sheet().getByRole('region', { name: 'Fed before it expired' }).getByRole('button', { name: 'Log that feed' }).click()
await settle(900)
const saveFeed = () => sheet().getByRole('button', { name: 'Save', exact: true })
const lateLine = () => sheet().getByTestId('late-feed')
check('Log that feed opens the bottle sheet on that bottle, and waits for the time of the feed', /Premade bottle 2 · 9\d mL/.test(squash(await sheet().getByTestId('stash-pick').innerText())) && (await lateLine().count()) === 1 && /^Premade bottle 2 kept until \d{1,2}:\d\d [AP]M\. If .+ was fed before then, set the time of the feed; if not, take it out of this feed\.$/.test(squash(await lateLine().innerText())) && (await saveFeed().isDisabled()), (await lateLine().count()) ? squash(await lateLine().innerText()) : squash(await sheet().innerText()).slice(0, 300))
const inView = async (loc) => { const box = await loc.boundingBox(); return Boolean(box) && box.y >= 0 && box.y + box.height <= 844 }
check('… with the time to set and the reason both on screen without scrolling', (await inView(sheet().getByLabel('Fed at:'))) && (await inView(lateLine())) && (await inView(saveFeed())))
await shot('late-feed')
await sheet().getByLabel('Fed at:').fill(localInput(new Date(Date.now() - 20 * 60_000)))
await settle(400)
check('a time after it ran out is still refused', (await lateLine().count()) === 1 && (await saveFeed().isDisabled()))
await sheet().getByLabel('Fed at:').fill(localInput(fedWhen))
await settle(400)
check('the time it was really fed, before the deadline, is accepted', (await lateLine().count()) === 0 && (await saveFeed().isEnabled()))
check('nothing wider than the screen in the bottle sheet', !(await overflow()))
await sheet().getByRole('spinbutton', { name: 'Amount in mL' }).fill('80')
await saveFeed().click()
await settle(1500)
const feedsAfter = (await api('GET', `/api/feedings/?child=${child.id}`)).body.results
const lateFeed = feedsAfter.find((f) => Math.abs(new Date(f.start) - fedWhen) < 61_000)
const fedBottle = (await companion('GET', `/milk/${b2.id}`)).body
check('the feed is saved at the time it happened, fortified with its strength', feedsAfter.length === feedsBefore + 1 && lateFeed?.type === 'fortified breast milk' && lateFeed.tags.includes('kcal:22') && Number(lateFeed.amount) === 80, JSON.stringify(lateFeed ?? feedsAfter.map((f) => f.start)))
check('… and the bottle counts as fed, not thrown away: used whole by that feeding', fedBottle.status === 'used' && fedBottle.remaining_ml === 0 && fedBottle.uses.length === 1 && fedBottle.uses[0].kind === 'bottle' && fedBottle.uses[0].feeding_id === lateFeed?.id, JSON.stringify({ status: fedBottle.status, uses: fedBottle.uses }))
check('… its spot is free on the Stash tab', (await page.getByTestId('night-bottles').getByRole('button', { name: /^Premade bottle 2/ }).count()) === 0)

await browser.close()
for (const p of problems) console.log('problem:', p)
console.log(`\n${fails} failures, ${problems.length} problems (${SCHEME}); screenshots in ${OUT}`)
process.exit(fails || problems.length ? 1 : 0)
