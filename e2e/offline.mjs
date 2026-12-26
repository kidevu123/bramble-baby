/**
 * Bramble with no connection: entries are kept on the phone, shown like the others, take their milk, survive the app
 * closing, and go out once; what needs a person is asked. "No connection" here is every call to the server dropped on
 * the way (the page's own files still load, as they do from the installed app).
 *
 * It empties the child's stash and entries first, so it only runs against localhost.
 * BUILT=1 against `vite preview` (the built app, with its service worker) also closes and opens the app with the
 * network itself off, page files included.
 * Usage: node e2e/offline.mjs <out-dir> [base-url=http://localhost:5173] [light|dark] [width]
 */
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const OUT = process.argv[2] ?? './e2e/out/offline'
const BASE = process.argv[3] ?? 'http://localhost:5173'
const SCHEME = process.argv[4] === 'dark' ? 'dark' : 'light'
const WIDTH = Number(process.argv[5] ?? 390)
if (!['localhost', '127.0.0.1'].includes(new URL(BASE).hostname)) {
  console.error(`Refusing to run against ${BASE}: this probe deletes entries. Use the isolated stack from docs/DEVELOPMENT.md.`)
  process.exit(2)
}
mkdirSync(OUT, { recursive: true })
let failed = 0
const problems = []
const ok = (name, cond, detail = '') => {
  if (!cond) failed++
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${detail !== '' ? ` — ${detail}` : ''}`)
}
const HOUR = 3_600_000
const ago = (ms) => new Date(Date.now() - ms).toISOString()

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const ctx = await browser.newContext({ ...devices['iPhone 14'], colorScheme: SCHEME, viewport: { width: WIDTH, height: 764 }, deviceScaleFactor: 1 })
await ctx.addInitScript(() => {
  if (!localStorage.getItem('bramble.prefs')) localStorage.setItem('bramble.prefs', JSON.stringify({ theme: 'system', units: { volume: 'ml' }, labels: { autoPrint: false } }))
})
const page = await ctx.newPage()
page.setDefaultTimeout(6000)
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
const settle = (ms = 500) => page.waitForTimeout(ms)
let n = 0
const shot = async (name) => { n += 1; await page.screenshot({ path: `${OUT}/${String(n).padStart(2, '0')}-${name}.png` }) }
const sheet = () => page.locator('dialog[open]').last()
const line = () => page.getByTestId('connection-line')

// The way to the server: 'up', 'down', or 'deaf' (the server hears and saves, its answer is lost on the way back).
let way = 'up'
let puts = 0
await ctx.route((u) => /^\/(api|bramble|login|logout)(\/|$)/.test(u.pathname), async (route) => {
  if (route.request().method() === 'PUT' && route.request().url().includes('/bramble/entries/')) puts++
  if (way === 'down') return route.abort('internetdisconnected')
  if (way === 'deaf' && route.request().method() === 'PUT') {
    await route.fetch().catch(() => undefined)
    return route.abort('connectionreset')
  }
  return route.continue()
})
const back = async () => {
  way = 'up'
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
}

await page.goto(BASE + '/')
await page.waitForURL(/\/signin/)
await page.getByLabel('Username').fill('admin')
await page.getByLabel('Password').fill('admin')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL((u) => !u.pathname.startsWith('/signin'), { timeout: 15000 })
await settle(1000)
if (page.url().includes('/onboarding')) {
  await page.getByLabel('First name').fill('Oscar')
  await page.getByLabel('Birth date or due date').fill(ago(40 * 24 * HOUR).slice(0, 10))
  await page.getByRole('button', { name: 'Start tracking' }).click()
  await page.waitForURL((u) => u.pathname === '/', { timeout: 15000 })
  await settle(1000)
}
const token = await page.evaluate(() => localStorage.getItem('bramble.token'))
/** The server itself, not through the phone's connection. */
const server = async (method, path, body) => {
  const r = await fetch(BASE + path, { method, headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const text = await r.text()
  if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${text.slice(0, 200)}`)
  return text ? JSON.parse(text) : null
}
const child = (await server('GET', '/api/children/')).results[0].id
const rows = async (kind) => (await server('GET', `/api/${kind}/?child=${child}&limit=100`)).results
for (const kind of ['feedings', 'changes', 'pumping', 'sleep']) for (const r of await rows(kind)) await server('DELETE', `/api/${kind}/${r.id}/`)
for (const b of await server('GET', `/bramble/milk?child=${child}`)) await server('DELETE', `/bramble/milk/${b.id}`)
for (const t of (await server('GET', '/api/timers/')).results) await server('DELETE', `/api/timers/${t.id}/`)
const bag = await server('POST', '/bramble/milk', { child, pumped_at: ago(5 * HOUR), volume_ml: 100, location: 'fridge', client_key: `off-${Date.now()}` })
await server('POST', '/api/timers/', { child, name: 'sleep', start: ago(HOUR) })
const stash = async () => server('GET', `/bramble/milk?child=${child}`)
const left = async (id) => (await stash()).find((b) => b.id === id)?.remaining_ml
await page.goto(BASE + '/')
await settle(900)

const tile = (name) => page.locator('.home-tiles, .tiles').first().getByRole('button', { name }).first()
const save = () => sheet().getByRole('button', { name: 'Save', exact: true }).click()
const closed = () => page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 12000 }).then(() => true, () => false)
const logBottle = async (ml, fromBag) => {
  await tile(/^Bottle/).click()
  await settle(300)
  if (fromBag) {
    await sheet().getByRole('button', { name: /Use milk from the stash/ }).click()
    await settle(300)
    await sheet().locator('.bag-row').first().click()
    await settle(200)
  }
  await sheet().locator('.amount-group .value-field-input').fill(String(ml))
  await save()
  return closed()
}
const logDiaper = async () => {
  await tile(/^Diaper/).click()
  await settle(300)
  await sheet().getByRole('radio', { name: 'Pee' }).click()
  await save()
  return closed()
}

console.log('--- with a connection')
ok('nothing about the connection is on the page', (await line().count()) === 0)
await logDiaper()
await settle(500)
ok('an entry is saved at once', (await rows('changes')).length === 1)
ok('and is on the page once, with no mark', (await page.locator('.tl-row', { hasText: 'Diaper' }).count()) === 1 && (await page.locator('.tl-waiting').count()) === 0)
await settle(3500) // the copy on the phone is written every few seconds

console.log('--- the connection goes')
way = 'down'
await page.evaluate(() => window.dispatchEvent(new Event('offline')))
await settle(300)
ok('the page says so, and as of when', /^Offline · as of \d+:\d\d [AP]M$/.test((await line().innerText()).trim()), await line().innerText())
await shot('no-connection')
ok('a bottle from the stash saves', await logBottle(60, true))
await settle(300)
ok('it is on the timeline, marked as still on this phone', (await page.locator('.tl-row', { hasText: 'Bottle' }).locator('.tl-waiting').count()) === 1)
ok('the line counts it', (await line().innerText()).includes('1 waiting'))
const before = Date.now()
await logDiaper()
ok('a save does not wait for the network', Date.now() - before < 2500, `${Date.now() - before} ms`)
await tile(/^Pumping/).click()
await settle(300)
await sheet().getByRole('textbox', { name: /^Volume in/ }).or(sheet().getByLabel(/^Volume in/)).first().fill('80')
await save()
ok('a pumping session saves', await closed())
await settle(300)
await page.locator('.tl-row', { hasText: 'Pumping' }).first().click()
await settle(300)
ok('a waiting session offers no label (it has no code yet)', (await sheet().getByRole('button', { name: 'Print milk label' }).count()) === 0)
await shot('waiting-session')
await page.keyboard.press('Escape')
await settle(200)
// Corrected while it waits.
await page.locator('.tl-row', { hasText: 'Bottle' }).first().click()
await settle(500)
await shot('edit-waiting-bottle')
await sheet().locator('.amount-group .value-field-input').fill('50')
await save()
ok('a waiting bottle can be corrected', await closed())
await page.locator('.tl-row', { hasText: 'Diaper' }).filter({ has: page.locator('.tl-waiting') }).first().click()
await settle(300)
await sheet().getByRole('button', { name: 'Delete entry' }).click()
ok('a waiting diaper can be deleted', await closed())
await settle(300)
ok('and is gone at once', (await page.locator('.tl-row', { hasText: 'Diaper' }).count()) === 1)
// The running sleep timer.
await page.locator('a, button').filter({ hasText: /sleep/i }).and(page.locator('.active-timer, .timer-card, [href^="/timer/"]')).first().click().catch(() => undefined)
await settle(500)
if (page.url().includes('/timer/')) {
  await page.getByRole('button', { name: 'Stop and save' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/timer/'), { timeout: 12000 })
}
await settle(500)
ok('a running timer stops and its sleep is there', (await page.locator('.tl-row', { hasText: /Nap|Night sleep/ }).locator('.tl-waiting').count()) === 1, page.url())
await shot('home-waiting')
await page.getByRole('link', { name: 'Stash' }).click()
await settle(500)
const stashText = await page.locator('main').innerText()
ok('the stash has given its milk and has the new bag', /2 in fridge 130 mL/.test(stashText.replace(/\s+/g, ' ')) && /not sent yet/.test(stashText), stashText.replace(/\s+/g, ' ').slice(0, 160))
await shot('stash-waiting')

console.log('--- the app closed and opened again, still no connection')
if (process.env.BUILT) await ctx.setOffline(true)
await page.goto(BASE + '/')
await settle(1800)
ok('it opens on the family’s day, not on an error', (await page.locator('.tl-row').count()) === 4, `${await page.locator('.tl-row').count()} rows`)
ok('with its entries still waiting', (await line().innerText()).includes('3 waiting'), await line().innerText())
await page.locator('.conn-line-in').click()
await settle(400)
ok('a tap lists them', (await sheet().locator('.outbox-row').count()) === 3)
await shot('outbox')
await page.keyboard.press('Escape')
ok('the server has heard nothing', (await rows('feedings')).length === 0 && (await rows('pumping')).length === 0)
await page.getByRole('link', { name: 'History' }).click()
await settle(500)
ok('History shows today with them', /1/.test(await page.locator('main').innerText()) && (await page.locator('.tl-row').count()) >= 3)
await page.getByRole('link', { name: 'Home' }).click()

console.log('--- the connection is back')
if (process.env.BUILT) await ctx.setOffline(false)
await back()
await page.waitForFunction(() => !document.querySelector('[data-testid="connection-line"]'), null, { timeout: 15000 }).catch(() => undefined)
ok('the line goes by itself', (await line().count()) === 0)
await settle(800)
const feeds = await rows('feedings')
const pumps = await rows('pumping')
ok('each entry arrived once', feeds.length === 1 && pumps.length === 1 && (await rows('sleep')).length === 1 && (await rows('changes')).length === 1, JSON.stringify([feeds.length, pumps.length]))
ok('the bottle as corrected, tagged with who fed it', Number(feeds[0]?.amount) === 50 && feeds[0].tags.includes('caregiver:admin'), JSON.stringify([feeds[0]?.amount, feeds[0]?.tags]))
ok('and its milk came off the bag', (await left(bag.id)) === 50, String(await left(bag.id)))
ok('the session filled one bag', (await stash()).filter((b) => b.pumping_id === pumps[0]?.id).length === 1)
ok('the timer is stopped on the server', (await server('GET', '/api/timers/')).results.length === 0)
ok('no mark is left on the timeline, and nothing is there twice', (await page.locator('.tl-waiting').count()) === 0 && (await page.locator('.tl-row').count()) === 4, `${await page.locator('.tl-row').count()} rows`)

console.log('--- an answer lost on the way back')
way = 'deaf'
await logDiaper()
await settle(400)
back()
await page.waitForFunction(() => !document.querySelector('[data-testid="connection-line"]'), null, { timeout: 30000 }).catch(() => undefined)
await settle(500)
ok('the entry the server had already saved is not saved twice', (await rows('changes')).length === 2, `${(await rows('changes')).length} diapers`)

console.log('--- somebody else logged the same feed')
way = 'down'
await page.evaluate(() => window.dispatchEvent(new Event('offline')))
await logBottle(30, false)
const theirs = await server('POST', '/api/feedings/', { child, start: ago(4 * 60_000), end: ago(4 * 60_000), type: 'breast milk', method: 'bottle', amount: 30, tags: ['caregiver:mom'] })
await back()
await page.waitForSelector('.conn-line.is-attention', { timeout: 15000 }).catch(() => undefined)
ok('it asks instead of saving both', (await line().innerText()).includes('1 entry needs you') && (await rows('feedings')).length === 2, await line().innerText())
await shot('needs-you')
await page.locator('.conn-line-in').click()
await settle(400)
ok('both are shown', (await sheet().getByTestId('outbox-twin').locator('.outbox-row').count()) === 2)
await shot('twin')
await sheet().getByRole('button', { name: 'Same one, remove mine' }).click()
await settle(900)
ok('the same one: theirs stays, mine is gone', (await rows('feedings')).length === 2 && (await rows('feedings')).some((f) => f.id === theirs.id))
await page.keyboard.press('Escape')
await settle(300)
ok('and nothing is left to say', (await line().count()) === 0)

console.log('--- the bag was used up from another phone meanwhile')
way = 'down'
await page.evaluate(() => window.dispatchEvent(new Event('offline')))
await server('DELETE', `/api/feedings/${theirs.id}/`)
await logBottle(40, true)
await settle(200)
const used = (await stash()).filter((b) => b.status === 'stored')
for (const b of used) await server('PATCH', `/bramble/milk/${b.id}`, { status: 'used' })
await back()
await page.waitForSelector('.conn-line.is-attention', { timeout: 15000 }).catch(() => undefined)
ok('the feed is saved all the same', (await rows('feedings')).length === 2, `${(await rows('feedings')).length} feeds`)
await page.locator('.conn-line-in').click()
await settle(400)
ok('and what became of the milk is asked about', (await sheet().getByTestId('outbox-milk').count()) === 1, (await sheet().innerText()).replace(/\s+/g, ' ').slice(0, 200))
await shot('milk-question')
await sheet().getByRole('button', { name: 'Leave the stash as it is' }).click()
await settle(300)
await page.keyboard.press('Escape')

console.log('--- signing out')
way = 'down'
await page.evaluate(() => window.dispatchEvent(new Event('offline')))
await logDiaper()
await page.getByRole('button', { name: 'Settings' }).click()
await settle(500)
await page.getByRole('button', { name: 'Sign out' }).first().click()
await settle(200)
ok('it says what has not gone out', /1 entry has not been sent yet/.test(await page.locator('.settings-confirm').innerText()))
await shot('sign-out')
await page.locator('.settings-confirm').getByRole('button', { name: 'Sign out' }).click()
await page.waitForURL(/\/signin/)
await settle(500)
const kept = await page.evaluate(async () => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('bramble', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
  const count = await new Promise((res) => { const r = db.transaction('saved').objectStore('saved').count(); r.onsuccess = () => res(r.result) })
  return { data: count, outbox: Object.keys(localStorage).filter((k) => k.startsWith('bramble.outbox.')).length }
})
ok('the family’s data is gone from the phone, the unsent entry is kept', kept.data === 0 && kept.outbox === 1, JSON.stringify(kept))
way = 'up'
const diapers = (await rows('changes')).length
await page.getByLabel('Username').fill('admin')
await page.getByLabel('Password').fill('admin')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL((u) => !u.pathname.startsWith('/signin'), { timeout: 15000 })
await settle(2500)
ok('it goes out when that person signs in again', (await rows('changes')).length === diapers + 1)

const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
ok('nothing is wider than the phone', wide <= 0, String(wide))
ok('no errors on the page', problems.length === 0, problems.slice(0, 3).join(' | '))
console.log(failed ? `${failed} failed` : 'all passed')
await browser.close()
process.exit(failed ? 1 : 0)
