/**
 * Settings › Integrations › Calendars and what it puts on the Calendar tab: linked by its address, read, shown to everyone in
 * the colour of whoever it is for, not to be picked up, followed when it changes, kept when it does not answer, taken off again.
 * The calendar is a file this probe serves, so the companion needs BRAMBLE_CALENDAR_LAN=1.
 *
 *   node e2e/linked-calendars.mjs ./e2e/out/linked-calendars http://localhost:5173 light
 */
import { createServer } from 'node:http'
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const OUT = process.argv[2] ?? './e2e/out/linked-calendars'
const BASE = process.argv[3] ?? 'http://localhost:5173'
const THEME = process.argv[4] === 'dark' ? 'dark' : 'light'
mkdirSync(OUT, { recursive: true })
let fails = 0
const check = (name, ok, detail = '') => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`) }
const D = (n) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n) }
const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const bare = (d) => key(d).replaceAll('-', '')

// ---- the family's calendar, as an app's "Add to calendar" leaves it
const day = new Date().getDay() === 6 ? D(-1) : D(1) // in the week in view
const cal = { status: 200, hour: '10' }
const file = () => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Family',
  'BEGIN:VEVENT', 'UID:visit@example', `DTSTART:${bare(day)}T${cal.hour}1000`, 'DURATION:PT1H', 'SUMMARY:Appointment with Dr. Lee for Oscar', 'LOCATION:12 Main St\\, Springfield', 'DESCRIPTION:Arrive 15 minutes early.', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:swim@example', `DTSTART:${bare(day)}T140000`, 'DURATION:PT1H', 'RRULE:FREQ=WEEKLY', 'SUMMARY:Swimming', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:trip@example', `DTSTART;VALUE=DATE:${bare(day)}`, 'SUMMARY:Grandma visits', 'END:VEVENT',
  'END:VCALENDAR'].join('\r\n')
const server = createServer((req, res) => { res.writeHead(req.url === '/secret/family.ics' ? cal.status : 404); res.end(cal.status === 200 ? file() : '') })
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const LINK = `http://127.0.0.1:${server.address().port}/secret/family.ics`

const browser = await chromium.launch()
const page = await (await browser.newContext({ ...devices['iPhone 14'], colorScheme: THEME })).newPage()
page.setDefaultTimeout(6000)
const problems = []
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text().slice(0, 300)) })
page.on('pageerror', (e) => problems.push(e.message))
const shot = (name) => page.screenshot({ path: `${OUT}/${name}-${THEME}.png` })
const settle = (ms = 500) => page.waitForTimeout(ms)

await page.goto(BASE + '/')
await page.getByLabel('Username').fill('admin')
await page.getByLabel('Password').fill('admin')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL((u) => !u.pathname.startsWith('/signin'), { timeout: 15000 })
await settle(800)
const headers = { Authorization: `Token ${await page.evaluate(() => localStorage.getItem('bramble.token'))}`, 'Content-Type': 'application/json' }
for (const c of (await (await page.request.get(BASE + '/api/children/', { headers })).json()).results) await page.request.delete(`${BASE}/api/children/${c.slug}/`, { headers })
await page.goto(BASE + '/')
await settle(900)
await page.getByLabel('First name').fill('Oscar')
await page.getByLabel('Birth date or due date').fill(key(D(-97)))
await page.getByRole('button', { name: 'Start tracking' }).click()
await page.waitForURL((u) => u.pathname === '/', { timeout: 15000 })
await settle(600)

// ---- linking it
await page.goto(BASE + '/settings')
await settle(800)
await page.getByRole('button', { name: /^Integrations/ }).click()
await settle(500)
const row = page.locator('dialog[open]').last().getByRole('button', { name: /^Calendar/ })
check('Calendar is a row in Integrations', /Google, iPhone or Outlook/.test(await row.innerText()), await row.innerText())
await row.click()
await settle(500)
const sheet = page.locator('dialog[open]').last()
await shot('empty')
const add = sheet.getByRole('button', { name: 'Link this calendar' })
check('nothing to link until a link is pasted', await add.isDisabled())
await sheet.getByRole('radio', { name: 'iPhone' }).or(sheet.getByRole('tab', { name: 'iPhone' })).first().click()
check('the iPhone way says who can read a public calendar', /anyone with the link can read it/.test(await sheet.innerText()))
await shot('iphone')
await sheet.getByLabel('Paste the link').fill(LINK.replace('family', 'nothing'))
await add.click()
await settle(700)
check('a link that does not open says so and links nothing', /no longer opens|Copy its link again/.test(await sheet.getByRole('alert').innerText()))
for (const width of [390, 320]) {
  await page.setViewportSize({ width, height: 844 })
  check(`the sheet fits ${width} wide`, await sheet.evaluate((d) => [...d.querySelectorAll('*')].every((e) => e.getBoundingClientRect().right <= innerWidth + 1)))
}
await page.setViewportSize(devices['iPhone 14'].viewport)
await sheet.getByLabel('Paste the link').fill(LINK)
await sheet.getByRole('button', { name: 'admin', exact: true }).or(sheet.getByRole('group', { name: 'Whose calendar it is' }).getByRole('button').last()).first().click()
await add.click()
await sheet.getByRole('list', { name: 'Linked calendars' }).waitFor()
await settle(400)
check('linked: its own name, whose it is, and when it was read', /Family/.test(await sheet.innerText()) && /Read just now/.test(await sheet.innerText()), await sheet.innerText())
check('the link is not shown again', !(await sheet.innerHTML()).includes('secret'))
await shot('linked')
await sheet.locator('.linked-row').click()
await settle(300)
await shot('linked-open')
check('the row opens on whose it is and the way to stop', (await sheet.getByRole('button', { name: 'Stop reading it' }).count()) === 1)

// ---- on the calendar
await page.goto(BASE + '/calendar')
await settle(1200)
const visit = page.locator('.cal-block', { hasText: 'Dr. Lee' })
const swim = page.locator('.cal-block', { hasText: 'Swimming' })
await page.evaluate(() => { const s = document.querySelector('[data-scroll]'); s.scrollTop = (document.querySelector('[data-col]').offsetHeight / 24) * 9 })
await settle(200)
check('its events stand among the week', (await visit.count()) === 1 && (await swim.count()) === 1 && (await page.locator('.cal-chip', { hasText: 'Grandma visits' }).count()) === 1)
check('the one that names Oscar is in his colour, the other in the colour of whose calendar it is', (await visit.getAttribute('data-tone')) === 'feed' && (await swim.getAttribute('data-tone')) === 'solids', `${await visit.getAttribute('data-tone')} ${await swim.getAttribute('data-tone')}`)
check('they cannot be picked up or pulled', (await page.locator('.is-linked[data-occ], .is-linked [data-grip]').count()) === 0)
await shot('week')
await visit.click()
await settle(500)
const look = page.getByTestId('linked-event')
check('a tap says what, when, where, and where to change it', /Dr\. Lee/.test(await look.innerText()) && /10:10/.test(await look.innerText()) && /12 Main St, Springfield/.test(await look.innerText()) && /From Family\. Change it there/.test(await look.innerText()), await look.innerText())
check('with nothing to save or delete', (await page.locator('dialog[open]').getByRole('button', { name: /save|delete/i }).count()) === 0)
await shot('event')
await page.keyboard.press('Escape')
await settle(400)
await page.getByRole('tab', { name: 'Day', exact: true }).click()
await settle(500)
await page.locator(`.cal-strip [data-day="${key(day)}"]`).click()
await settle(500)
await page.evaluate(() => { const s = document.querySelector('[data-scroll]'); s.scrollTop = (document.querySelector('[data-col]').offsetHeight / 24) * 9 })
await settle(300)
await shot('day')
await page.getByRole('tab', { name: 'Month', exact: true }).click()
await settle(500)
await page.locator(`.cal-cell[data-day="${key(day)}"]`).click()
await settle(300)
check('the month lists them too', /Dr\. Lee/.test(await page.getByTestId('agenda').innerText()))
await shot('month')

// ---- it follows
const sync = () => page.request.post(`${BASE}/bramble/calendar/links/sync`, { headers, data: '{}' })
cal.hour = '16'
await sync()
await page.reload()
await settle(1200)
check('moved in that calendar, it is moved here', /4:10 PM/.test(await page.getByTestId('agenda').innerText().catch(() => '')) || (await (await page.request.get(`${BASE}/bramble/calendar/linked`, { headers })).json()).events.some((e) => e.start.endsWith('T16:10')))
cal.status = 404
await sync()
await page.goto(BASE + '/settings')
await settle(900)
const settings = page.getByRole('button', { name: /^Integrations/ })
check('a link that was shut asks for a person in Settings', /Calendar needs attention/i.test(await settings.innerText()), await settings.innerText())
await settings.click()
await settle(400)
await page.locator('dialog[open]').last().getByRole('button', { name: /^Calendar/ }).click()
await settle(500)
check('and says what to do, keeping what it last read', /Copy its link again/.test(await sheet.innerText()) && (await (await page.request.get(`${BASE}/bramble/calendar/linked`, { headers })).json()).events.length > 2)
await shot('shut')
await sheet.locator('.linked-row').click()
await sheet.getByRole('button', { name: 'Stop reading it' }).click()
await settle(700)
check('taken off, its events go with it', (await (await page.request.get(`${BASE}/bramble/calendar/linked`, { headers })).json()).events.length === 0 && (await add.count()) === 1)
check('no errors on the page', problems.length === 0, problems.join(' | '))

server.close()
await browser.close()
console.log(fails ? `${fails} failed` : 'all ok')
process.exit(fails ? 1 : 0)
