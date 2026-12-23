/**
 * Premade bottles poured from a batch: the family mixes one batch and splits it into the numbered fridge bottles.
 * Stash › Make premade bottles opens on the batch when there is one ("Pour from"): nothing is added, each bottle has
 * the batch's strength and keeps exactly as long as the batch does, and what is poured comes out of the batch. The
 * batch's own sheet opens the same sheet ("Fill premade bottles from it"). A bottle undone goes back in the batch.
 * With two batches of one strength their pills are picked together by a tap (no separate "both" choice).
 *   MOCK_BB=http://127.0.0.1:<bb-port> node e2e/batch-bottles.mjs <out-dir> <base-url> [light|dark]
 * Start from a fresh mock stack.
 */
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const OUT = process.argv[2] ?? './e2e/out/batch-bottles'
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
// The one refusal this probe asks for on purpose (undo into a discarded batch) is not a problem.
let refusal = false
page.on('response', (r) => { if (r.status() >= 400 && !/\/api\/profile|\/login\//.test(r.url()) && !(refusal && r.status() === 400 && /\/unmake$/.test(r.url()))) problems.push(`http ${r.status()} ${r.request().method()} ${r.url()}`) })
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
await companion('PUT', `/settings/${child.id}`, { caloriesOn: null, calorieGoal: null, fortify: null, formulaKcalPerOz: null })

await companion('PUT', `/settings/${child.id}`, { caloriesOn: true, fortify: { kcalPerOz: 24, with: 'powder', powder: 'enfamil-ar', since: ymd(new Date()) } })
const made = []
for (const [ml, key, hours] of [[200, 'a', 8], [200, 'b', 6]]) made.push((await companion('POST', '/milk', { child: child.id, pumped_at: new Date(Date.now() - hours * HOUR).toISOString(), volume_ml: ml, location: 'fridge', client_key: `bb-${key}-${Date.now()}` })).body)
const stash = async () => (await companion('GET', `/milk?child=${child.id}`)).body
const openStash = async () => { await page.goto(BASE + '/milk'); await settle(1300) }
const block = () => page.getByTestId('night-bottles')

// the batch, mixed ahead: 360 mL of milk and its formula (368.4 mL), 40 mL left in the second bag
const mixedBatch = (await companion('POST', '/milk/batch', { child: child.id, takes: [{ bag: made[0].id, amount_ml: 200 }, { bag: made[1].id, amount_ml: 160 }], kcal_per_oz: 24, added_ml: 8.4, client_key: `bb-batch-${Date.now()}` })).body
check('the batch is there to pour from', mixedBatch?.kind === 'batch' && Math.abs(mixedBatch.volume_ml - 368.4) < 0.05, JSON.stringify(mixedBatch && { k: mixedBatch.kind, v: mixedBatch.volume_ml }))

// ---- Make premade bottles opens on the batch
await openStash()
await block().getByRole('button', { name: 'Make premade bottles' }).click()
await settle(800)
const from = () => sheet().getByRole('group', { name: 'Pour from' })
const pill = (name) => from().getByRole('button', { name })
const on = async (name) => (await pill(name).getAttribute('aria-pressed')) === 'true'
check('"Pour from" offers the batch and the bags, the batch chosen', (await on('The batch · 368 mL')) && (await pill('Bags').count()) === 1 && !(await on('Bags')), squash(await from().innerText().catch(() => 'no group')))
const note = async () => squash(await sheet().getByTestId('from-batch-note').innerText())
check('it says nothing is added and the bottles keep as long as the batch', (await note()) === 'Already mixed, so nothing is added.' && /^Good until /.test(squash(await sheet().getByTestId('night-until').innerText())) && /pouring does not start a new day/.test(await sheet().locator('.about', { hasText: 'About premade bottles' }).textContent()), await note())
check('no fortify choice, no mixing steps, no bag list', (await sheet().getByRole('tab', { name: /Fortified/ }).count()) === 0 && (await sheet().getByTestId('batch-steps').count()) === 0 && (await sheet().locator('.night-source').count()) === 0)
// the bags are still one tap away, with their own choices
await pill('Bags').click()
await settle(300)
check('Bags brings back the fortify choice and the bags to pour from', (await sheet().getByRole('tab', { name: 'Fortified · 24' }).count()) === 1 && (await sheet().locator('.night-source').count()) === 1 && (await sheet().getByTestId('from-batch-note').count()) === 0)
await pill('The batch · 368 mL').click()
await settle(300)
const size = sheet().getByRole('spinbutton', { name: 'Each bottle in mL' })
await size.fill('74')
await sheet().getByRole('radiogroup', { name: 'How many' }).getByRole('radio', { name: '4 bottles' }).click()
await settle(300)
// the bottles as drawn on the shelf (spot, amount), and the rows under them when the bottles differ
const drawn = async () => (await sheet().locator('.shelf.is-making .spot.is-filled').allInnerTexts()).map(squash)
const rows = async () => (await sheet().getByTestId('night-plan').locator('.night-plan-row').allInnerTexts()).map(squash)
check('four bottles of 74 mL, each from the batch, good until the batch is', JSON.stringify(await drawn()) === JSON.stringify(['1 74 mL', '2 74 mL', '3 74 mL', '4 74 mL']) && (await sheet().getByTestId('night-plan').count()) === 0, JSON.stringify(await drawn()))
// live, above the button: what these bottles take and what stays in the batch
const live = async () => [squash(await sheet().getByTestId('batch-live-poured').innerText()), squash(await sheet().getByTestId('batch-live-left').innerText())]
check('above the button: what the four bottles take and what stays', JSON.stringify(await live()) === JSON.stringify(['296 mL', '72 mL']), JSON.stringify(await live()))
check('it stays in view: the strip sits right over the Make button', await sheet().getByTestId('batch-live').evaluate((el) => { const r = el.getBoundingClientRect(); const b = el.closest('dialog').querySelector('.sheet-foot button.btn, .sheet-foot .night-foot > button:last-child').getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight && r.bottom <= b.top + 60 }))
await size.fill('60')
await settle(250)
check('it follows the size as it is typed', JSON.stringify(await live()) === JSON.stringify(['240 mL', '128 mL']), JSON.stringify(await live()))
const even = sheet().getByTestId('batch-even')
check('one tap offers the size that finishes the batch with this many bottles', squash(await even.innerText()) === 'Finish the batch: 4 bottles of 92.1 mL', (await even.count()) ? squash(await even.innerText()) : 'no link')
await even.click()
await settle(250)
check('tapped: the size is set, nothing is left, and the offer is gone', (await size.inputValue()) === '92.1' && JSON.stringify(await live()) === JSON.stringify(['368 mL', 'None']) && (await sheet().getByTestId('batch-even').count()) === 0, `${await size.inputValue()} ${JSON.stringify(await live())}`)
await sheet().getByRole('radio', { name: '5 bottles' }).click()
await settle(250)
check('five asked for at that size: the batch runs out after four, and the even split for five is offered', JSON.stringify(await live()) === JSON.stringify(['368 mL', 'None']) && (await drawn()).length === 4 && squash(await sheet().getByTestId('batch-even').innerText()) === 'Finish the batch: 5 bottles of 73.7 mL', `${JSON.stringify(await live())} ${(await drawn()).length}`)
await sheet().getByTestId('batch-even').click()
await settle(250)
check('tapped: five bottles, none short, nothing left', (await drawn()).length === 5 && (await drawn()).every((r) => /74 mL$/.test(r)) && JSON.stringify(await live()) === JSON.stringify(['368 mL', 'None']), JSON.stringify(await drawn()))
await shot('finish-the-batch', true)
await sheet().getByRole('radio', { name: '4 bottles' }).click()
await size.fill('74')
await settle(300)
check('back to four of 74 mL: 72 mL stays', JSON.stringify(await live()) === JSON.stringify(['296 mL', '72 mL']), JSON.stringify(await live()))
check('no overflow in the sheet', !(await overflow()))
await shot('pour-from-batch', true)
await sheet().getByRole('button', { name: 'Make 4 bottles' }).click()
await settle(1500)
let bags = await stash()
let batch = bags.find((b) => b.kind === 'batch')
let bottles = bags.filter((b) => b.kind === 'bottle' && b.status === 'stored').sort((a, b) => a.spot - b.spot)
check('four bottles in spots 1 to 4, 74 mL each', bottles.length === 4 && bottles.every((b, i) => b.spot === i + 1 && b.volume_ml === 74), JSON.stringify(bottles.map((b) => [b.spot, b.volume_ml])))
check("each has the batch's strength, mixing time and deadline", bottles.every((b) => b.kcal_per_oz === 24 && b.mixed_at === batch.mixed_at && b.expires_at === batch.expires_at), JSON.stringify(bottles.map((b) => [b.kcal_per_oz, b.mixed_at === batch.mixed_at, b.expires_at === batch.expires_at])))
check('the milk came out of the batch, and out of nothing else', Math.abs(batch.remaining_ml - 72.4) < 0.05 && bags.find((b) => b.id === made[1].id).remaining_ml === 40, `${batch.remaining_ml} / ${bags.find((b) => b.id === made[1].id).remaining_ml}`)
check('the spots show them, fortified', /1 74 mL 24 kcal/.test(squash(await block().locator('.spot-grid').innerText())), squash(await block().locator('.spot-grid').innerText()))
const row = () => page.getByTestId('batches').locator('.batch-row')
check('the batch row says what is left', /^72 mL left of 368 mL/.test(squash(await row().innerText())), squash(await row().innerText()))

// ---- the batch's own sheet: what went where, and the same sheet opened on it
await row().click()
await settle(700)
const uses = (await sheet().locator('.bag-uses li').allInnerTexts()).map(squash)
check('its history lists the four pours', uses.length === 4 && uses.every((u) => /^74 mL into a premade bottle/.test(u)), JSON.stringify(uses))
check('undo of the batch is not offered while bottles hold its milk', (await sheet().getByRole('button', { name: 'Undo this batch' }).count()) === 0)
await sheet().getByTestId('batch-to-bottles').click()
await settle(800)
check('"Fill premade bottles from it" opens Make premade bottles on that batch', (await sheet().getByRole('heading', { name: 'Make premade bottles' }).count()) === 1 && (await on('The batch · 72 mL')))
await sheet().getByRole('spinbutton', { name: 'Each bottle in mL' }).fill('72')
await settle(300)
check('the one free spot takes the rest', JSON.stringify(await drawn()) === JSON.stringify(['5 72 mL']) && (await sheet().locator('.spot.is-taken').count()) === 4, JSON.stringify(await drawn()))
await sheet().getByRole('button', { name: 'Make 1 bottle' }).click()
await settle(1500)
bags = await stash()
batch = bags.find((b) => b.kind === 'batch')
check('the last of the batch is in spot 5 and the batch is finished', batch.status === 'used' && bags.filter((b) => b.kind === 'bottle' && b.status === 'stored').length === 5 && (await page.getByTestId('batches').count()) === 0, JSON.stringify({ s: batch.status, r: batch.remaining_ml }))
check('with every spot full, Make premade bottles steps aside', (await block().getByRole('button', { name: 'Make premade bottles' }).count()) === 0)

// ---- a bottle undone goes back in the batch
await block().getByRole('button', { name: /^Premade bottle 1,/ }).click()
await settle(700)
await sheet().getByRole('button', { name: 'Undo this bottle' }).click()
await settle(300)
check('undo says where the milk goes', /Put the 74 mL back in the batch and free spot 1\?/.test(squash(await sheet().getByTestId('unmake-confirm').innerText())), squash(await sheet().getByTestId('unmake-confirm').innerText()))
await sheet().getByRole('button', { name: 'Put it back' }).click()
await settle(1400)
bags = await stash()
batch = bags.find((b) => b.kind === 'batch')
check('the batch is back in the stash with that bottle\'s milk', batch.status === 'stored' && Math.abs(batch.remaining_ml - 74) < 0.5 && !bags.some((b) => b.kind === 'bottle' && b.status === 'stored' && b.spot === 1), JSON.stringify({ s: batch.status, r: batch.remaining_ml }))
check('and shows again on the Stash tab', (await row().count()) === 1 && /^74 mL left of 368 mL/.test(squash(await row().innerText())), (await row().count()) ? squash(await row().innerText()) : 'no row')
check('no overflow on the Stash tab', !(await overflow()))
await shot('after', true)

// ---- two batches of one strength: the last of the older tops up a bottle of the newer
// Free the spots, then a second batch: 205 mL at 24 kcal/oz, mixed after the first (so the first runs out sooner).
for (const b of (await stash()).filter((x) => x.kind === 'bottle' && x.status === 'stored')) await companion('PATCH', `/milk/${b.id}`, { status: 'discarded' })
const extra = (await companion('POST', '/milk', { child: child.id, pumped_at: new Date(Date.now() - 3 * HOUR).toISOString(), volume_ml: 220, location: 'fridge', client_key: `bb-c-${Date.now()}` })).body
const older = (await stash()).find((b) => b.kind === 'batch' && b.status === 'stored')
await companion('PATCH', `/milk/${older.id}`, { mixed_at: new Date(Date.now() - 5 * HOUR).toISOString() })
const newer = (await companion('POST', '/milk/batch', { child: child.id, takes: [{ bag: extra.id, amount_ml: 200 }], kcal_per_oz: 24, added_ml: 5, client_key: `bb-batch2-${Date.now()}` })).body
await openStash()
await block().getByRole('button', { name: 'Make premade bottles' }).click()
await settle(800)
const oldPill = `Batch ${older.code} · 74 mL`
const newPill = `Batch ${newer.code} · 205 mL`
const hint = async () => squash(await sheet().locator('.field-group:has(> .pour-tiles) > .field-group-hint').innerText().catch(() => ''))
check('with two batches of one strength, both are picked and there is no third "Both batches" pill', (await on(oldPill)) && (await on(newPill)) && (await from().getByRole('button', { name: /^Batch / }).count()) === 2 && (await from().getByRole('button', { name: /Both|All/ }).count()) === 0 && !(await on('Bags')), squash(await from().innerText().catch(() => 'no group')))
check('the hint says what is picked together', (await hint()) === '279 mL together. Tap a batch to leave it out.', await hint())
// a tap takes one out, another puts it back; the last one stays
await pill(oldPill).click()
await settle(300)
check('a tap on a picked batch leaves it out: the newer alone', !(await on(oldPill)) && (await on(newPill)) && (await note()) === 'Already mixed, so nothing is added.' && (await hint()) === 'Tap another batch to pour from both.', `${await note()} | ${await hint()}`)
await pill(newPill).click()
await settle(300)
check('the last picked batch stays picked', (await on(newPill)) && !(await on(oldPill)))
await pill(oldPill).click()
await settle(300)
check('a tap on the other batch picks both again', (await on(oldPill)) && (await on(newPill)))
check('it says which batch runs out first and that it is poured first', new RegExp(`^Already mixed, so nothing is added\\. ${older.code} goes first: it runs out .+, and so does any bottle with its milk in it\\.$`).test(await note()), await note())
await size.fill('85')
await sheet().getByRole('radiogroup', { name: 'How many' }).getByRole('radio', { name: '3 bottles' }).click()
await settle(300)
const two = await rows()
check('the first bottle takes the last of the older batch and is topped up from the newer', two.length === 3 && new RegExp(`^1 74 mL of ${older.code} 11 mL of ${newer.code} Good until `).test(two[0]) && new RegExp(`^2 85 mL of ${newer.code} Good until `).test(two[1]), JSON.stringify(two))
check('the strip counts both batches', JSON.stringify(await live()) === JSON.stringify(['255 mL', '24 mL']) && /Left in the batches/.test(squash(await sheet().getByTestId('batch-live').innerText())), JSON.stringify(await live()))
check('one tap finishes both with this many bottles', squash(await sheet().getByTestId('batch-even').innerText()) === 'Finish the batches: 3 bottles of 93 mL', squash(await sheet().getByTestId('batch-even').innerText().catch(() => 'no offer')))
check('no overflow with the longer rows', !(await overflow()))
await shot('both-batches')
await sheet().getByRole('button', { name: 'Make 3 bottles' }).click()
await settle(1500)
bags = await stash()
const three = bags.filter((b) => b.kind === 'bottle' && b.status === 'stored').sort((a, b) => a.spot - b.spot)
const olderNow = bags.find((b) => b.id === older.id)
const newerNow = bags.find((b) => b.id === newer.id)
check('three bottles of 85 mL at 24 kcal/oz', three.length === 3 && three.every((b) => b.volume_ml === 85 && b.kcal_per_oz === 24), JSON.stringify(three.map((b) => [b.spot, b.volume_ml, b.kcal_per_oz])))
check('the topped-up bottle keeps only as long as the older batch, the others as long as the newer', three[0].expires_at === olderNow.expires_at && three[1].expires_at === newerNow.expires_at && three[2].expires_at === newerNow.expires_at && olderNow.expires_at < newerNow.expires_at, JSON.stringify([three.map((b) => b.expires_at), olderNow.expires_at, newerNow.expires_at]))
check('the older batch is finished and the newer keeps the rest', olderNow.status === 'used' && Math.abs(newerNow.remaining_ml - 24) < 0.5, JSON.stringify([olderNow.status, newerNow.remaining_ml]))

// ---- the newer batch is thrown away while its bottles stay: undoing one has nowhere to put the milk back
await companion('PATCH', `/milk/${newer.id}`, { status: 'discarded' })
await openStash()
await block().getByRole('button', { name: /^Premade bottle 2/ }).click()
await settle(700)
await sheet().getByRole('button', { name: 'Undo this bottle' }).click()
await settle(300)
refusal = true
await sheet().getByRole('button', { name: 'Put it back' }).click()
await settle(1200)
refusal = false
const refused = squash(await sheet().getByRole('alert').innerText().catch(() => 'no error'))
check('undo into a discarded batch is refused in words', new RegExp(`^Premade bottle 2 cannot be undone: batch ${newer.code} was discarded, so there is nothing to put its milk back into\\. Feed it or discard it instead\\.$`).test(refused), refused)
bags = await stash()
check('the bottle is still in its spot and the batch is as it was', bags.some((b) => b.kind === 'bottle' && b.spot === 2 && b.status === 'stored') && Math.abs(bags.find((b) => b.id === newer.id).remaining_ml - 24) < 0.5, JSON.stringify(bags.filter((b) => b.kind !== 'bag' && b.kind).map((b) => [b.kind, b.spot, b.status, b.remaining_ml])))

await browser.close()
for (const p of problems) console.log('problem:', p)
console.log(`\n${fails} failures, ${problems.length} problems (${SCHEME}); screenshots in ${OUT}`)
process.exit(fails || problems.length ? 1 : 0)
