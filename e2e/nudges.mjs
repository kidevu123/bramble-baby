/**
 * Settings › Notifications with the data-driven reminders, and the push-tap hand-off into a log sheet,
 * against the mock stack. Saves screenshots and exits non-zero when a step does not behave.
 *
 *   node e2e/mock-babybuddy.mjs 8000 &
 *   BRAMBLE_PORT=8100 BRAMBLE_DB=/tmp/b.db BRAMBLE_VAPID_DIR=/tmp BABYBUDDY_URL=http://127.0.0.1:8000 python3 server/bramble_server.py &
 *   BB_UPSTREAM=http://127.0.0.1:8000 BRAMBLE_UPSTREAM=http://127.0.0.1:8100 npm run dev &
 *   node e2e/nudges.mjs ./e2e/out/nudges http://localhost:5173 light
 */
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const OUT = process.argv[2] ?? './e2e/out/nudges'
const BASE = process.argv[3] ?? 'http://localhost:5173'
const THEME = process.argv[4] === 'dark' ? 'dark' : 'light'
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch()
const ctx = await browser.newContext({ ...devices['iPhone 14'], colorScheme: THEME })
const page = await ctx.newPage()
const problems = []
const checks = []
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text().slice(0, 300)) })
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message))
const shot = (name, opts = {}) => page.screenshot({ path: `${OUT}/${name}-${THEME}.png`, ...opts })
const settle = (ms = 500) => page.waitForTimeout(ms)
const check = (name, ok, detail = '') => { checks.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`) }
const sheet = () => page.locator('dialog[open]')
const hoursAgo = (h) => new Date(Date.now() - h * 3600_000).toISOString()

await page.goto(BASE + '/')
await page.waitForURL(/\/signin/)
await page.getByLabel('Username').fill('admin')
await page.getByLabel('Password').fill('admin')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL((u) => !u.pathname.startsWith('/signin'), { timeout: 15000 })
await settle(800)
const token = await page.evaluate(() => localStorage.getItem('bramble.token'))
const headers = { Authorization: `Token ${token}`, 'Content-Type': 'application/json' }
{
  // Fresh child every run so the plan below is computed from exactly these entries.
  const kids = await (await page.request.get(BASE + '/api/children/', { headers })).json()
  for (const c of kids.results ?? []) await page.request.delete(`${BASE}/api/children/${c.slug}/`, { headers })
  await page.goto(BASE + '/')
  await settle(1000)
}
if (page.url().includes('/onboarding')) {
  await page.getByLabel('First name').fill('Oscar')
  const bd = new Date(); bd.setDate(bd.getDate() - 24)
  await page.getByLabel('Birth date or due date').fill(bd.toISOString().slice(0, 10))
  await page.getByRole('button', { name: 'Start tracking' }).click()
  await page.waitForURL((u) => u.pathname === '/', { timeout: 15000 })
}
await settle(1200)
const child = (await (await page.request.get(BASE + '/api/children/', { headers })).json()).results[0]
// What the household logged: three bottles about three hours apart, two pumps, three diapers, one sleep.
for (const h of [8.8, 5.9, 2.9]) await page.request.post(BASE + '/api/feedings/', { headers, data: { child: child.id, start: hoursAgo(h), end: hoursAgo(h - 0.25), type: 'breast milk', method: 'bottle', amount: 60 } })
for (const h of [6, 3]) await page.request.post(BASE + '/api/pumping/', { headers, data: { child: child.id, start: hoursAgo(h), end: hoursAgo(h - 0.3), amount: 45 } })
for (const [h, wet] of [[9, true], [5, true], [1.5, false]]) await page.request.post(BASE + '/api/changes/', { headers, data: { child: child.id, time: hoursAgo(h), wet, solid: !wet, color: '', amount: null } })
await page.request.post(BASE + '/api/sleep/', { headers, data: { child: child.id, start: hoursAgo(7), end: hoursAgo(5.5), nap: true } })
// A registered phone, so the server plans something (it never plans for nobody).
await page.request.post(BASE + '/bramble/push/subscribe', { headers, data: { subscription: { endpoint: 'https://push.example/probe', keys: { p256dh: 'k', auth: 'a' } }, child: child.id } })

// ---- Settings › Notifications
await page.goto(BASE + '/settings')
await settle(900)
const row = page.getByRole('button', { name: /Notifications/ })
check('Settings has the Notifications row', (await row.count()) === 1, (await row.innerText()).replace(/\n/g, ' · '))
await row.click()
await settle(1500)
const nudges = sheet().getByTestId('nudge-settings')
check('the sheet shows the grouped reminders', (await nudges.count()) === 1)
const text = (await nudges.innerText()).replace(/\n/g, ' · ')
for (const title of ['Feeding due', 'Pump due', 'Milk expiring', 'No wet diaper', 'Evening summary', 'Weight from the Hatch', 'Pumping down', 'When the other person logs', 'Quiet hours']) check(`row: ${title}`, text.toLowerCase().includes(title.toLowerCase()))
check('feeding plan is computed from the logged bottles', /Next: .*Every 2 h 5\d min lately, from 3 feeds|Quiet hours · Every 2 h 5\d min lately/.test(text), text.match(/Feeding due[^·]*·[^·]*·?[^·]*/)?.[0])
check('pump plan names the cadence and the target', /Every 3 h lately, from 2 sessions · to every phone/.test(text), text.match(/Pump due[^·]*·[^·]*/)?.[0])
check('diaper check names its threshold', /After 6 h without one · ignores quiet hours/.test(text))
check('summary names its time', /Every day at 8:00 PM/.test(text))
check('quiet hours default 10 PM to 7 AM', /between 10:00 PM and 7:00 AM/.test(text))
check('switches are real switches', (await nudges.getByRole('switch').count()) === 10)
// What to expect: the app handed the companion the guide's coming weeks when it opened; the row names the next one.
check('What to expect is on, and names the next week it will send', (await nudges.getByRole('switch', { name: 'What to expect' }).getAttribute('aria-checked')) === 'true' && /What to expect.*The morning each new week of age begins \(later each month\), at 9:00 AM · next: \w+ is \d+ weeks? old on \w{3} \d+/.test(text), text.match(/What to expect[^W]{0,200}/)?.[0])
const guideRows = await (await page.request.get(`${BASE}/bramble/nudges/${child.id}`, { headers })).json()
check('… and the plan came from the guide, not the server', /next: /.test(guideRows.next.guide?.note ?? ''), JSON.stringify(guideRows.next.guide))
// How each reminder decides waits behind one disclosure, so the switches and their plans come first.
const how = nudges.locator('details', { hasText: 'How each one works' })
check('the explanations are folded away by default', (await how.count()) === 1 && !(await how.evaluate((d) => d.open)) && !/One push per gap/.test(text))
await how.locator('summary').click()
await settle(300)
const howText = (await how.innerText()).replace(/\n/g, ' · ')
check('opening it explains each reminder', /One push per gap/.test(howText) && /Comes through in quiet hours/.test(howText) && /Never to the phone that logged it/.test(howText), howText.slice(0, 200))
await how.locator('summary').click()
check('pings between caregivers are off by default', (await nudges.getByRole('switch', { name: 'When the other person logs' }).getAttribute('aria-checked')) === 'false')
check('the supply watch says what it is waiting for', /Watching the last 3 days against the 11 before · 0 of 11 days logged so far, needs 5/.test(text), text.match(/Pumping down[^·]*·[^·]*/)?.[0])
await shot('01-notifications-sheet')
await nudges.getByTestId('nudge-status').scrollIntoViewIfNeeded()
await settle(400)
await shot('02-notifications-sheet-quiet-hours')
await nudges.getByRole('switch', { name: 'Feeding due' }).scrollIntoViewIfNeeded()
await settle(300)

// Toggle a nudge off: the server confirms, the plan line says Off.
await nudges.getByRole('switch', { name: 'Feeding due' }).click()
await settle(900)
check('feeding switch turns off', (await nudges.getByRole('switch', { name: 'Feeding due' }).getAttribute('aria-checked')) === 'false')
const status = await (await page.request.get(`${BASE}/bramble/nudges/${child.id}`, { headers })).json()
check('the server stored the switch', status.settings.feed === false && status.settings.units?.volume, JSON.stringify(status.settings))
check('no feeding reminder is planned while off', status.next.feed?.note === 'Off', JSON.stringify(status.next.feed))
// Pings between caregivers: on, the server says who else there is to tell (one phone in this stack: nobody).
await nudges.getByRole('switch', { name: 'When the other person logs' }).click()
await settle(900)
const statusPings = await (await page.request.get(`${BASE}/bramble/nudges/${child.id}`, { headers })).json()
check('the pings switch reaches the server and the plan says there is nobody else to tell', statusPings.settings.activity === true && /Only one phone has notifications on/.test(statusPings.next.activity?.note ?? ''), JSON.stringify(statusPings.next.activity))
// Pump cadence override.
await nudges.getByRole('tab', { name: '3 h' }).click()
await settle(900)
const status2 = await (await page.request.get(`${BASE}/bramble/nudges/${child.id}`, { headers })).json()
check('pump cadence override reaches the server', status2.settings.pumpEveryMinutes === 180, String(status2.settings.pumpEveryMinutes))
check('the pump plan now says it is set in Settings', /set in Settings/.test(status2.next.pump?.note ?? ''), status2.next.pump?.note)
await shot('03-notifications-sheet-changed')
await nudges.getByRole('switch', { name: 'Feeding due' }).click()
await settle(600)

// Four premade bottles made together, each with its two expiry reminders at the same minute: the Inbox shows them as
// one row a kind, not eight.
// Pumped 77 hours ago in the fridge (4 days): expiring soon in 7 hours, expired in 19, both inside the Inbox's next day.
const pumpedAt = new Date(Date.now() - 77 * 3600_000).toISOString()
const bagIds = []
for (let i = 0; i < 4; i++) bagIds.push((await (await page.request.post(`${BASE}/bramble/milk`, { headers, data: { child: child.id, pumped_at: pumpedAt, volume_ml: 71, client_key: `probe-bag-${i}-${Date.now()}` } })).json()).id)
const made = await page.request.post(`${BASE}/bramble/milk/bottles`, { headers, data: { child: child.id, bottles: bagIds.map((bag, i) => ({ spot: i + 2, takes: [{ bag, amount_ml: 71 }], client_key: `probe-bottle-${i}-${Date.now()}` })) } })
check('four premade bottles are made for the Inbox check', made.ok(), `${made.status()} ${(await made.text()).slice(0, 160)}`)
// A freezer bag (its use-by dates are months out) and the nap window's two alerts, as the app plans them.
await page.request.post(`${BASE}/bramble/milk`, { headers, data: { child: child.id, pumped_at: new Date(Date.now() - 3600_000).toISOString(), volume_ml: 120, location: 'freezer', client_key: `probe-freezer-${Date.now()}` } })
const napItems = [
  { tag: 'nap:near', at: new Date(Date.now() + 25 * 60_000).toISOString(), title: 'Nap window soon · 4:19 AM', body: 'Coming up.' },
  { tag: 'nap:now', at: new Date(Date.now() + 40 * 60_000).toISOString(), title: 'Nap window now · 4:19 AM', body: 'Now.' },
]
const planNap = () => page.request.post(`${BASE}/bramble/push/schedule`, { headers, data: { child: child.id, items: napItems } })
await planNap()
const planned = () => sheet().getByTestId('inbox-planned').locator('.inbox-row')
// The Inbox: what is due in the next day, each row with a remove, the later ones as one line, and Clear.
await page.goto(BASE + '/')
await settle(900)
await page.getByRole('button', { name: /inbox|notifications/i }).first().click()
await settle(900)
const inbox = (await sheet().innerText()).replace(/\n/g, ' · ')
// Inside the stack's quiet hours (10 PM to 7 AM UTC) the feed, pump and summary nudges are held back, so none is listed.
const quietNow = new Date().getUTCHours() >= 22 || new Date().getUTCHours() < 7
check('inbox shows the planned nudges', quietNow || /Next pump due|Next feed due|Evening summary/.test(inbox), quietNow ? 'quiet hours: none planned' : inbox.slice(0, 200))
const milkRows = await planned().filter({ hasText: 'premade bottles' }).allInnerTexts()
check('bottles made together are one row that says when to use them by, with its two reminders under it', milkRows.length === 1 && /^Use milk by \d+:\d\d [AP]M (today|tomorrow) Premade bottles 2, 3, 4 and 5 · 71 mL \(2\.4 oz\) each Reminders? /.test(milkRows[0].replace(/\s+/g, ' ')), milkRows.join(' | ').replace(/\n/g, ' '))
check('nothing planned reads as if it had already happened', !/expired|expiring|too long|no wet diaper|about now|window now/i.test(await sheet().getByTestId('inbox-planned').innerText()))
await shot('04-inbox')
const rowCount = () => planned().count()
const upcomingRows = await rowCount()
check('the badge on Home counts the rows listed, not every note planned', Number((await page.locator('.topbar-badge').innerText().catch(() => '0')).trim()) === upcomingRows, await page.locator('.topbar-badge').innerText().catch(() => 'none'))
check('every planned row has a remove button', upcomingRows >= 3 && (await sheet().getByTestId('inbox-planned').getByRole('button', { name: /^Remove: / }).count()) === upcomingRows, `${upcomingRows} rows`)
const milkLine = (await sheet().getByTestId('inbox-milk').innerText().catch(() => '')).trim()
check('milk that keeps for months is one line, not rows', /^One bag or bottle keeps longer; the next milk reminder is on .+\. Every date is on the Stash tab\.$/.test(milkLine) && !/120 mL/.test(await sheet().getByTestId('inbox-planned').innerText()), milkLine)
// The app plans the nap alerts again (every launch): same moments, new ids. The list on screen still holds the old
// ids, which is what left the trash dead on the phone; the row is found by what it is.
await planNap()
await sheet().getByRole('button', { name: 'Remove: Before the nap window · 4:19 AM' }).click()
await settle(900)
check('the trash on a nap alert planned again since the list was read removes it', (await sheet().getByText('Before the nap window').count()) === 0 && (await sheet().getByText(/^Nap window · /).count()) === 1 && (await sheet().locator('.log-error').count()) === 0)
await planNap()
await sheet().getByLabel('Close').click()
await settle(300)
await page.getByRole('button', { name: /inbox|notifications/i }).first().click()
await settle(900)
check('planned once more, it stays off the list', (await sheet().getByText('Before the nap window').count()) === 0 && (await sheet().getByText(/^Nap window · /).count()) === 1)
// Clear asks once, says what will not be sent, and Keep them changes nothing.
const before = await rowCount()
await sheet().getByTestId('inbox-clear').click()
const question = (await sheet().getByTestId('inbox-confirm').innerText()).replace(/\n/g, ' ')
check('Clear asks first and says where the milk dates stay', /^Take these \d+ off the list\? Their notifications will not be sent\. The Stash tab still shows when milk runs out\. New ones are planned as usual\./.test(question), question.slice(0, 200))
await shot('04b-inbox-clear')
await sheet().getByRole('button', { name: 'Keep them' }).click()
check('Keep them keeps them', (await rowCount()) === before && (await sheet().getByTestId('inbox-confirm').count()) === 0)
await sheet().getByTestId('inbox-clear').click()
await sheet().getByRole('button', { name: 'Take them off' }).click()
await settle(1000)
const cleared = (await sheet().getByTestId('inbox-planned').innerText()).replace(/\n/g, ' · ')
check('Take them off empties the next day and leaves the later milk', (await rowCount()) === 0 && /Nothing planned\./.test(cleared) && /One bag or bottle keeps longer/.test(cleared) && (await sheet().getByTestId('inbox-clear').count()) === 0, cleared.slice(0, 200))
const left = (await (await page.request.get(`${BASE}/bramble/reminders?child=${child.id}`, { headers })).json()).filter((r) => !r.sent)
check('on the server only the two later ones are still planned, and none is listed as sent', left.length === 2 && left.every((r) => /120 mL/.test(r.title)), left.map((r) => r.title).join(' | ').slice(0, 200))
await planNap()
// Something else later (a hand-made reminder in three days) is a tap away.
await page.request.post(`${BASE}/bramble/reminders`, { headers, data: { child: child.id, at: new Date(Date.now() + 3 * 86400_000).toISOString(), title: 'Pick up vitamin D', body: '', tag: 'reminder:medicine' } })
await sheet().getByLabel('Close').click()
await settle(300)
await page.getByRole('button', { name: /inbox|notifications/i }).first().click()
await settle(900)
check('what else is later is a tap away', (await rowCount()) === 0 && (await sheet().getByTestId('inbox-more').innerText()).trim() === '1 later · Show')
await sheet().getByTestId('inbox-more').click()
await settle(400)
check('Show lists it, with its remove', (await rowCount()) === 1 && /Pick up vitamin D/.test(await planned().first().innerText()) && (await sheet().getByText(/Nap window/).count()) === 0)
await shot('04c-inbox-cleared')
await sheet().getByLabel('Close').click()
await settle(400)

// ---- Push tap hand-off: the service worker opens /?log=bottle; the app strips it and opens the bottle sheet.
await page.goto(BASE + '/?log=bottle')
await settle(1500)
check('the address is cleaned at once', new URL(page.url()).search === '', page.url())
const title = await sheet().locator('h2, .sheet-title').first().innerText().catch(() => '')
check('the bottle sheet is open', /feeding|bottle/i.test(title), title)
await shot('05-push-tap-bottle')
await page.reload()
await settle(1200)
check('a reload does not reopen it', (await sheet().count()) === 0)
await page.goto(BASE + '/?log=pumping')
await settle(1500)
check('pumping opens the pumping sheet', /pumping/i.test(await sheet().locator('h2, .sheet-title').first().innerText().catch(() => '')))
await page.goto(BASE + '/?log=nothing')
await settle(1200)
check('an unknown kind just lands on Home', new URL(page.url()).search === '' && (await sheet().count()) === 0)

const failed = checks.filter((c) => !c.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed (${THEME})`)
if (problems.length) console.log('PROBLEMS:\n' + [...new Set(problems)].join('\n'))
await browser.close()
process.exit(failed.length || problems.length ? 1 : 0)
