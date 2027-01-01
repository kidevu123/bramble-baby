/**
 * A sheet and the iPhone keyboard: it fits above the keyboard while a field is being typed in, and is full height at every
 * other moment, also when the phone never says that the keyboard has gone. Exits non-zero when a step fails.
 *   node e2e/keyboard.mjs <out-dir> <base-url> [light|dark]
 * Start from a fresh mock stack (the script creates the child).
 */
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const OUT = process.argv[2] ?? './e2e/out/keyboard'
const BASE = process.argv[3] ?? 'http://localhost:5173'
const SCHEME = process.argv[4] === 'dark' ? 'dark' : 'light'
mkdirSync(OUT, { recursive: true })

let fails = 0
const problems = []
const check = (name, cond, detail) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond || detail === undefined ? '' : ` — ${detail}`}`)
  if (!cond) fails += 1
}
const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d }

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const ctx = await browser.newContext({ ...devices['iPhone 14'], viewport: { width: 390, height: 844 }, colorScheme: SCHEME })
await ctx.addInitScript(() => { if (!localStorage.getItem('bramble.prefs')) localStorage.setItem('bramble.prefs', JSON.stringify({ theme: 'system', units: { volume: 'ml', weight: 'lb', length: 'in', temp: 'f' } })) })
// Chromium has no on-screen keyboard: the visible area is a stand-in the checks set, with or without telling the page.
await ctx.addInitScript(() => {
  const vv = Object.assign(new EventTarget(), { height: innerHeight, width: innerWidth, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 })
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv })
  window.setVisible = (height, tell) => {
    vv.height = height
    if (tell) vv.dispatchEvent(new Event('resize'))
  }
})
const page = await ctx.newPage()
page.setDefaultTimeout(6000)
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text().slice(0, 300)}`) })
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/api/profile')) problems.push(`http ${r.status()} ${r.request().method()} ${r.url()}`) })
const settle = (ms = 500) => page.waitForTimeout(ms)
let n = 0
const shot = async (name) => { n += 1; await page.screenshot({ path: `${OUT}/${String(n).padStart(2, '0')}-${name}-${SCHEME}.png` }) }
const sheet = () => page.locator('dialog[open]').last()

// ---- sign in, a child
await page.goto(BASE + '/')
await page.waitForURL(/\/signin/)
await page.getByLabel('Username').fill('admin')
await page.getByLabel('Password').fill('admin')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL((u) => !u.pathname.startsWith('/signin'), { timeout: 15000 })
await settle(1200)
if (page.url().includes('/onboarding')) {
  await page.getByLabel('First name').fill('Oscar')
  await page.getByLabel('Birth date or due date').fill(ymd(daysAgo(21)))
  await page.getByRole('button', { name: 'Start tracking' }).click()
  await page.waitForURL((u) => u.pathname === '/', { timeout: 15000 })
}
await settle(1500)

const FULL = 844
const KEYBOARD = 508 // what is left above it
const visible = (height, tell) => page.evaluate(([h, t]) => window.setVisible(h, t), [height, tell])
const height = () => sheet().evaluate((el) => Math.round(el.getBoundingClientRect().height))
/** One colour in the strip under the sheet, which means that the page behind does not show there. */
const plainBelow = async () => {
  const png = (await page.screenshot({ clip: { x: 0, y: KEYBOARD + 4, width: 390, height: FULL - KEYBOARD - 8 } })).toString('base64')
  return page.evaluate(async (data) => {
    const img = new Image()
    img.src = `data:image/png;base64,${data}`
    await img.decode()
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')
    c.drawImage(img, 0, 0)
    const d = c.getImageData(0, 0, img.width, img.height).data
    for (let i = 4; i < d.length; i += 4) if (Math.abs(d[i] - d[0]) + Math.abs(d[i + 1] - d[1]) + Math.abs(d[i + 2] - d[2]) > 6) return false
    return true
  }, png)
}

// ---- the screenshot: the phone still says "keyboard" when the sheet opens, and never says otherwise
await visible(KEYBOARD, false)
await page.locator('.tile-bottle .tile-main').click()
await settle(700)
await sheet().getByRole('tab', { name: 'Bottle' }).click()
await settle(300)
check('opened with an old measurement, the sheet is full height', (await height()) === FULL, await height())
await shot('opened')

// ---- the keyboard really opens
const amount = sheet().locator('input[inputmode="decimal"]').first()
await visible(FULL, true)
await amount.click()
await visible(KEYBOARD, true)
await settle(300)
check('typing: the sheet fits above the keyboard', (await height()) === KEYBOARD, await height())
const save = await sheet().getByRole('button', { name: 'Save', exact: true }).boundingBox()
check('typing: Save is above the keyboard', save && save.y + save.height <= KEYBOARD, JSON.stringify(save))
check('the page behind does not show under the sheet', await plainBelow())
await shot('typing')

// ---- from one field to the next
await page.evaluate(() => {
  const el = [...document.querySelectorAll('dialog[open]')].pop()
  window.heights = new Set()
  const look = () => { window.heights.add(Math.round(el.getBoundingClientRect().height)); window.looking = requestAnimationFrame(look) }
  look()
})
await sheet().getByRole('button', { name: /Add a note/ }).click()
await sheet().locator('textarea').first().focus()
await settle(400)
await amount.focus()
await settle(400)
const heights = await page.evaluate(() => { cancelAnimationFrame(window.looking); return [...window.heights] })
check('from one field to the next the sheet stays put', heights.length === 1 && heights[0] === KEYBOARD, heights.join(', '))

// ---- the keyboard goes, and the phone does not say so
await amount.fill('60')
await amount.evaluate((el) => el.blur())
await settle(700)
check('keyboard gone without a word: full height again', (await height()) === FULL, await height())
await shot('done')

// ---- Save in one tap while the keyboard is open
await amount.click()
await visible(KEYBOARD, true)
await settle(300)
await sheet().getByRole('button', { name: 'Save', exact: true }).tap()
await settle(1500)
check('Save takes the first tap', (await page.locator('dialog[open]').count()) === 0)

// ---- a phone with a notch and a home bar, a bag picked: the amount being typed is in view, not only Save
await page.addStyleTag({ content: ':root { --safe-t: 59px !important; --safe-b: 34px !important; }' })
await visible(FULL, true)
const NOTCHED = 480
const token = 'mocktoken0000000000000000000000000000000'
const child = (await (await fetch(`${BASE}/api/children/`, { headers: { Authorization: `Token ${token}` } })).json()).results[0].id
await fetch(`${BASE}/bramble/milk`, {
  method: 'POST',
  headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ child, volume_ml: 120, location: 'fridge', pumped_at: new Date(Date.now() - 3600000).toISOString(), client_key: 'keyboard-bag' }),
})
await page.reload()
await page.addStyleTag({ content: ':root { --safe-t: 59px !important; --safe-b: 34px !important; }' })
await settle(1500)
/** What a finger would touch at the middle of `el`, and where it is: a field under Save or under the keys is not in view. */
const inView = (el) =>
  el.evaluate((f, floor) => {
    const r = f.getBoundingClientRect()
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    const all = [r.top + 2, r.bottom - 2].every((y) => f.closest('label').contains(document.elementFromPoint(r.x + r.width / 2, y)))
    return { seen: hit === f && all && r.bottom <= floor, top: Math.round(r.top), bottom: Math.round(r.bottom) }
  }, NOTCHED)
await page.locator('.tile-bottle .tile-main').click()
await settle(700)
await sheet().getByRole('tab', { name: 'Bottle' }).click()
await sheet().getByRole('button', { name: /Use milk from the stash/ }).click()
await settle(500)
await sheet().locator('.bag-row').first().click()
await settle(600)
for (const [name, reach] of [['the amount', () => sheet().locator('input[inputmode="decimal"]').first()], ['the note', () => sheet().locator('textarea').first()]]) {
  if (name === 'the note') await sheet().getByRole('button', { name: /Add a note/ }).click()
  const field = reach()
  await field.evaluate((el) => el.focus({ preventScroll: true }))
  // iOS leaves the sheet where the field is behind Save: as far up as it goes.
  await sheet().locator('.sheet-body').first().evaluate((el) => { el.scrollTop = 0 })
  await visible(NOTCHED, true)
  await settle(300)
  const at = name === 'the note' ? await field.evaluate((f) => { const r = f.getBoundingClientRect(); return { seen: document.elementFromPoint(r.x + 20, r.y + 12) === f, top: r.top } }) : await inView(field)
  check(`typing ${name}: it is in view above Save and the keys`, at.seen, JSON.stringify(at))
  await shot(name === 'the note' ? 'typing-note' : 'typing-amount')
  const foot = await sheet().getByRole('button', { name: 'Save', exact: true }).boundingBox()
  check(`typing ${name}: Save sits on the keys, with no empty strip`, foot && foot.y + foot.height <= NOTCHED && NOTCHED - foot.y - foot.height <= 16, JSON.stringify(foot))
  await visible(FULL, true)
}
// A finger that scrolls while the keyboard is open is left alone.
const amountNow = sheet().locator('input[inputmode="decimal"]').first()
await amountNow.focus()
await visible(NOTCHED, true)
await settle(300)
await sheet().locator('.sheet-body').first().evaluate((el) => { el.scrollTop = 0; window.visualViewport.dispatchEvent(new Event('scroll')) })
await settle(300)
check('scrolled by hand, the sheet stays where it was put', (await sheet().locator('.sheet-body').first().evaluate((el) => el.scrollTop)) === 0)

console.log(`\n${fails} failures, ${problems.length} problems (${SCHEME}); screenshots in ${OUT}`)
for (const p of problems) console.log(p)
await browser.close()
process.exit(fails || problems.length ? 1 : 0)
