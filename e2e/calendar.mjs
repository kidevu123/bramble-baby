/**
 * The Calendar tab, with a finger (real touch events, so that scrolling, holding and swiping are told apart as on a phone):
 * stickers dragged onto a time, events moved, stretched, thrown away and brought back, one day of a repeat moved alone and
 * then all of them, a day dropped on in the month, the tick box, a change from the other phone; then the wall on a tablet with a mouse.
 *
 *   node e2e/calendar.mjs ./e2e/out/calendar http://localhost:5173 light
 */
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const OUT = process.argv[2] ?? './e2e/out/calendar'
const BASE = process.argv[3] ?? 'http://localhost:5173'
const THEME = process.argv[4] === 'dark' ? 'dark' : 'light'
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch()
const ctx = await browser.newContext({ ...devices['iPhone 14'], colorScheme: THEME })
const page = await ctx.newPage()
page.setDefaultTimeout(5000)
const cdp = await ctx.newCDPSession(page)
const problems = []
const checks = []
const listen = (p) => {
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text().slice(0, 300)) })
  p.on('pageerror', (e) => problems.push('pageerror: ' + e.message))
}
listen(page)
const shot = (name, p = page) => p.screenshot({ path: `${OUT}/${name}-${THEME}.png` })
const settle = (ms = 400) => page.waitForTimeout(ms)
const squash = (s) => s.replace(/\s+/g, ' ').trim()
const check = (name, ok, detail = '') => { checks.push(Boolean(ok)); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`) }

// ---- the days this runs on: the week in view, whatever today is
const D = (n, from = new Date()) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + n)
const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const sunday = D(-new Date().getDay())
const wk = (n) => key(D(n, sunday)) // 0 is Sunday

await page.goto(BASE + '/')
await page.getByLabel('Username').fill('admin')
await page.getByLabel('Password').fill('admin')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL((u) => !u.pathname.startsWith('/signin'), { timeout: 15000 })
await settle(800)
const token = await page.evaluate(() => localStorage.getItem('bramble.token'))
const headers = { Authorization: `Token ${token}`, 'Content-Type': 'application/json' }
{
  const kids = await (await page.request.get(BASE + '/api/children/', { headers })).json()
  for (const c of kids.results ?? []) await page.request.delete(`${BASE}/api/children/${c.slug}/`, { headers })
  await page.goto(BASE + '/')
  await settle(900)
}
if (page.url().includes('/onboarding')) {
  await page.getByLabel('First name').fill('Oscar')
  await page.getByLabel('Birth date or due date').fill(key(D(-97)))
  await page.getByRole('button', { name: 'Start tracking' }).click()
  await page.waitForURL((u) => u.pathname === '/', { timeout: 15000 })
}
await settle(800)
const child = (await (await page.request.get(BASE + '/api/children/', { headers })).json()).results[0]
const events = async () => (await (await page.request.get(`${BASE}/bramble/calendar`, { headers })).json()).events
const put = async (list, remove = []) => page.request.put(`${BASE}/bramble/calendar`, { headers, data: JSON.stringify({ child: child.id, put: list, remove }) })
const make = (over) => ({ id: `probe-${Math.random().toString(36).slice(2, 12)}`, title: 'Doctor', sticker: 'doctor', allDay: false, who: [], repeat: null, until: null, skips: [], todo: false, done: [], remind: null, notes: '', ...over })
await put([], (await events()).map((e) => ({ id: e.id, rev: e.rev })))

// ---- a finger
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }] })
const slide = async (a, b, steps = 12, ms = 14) => {
  for (let i = 1; i <= steps; i++) {
    await touch('touchMove', a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps)
    await page.waitForTimeout(ms)
  }
}
const drag = async (a, b, { hold = 330, before } = {}) => {
  await touch('touchStart', a.x, a.y)
  if (hold) await page.waitForTimeout(hold)
  await slide(a, b)
  await page.waitForTimeout(80)
  if (before) await before()
  await touch('touchEnd')
  await page.waitForTimeout(500)
}
const mid = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }
/** Where a time stands on a day, scrolled into view. */
const spot = async (day, h, p = page) => {
  await p.evaluate((hour) => { const s = document.querySelector('[data-scroll]'); const c = document.querySelector('[data-col]'); s.scrollTop = (c.offsetHeight / 24) * hour - s.clientHeight / 2 }, h)
  await p.waitForTimeout(80)
  const b = await p.locator(`[data-col="${day}"]`).boundingBox()
  return { x: b.x + b.width / 2, y: b.y + (b.height / 24) * h }
}
const block = (title, p = page) => p.locator('.cal-block:not(.is-ghost)', { hasText: title })
const note = () => page.getByTestId('calendar-note')
const said = async () => ((await note().count()) ? squash(await note().innerText()) : '')

// ---- the tab
const tabs = (await page.locator('.tabbar .tab-label').allInnerTexts()).join('|')
check('Calendar stands where Child was', tabs === 'Home|History|Play|Stash|Calendar', tabs)
await page.getByRole('link', { name: 'Calendar', exact: true }).click()
await settle(900)
check('it opens on this week, with every day of it', (await page.locator('.cal-heads .cal-head').count()) === 7 && (await page.locator(`[data-col="${key(new Date())}"].is-today`).count()) === 1)
check('the page itself does not scroll or stick out', await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth))
await shot('week-empty')

// ---- a sticker onto a time
const LIFT = 46
const doctor = await mid(page.locator('[data-sticker="doctor"]'))
let to = await spot(wk(3), 10)
await drag(doctor, { x: to.x, y: to.y + LIFT }, { hold: 0, before: async () => {
  check('while it is carried it shows where it would land', /10:00 AM/.test(await page.getByTestId('landing').innerText()), squash(await page.getByTestId('landing').innerText()))
  await shot('sticker-carried')
} })
let list = await events()
check('a sticker pulled up onto Wednesday at 10 is an hour with the doctor', list.length === 1 && list[0].title === 'Doctor' && list[0].start === `${wk(3)}T10:00` && list[0].end === `${wk(3)}T11:00`, JSON.stringify(list.map((e) => [e.title, e.start, e.end])))
check('it says so, and offers Undo', /^Doctor · .*10:00 AM Edit Undo$/.test(await said()), await said())
await note().getByRole('button', { name: 'Undo' }).click()
await settle(500)
check('Undo takes it off again', (await events()).length === 0)
{
  const before = await page.locator('.cal-tray .cal-stickers').evaluate((el) => el.scrollLeft)
  await drag({ x: 330, y: doctor.y }, { x: 120, y: doctor.y - 4 }, { hold: 0 })
  check('sideways the tray only scrolls', (await page.locator('.cal-tray .cal-stickers').evaluate((el) => el.scrollLeft)) > before + 50 && (await events()).length === 0)
  await page.locator('.cal-tray .cal-stickers').evaluate((el) => { el.scrollLeft = 0 })
}

// ---- who the stickers are for
const painter = page.locator('.cal-painter')
await painter.click()
check('one tap: the stickers are for Oscar, in his colour', (await painter.innerText()).includes('Oscar') && (await page.getByTestId('sticker-tray').getAttribute('data-tone')) === 'feed')
to = await spot(wk(2), 14)
await drag(await mid(page.locator('[data-sticker="shots"]')), { x: to.x, y: to.y + LIFT }, { hold: 0 })
list = await events()
check('… and what is dropped is his', list[0]?.title === 'Shots' && list[0].who[0] === `child:${child.id}` && list[0].start.endsWith('T14:00') && list[0].end.endsWith('T14:30'), JSON.stringify(list))

// ---- moving
await spot(wk(2), 14)
to = await mid(block('Shots'))
await drag(to, { x: to.x + 6, y: to.y - 90 }, { hold: 60 })
check('a swipe over an event scrolls the day and moves nothing', (await events())[0].start === `${wk(2)}T14:00`)
to = await spot(wk(4), 15)
const from = await block('Shots').boundingBox()
await drag({ x: from.x + from.width / 2, y: from.y + 4 }, { x: to.x, y: to.y + 4 }, { before: () => shot('event-carried') })
check('held a moment and carried to Thursday at 3, it goes there and keeps its length', (await events())[0].start === `${wk(4)}T15:00` && (await events())[0].end === `${wk(4)}T15:30`, JSON.stringify((await events()).map((e) => [e.start, e.end])))

// ---- longer, by its lower edge
{
  const b = await block('Shots').boundingBox()
  const end = await spot(wk(4), 17)
  const now = await block('Shots').boundingBox()
  await drag({ x: now.x + now.width / 2, y: now.y + now.height - 3 }, { x: end.x, y: end.y }, { hold: 0 })
  check('its lower edge pulled to 5 makes it two hours', (await events())[0].end === `${wk(4)}T17:00` && (await events())[0].start === `${wk(4)}T15:00`, `${JSON.stringify((await events()).map((e) => [e.start, e.end]))} ${b.height}`)
}

// ---- thrown away and brought back
await spot(wk(4), 16)
{
  const a = await mid(block('Shots'))
  const vp = page.viewportSize()
  await drag(a, { x: vp.width / 2, y: vp.height - 105 }, { before: async () => { check('the tray becomes a bin', (await page.locator('.cal-bin.is-over').count()) === 1); await shot('bin') } })
  check('dropped there it is gone', (await events()).length === 0 && /^Shots deleted Undo$/.test(await said()), await said())
  await note().getByRole('button', { name: 'Undo' }).click()
  await settle(600)
  list = await events()
  check('and Undo brings it back as it was', list.length === 1 && list[0].start === `${wk(4)}T15:00` && list[0].end === `${wk(4)}T17:00` && list[0].who[0] === `child:${child.id}`, JSON.stringify(list))
}

// ---- one day of a repeat, then all of them
await put([make({ id: 'probe-weekly-1', title: 'Class', sticker: 'gym', start: `${wk(1)}T18:00`, end: `${wk(1)}T19:00`, repeat: 'week' })], (await events()).map((e) => ({ id: e.id, rev: e.rev })))
await page.reload()
await settle(1200)
to = await spot(wk(3), 18)
await drag(await mid(block('Class')), { x: to.x, y: to.y + 28 })
list = await events()
const alone = list.find((e) => !e.repeat)
check('one day of a repeat moves alone', list.length === 2 && alone.start === `${wk(3)}T18:00` && list.find((e) => e.repeat).skips[0] === wk(1), JSON.stringify(list.map((e) => [e.start, e.repeat, e.skips])))
check('… and it says that, with all of them a tap away', /this one only All of them Undo$/.test(await said()), await said())
await shot('one-of-a-repeat')
await note().getByRole('button', { name: 'All of them' }).click()
await settle(700)
list = await events()
check('All of them: the whole repeat is on Wednesdays, and the single one is gone', list.length === 1 && list[0].repeat === 'week' && list[0].start === `${wk(3)}T18:00` && list[0].skips.length === 0, JSON.stringify(list.map((e) => [e.start, e.repeat, e.skips])))
await note().getByRole('button', { name: 'Undo' }).click()
await settle(700)
list = await events()
check('Undo: back on Mondays', list.length === 1 && list[0].start === `${wk(1)}T18:00` && list[0].skips.length === 0, JSON.stringify(list.map((e) => [e.start, e.skips])))

// ---- the page turns: a swipe, and a drag held at the side
const heads = () => page.locator('.cal-heads .cal-head').first().getAttribute('data-day')
{
  const s = await spot(wk(3), 12)
  await drag({ x: 330, y: s.y }, { x: 90, y: s.y + 6 }, { hold: 0 })
  check('a swipe to the left is next week', (await heads()) === wk(7), await heads())
  await page.getByRole('button', { name: 'Today', exact: true }).click()
  await settle(400)
  check('Today comes back', (await heads()) === wk(0))
  await spot(wk(1), 18)
  const a = await mid(block('Class'))
  await touch('touchStart', a.x, a.y)
  await page.waitForTimeout(330)
  await slide(a, { x: 385, y: a.y })
  await page.waitForTimeout(950)
  check('held at the side, the week turns under it', (await heads()) === wk(7), await heads())
  const col = await page.locator(`[data-col="${wk(9)}"]`).boundingBox()
  await slide({ x: 385, y: a.y }, { x: col.x + col.width / 2, y: a.y })
  await page.waitForTimeout(80)
  await touch('touchEnd')
  await settle(600)
  list = await events()
  check('and it is dropped in next week, by a finger that never let go', list.some((e) => !e.repeat && e.start === `${wk(9)}T18:00`), JSON.stringify(list.map((e) => [e.start, e.repeat, e.skips])))
  await page.getByRole('button', { name: 'Today', exact: true }).click()
}

// ---- the sheet
await put([make({ id: 'probe-chore-1', title: 'Laundry', sticker: 'laundry', start: `${key(new Date())}T09:00`, end: `${key(new Date())}T10:00`, todo: true, who: ['user:admin'] })], (await events()).map((e) => ({ id: e.id, rev: e.rev })))
await page.reload()
await settle(1100)
{
  const s = await spot(key(new Date()), 13)
  await page.touchscreen.tap(s.x, s.y + 4)
  await settle(600)
  const sheet = page.locator('dialog[open]')
  check('a tap on an empty hour opens a new event there', /Today, 1:00 PM/.test(squash(await sheet.innerText())), squash(await sheet.innerText()).slice(0, 80))
  await sheet.getByPlaceholder('What is happening?').fill('Lunch with Sam')
  await sheet.getByRole('radio', { name: 'Dinner' }).click()
  check('a typed name is kept when a sticker is picked', (await sheet.getByPlaceholder('What is happening?').inputValue()) === 'Lunch with Sam')
  await sheet.getByRole('button', { name: 'Oscar', exact: true }).click()
  check('the sheet takes the colour of whom it is for', (await sheet.getAttribute('data-tone')) === 'feed')
  await sheet.getByRole('radio', { name: 'Every week', exact: true }).click()
  await sheet.getByRole('radio', { name: '1 hour', exact: true }).click()
  await shot('sheet')
  await sheet.getByRole('button', { name: 'Save', exact: true }).click()
  await settle(900)
  const lunch = (await events()).find((e) => e.title === 'Lunch with Sam')
  check('saved: every week, an hour before, for Oscar', lunch && lunch.repeat === 'week' && lunch.remind === 60 && lunch.who[0] === `child:${child.id}` && lunch.sticker === 'dinner', JSON.stringify(lunch))
  await spot(key(new Date()), 13)
  await block('Lunch').click()
  await settle(500)
  await sheet.getByPlaceholder('What is happening?').fill('Lunch out')
  await sheet.getByRole('button', { name: 'Save', exact: true }).click()
  await settle(800)
  list = await events()
  check('a repeat edited: only this day, unless every one is asked for', list.some((e) => e.title === 'Lunch out' && !e.repeat) && list.some((e) => e.title === 'Lunch with Sam' && e.skips.length === 1), JSON.stringify(list.map((e) => [e.title, e.repeat, e.skips])))
}

// ---- the day
await page.getByRole('tab', { name: 'Day', exact: true }).click()
await settle(500)
await spot(key(new Date()), 10)
await page.getByRole('checkbox', { name: 'Laundry done' }).click()
await settle(500)
check('a chore is ticked off on the day', (await events()).find((e) => e.title === 'Laundry').done[0] === key(new Date()))
await shot('day')
{
  const other = D(new Date().getDay() === 6 ? -1 : 1)
  await spot(key(new Date()), 13)
  const a = await mid(block('Lunch out'))
  await drag(a, await mid(page.locator(`.cal-strip [data-day="${key(other)}"]`)))
  const lunch = (await events()).find((e) => e.title === 'Lunch out')
  check('dropped on another day of the strip it keeps its hour', lunch.start === `${key(other)}T13:00`, lunch.start)
}

// ---- the month
await page.getByRole('tab', { name: 'Month', exact: true }).click()
if (await note().count()) await note().locator('.cal-note-text').click()
await settle(500)
check('a tap on the line closes it', (await note().count()) === 0)
{
  const day = new Date().getDate() > 14 ? D(-7) : D(7)
  await drag(await mid(page.getByTestId('agenda').locator('.cal-row', { hasText: 'Laundry' })), { ...(await mid(page.locator(`.cal-cell[data-day="${key(day)}"]`))), y: (await mid(page.locator(`.cal-cell[data-day="${key(day)}"]`))).y + LIFT }, { before: () => shot('month-carried') })
  const chore = (await events()).find((e) => e.title === 'Laundry')
  check('on the month an event is dropped on a day and keeps its hour', chore.start === `${key(day)}T09:00`, chore.start)
  if (await note().count()) await note().locator('.cal-note-text').click()
  await page.locator(`.cal-cell[data-day="${key(day)}"] .cal-dot`).first().click() // on the dot itself, which takes the tap for its day
  await settle(300)
  check('a tap on a day lists it', /Laundry/.test(await page.getByTestId('agenda').innerText()))
  await shot('month')
  const bath = await mid(page.locator('[data-sticker="doctor"]'))
  const cell = await mid(page.locator(`.cal-cell[data-day="${key(day)}"]`))
  await drag(bath, { x: cell.x, y: cell.y + LIFT }, { hold: 0 })
  check('a sticker on a day of the month asks for the time', (await page.locator('dialog[open]').count()) === 1 && (await page.locator('dialog[open]').getByPlaceholder('What is happening?').inputValue()) === 'Doctor')
  await page.keyboard.press('Escape')
  await settle(300)
}

// ---- the other phone
await page.getByRole('tab', { name: 'Week', exact: true }).click()
await settle(300)
{
  await put([make({ id: 'probe-both-1', title: 'Visit', start: `${wk(5)}T11:00`, end: `${wk(5)}T12:00` })])
  await page.reload()
  await settle(1000)
  const mine = (await events()).find((e) => e.id === 'probe-both-1')
  await put([{ ...mine, title: 'Visit at noon', start: `${wk(5)}T12:00`, end: `${wk(5)}T13:00` }])
  to = await spot(wk(5), 9)
  await drag(await mid(block('Visit')), { x: to.x, y: to.y + 28 })
  await settle(600)
  const now = (await events()).find((e) => e.id === 'probe-both-1')
  check('a move made over the other phone\'s newer change is refused and said', now.start === `${wk(5)}T12:00` && /another phone/.test(await said()), await said())
  check('… and the screen shows how it stands', (await block('Visit at noon').count()) === 1)
}

// ---- without a connection
await page.locator('.cal-note button').last().click()
await page.route('**/bramble/calendar', (r) => r.abort())
{
  to = await spot(wk(2), 10)
  await drag(await mid(page.locator('[data-sticker="shots"]')), { x: to.x, y: to.y + LIFT }, { hold: 0 })
  await settle(1800)
  check('what could not be saved is said and taken off the screen', /^Not saved\./.test(await said()) && (await block('Shots').count()) === 0, await said())
}
await page.unroute('**/bramble/calendar')

// ---- small and dense
await page.setViewportSize({ width: 320, height: 568 })
await page.reload()
await settle(900)
check('nothing sticks out at 320', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1))
await shot('week-320')

// ---- where the child went
await page.setViewportSize(devices['iPhone 14'].viewport)
await page.goto(BASE + '/settings')
await settle(700)
await page.getByRole('button', { name: /Profile & growth/ }).click()
await settle(700)
check("the child's page is a row in Settings", new URL(page.url()).pathname === '/child' && (await page.getByTestId('guide-link').count()) === 1 && (await page.getByTestId('nap-window-link').count()) === 1)
await shot('profile')
await page.getByRole('button', { name: 'Back' }).click()
await settle(500)
check('Back returns to Settings', new URL(page.url()).pathname === '/settings')

// ---- the wall: a tablet on its side, with a mouse
const T = (d, h, m = 0) => `${key(d)}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
await put([
  make({ title: 'Doctor', start: T(D(3, sunday), 14, 30), end: T(D(3, sunday), 15, 30), who: [`child:${child.id}`], notes: 'Bring the blue card' }),
  make({ title: 'Work', sticker: 'work', start: T(D(1, sunday), 9), end: T(D(1, sunday), 13), repeat: 'weekday', who: ['user:admin'] }),
  make({ title: 'Bath', sticker: 'bath', start: T(D(0, sunday), 18, 30), end: T(D(0, sunday), 19), repeat: '2week', who: [`child:${child.id}`] }),
  make({ title: 'Dinner', sticker: 'dinner', start: T(D(-7, sunday), 18), end: T(D(-7, sunday), 19), repeat: 'day' }),
  make({ title: 'Groceries', sticker: 'shop', start: T(new Date(), 16), end: T(new Date(), 17), todo: true }),
  make({ title: 'Visitors', sticker: 'visit', start: T(D(6, sunday), 11), end: T(D(6, sunday), 14) }),
  make({ title: 'Trash day', sticker: 'clean', start: T(D(2, sunday), 0), end: T(D(2, sunday), 0), allDay: true, repeat: 'week', todo: true }),
], (await events()).map((e) => ({ id: e.id, rev: e.rev })))
{
  const ago = (min) => new Date(Date.now() - min * 60_000).toISOString()
  await page.request.post(`${BASE}/api/feedings/`, { headers, data: JSON.stringify({ child: child.id, start: ago(72), end: ago(60), type: 'breast milk', method: 'bottle', amount: 90 }) })
  await page.request.post(`${BASE}/api/changes/`, { headers, data: JSON.stringify({ child: child.id, time: ago(25), wet: true, solid: false }) })
}
await page.goto(BASE + '/calendar')
await settle(1200)
await spot(key(new Date()), 14)
await shot('week-full')
const wallCtx = await browser.newContext({ viewport: { width: 1180, height: 820 }, colorScheme: THEME, storageState: await ctx.storageState() })
const wall = await wallCtx.newPage()
wall.setDefaultTimeout(5000)
listen(wall)
await wall.goto(BASE + '/calendar')
await wall.waitForTimeout(1000)
await wall.getByRole('button', { name: 'Show on the wall' }).click()
await wall.waitForTimeout(1000)
check('a tablet shows the wall: the clock, today, and no tabs', (await wall.locator('.wall-time').count()) === 1 && (await wall.locator('.tabbar').count()) === 0 && /Dinner/.test(await wall.getByTestId('agenda').first().innerText()))
check('… and how the baby stands', /1h \d+m ago/.test(squash(await wall.getByLabel('Oscar now').innerText())), squash(await wall.getByLabel('Oscar now').innerText()))
check('it fits the screen', await wall.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1))
await shot('wall', wall)
{
  const visit = wall.locator('.cal-block', { hasText: 'Visitors' })
  const a = await visit.boundingBox()
  const col = await wall.locator(`[data-col="${wk(4)}"]`).boundingBox()
  // Later in the day the wall opens further down, with the top of an 11 AM event above the edge: taken by its lower half.
  const y = a.y + a.height - 40
  const name = await visit.locator('.cal-block-title').boundingBox()
  const grid = await wall.locator('[data-scroll]').first().boundingBox()
  check('a long event keeps its name in view', name.y >= grid.y - 1, `${name.y} under ${grid.y}`)
  await wall.mouse.move(a.x + 30, y)
  await wall.mouse.down()
  await wall.mouse.move(col.x + 60, y + 2, { steps: 10 })
  await wall.waitForTimeout(80)
  await shot('wall-carried', wall)
  await wall.mouse.up()
  await wall.waitForTimeout(700)
  const v = (await events()).find((e) => e.title === 'Visitors')
  check('with a mouse too: carried to Thursday', v.start === `${wk(4)}T11:00`, v.start)
  check('… and the click after it opens nothing', (await wall.locator('dialog[open]').count()) === 0)
}
await wall.getByRole('tab', { name: 'Month', exact: true }).click()
await wall.waitForTimeout(500)
await shot('wall-month', wall)
await wall.setViewportSize({ width: 820, height: 1180 })
await wall.getByRole('tab', { name: 'Week', exact: true }).click()
await wall.waitForTimeout(600)
await shot('wall-upright', wall)
await wall.getByRole('button', { name: 'Leave the wall' }).click()
await wall.waitForTimeout(500)
check('the X leaves it', new URL(wall.url()).pathname === '/calendar')

check('no console or page errors', problems.length === 0, problems.join(' | '))
await browser.close()
const bad = checks.filter((c) => !c).length
console.log(`${checks.length - bad}/${checks.length} checks passed`)
process.exit(bad ? 1 : 0)
