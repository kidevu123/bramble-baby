/**
 * Logging by voice: switched on in Settings › Integrations › Voice, the copied address used the way an assistant does
 * (MCP over one POST), and what was said on the timeline as "Voice".
 *   node e2e/voice.mjs OUTDIR WEB [light|dark]   on a fresh stack (docs/DEVELOPMENT.md)
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const [OUT = './e2e/out/voice', BASE = 'http://localhost:5173', SCHEME = 'light'] = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
let failures = 0
const check = (name, ok, got = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` — ${got}`}`)
  if (!ok) failures++
}
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: SCHEME, isMobile: true, hasTouch: true, permissions: ['clipboard-read', 'clipboard-write'] })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(`${BASE}/signin`)
await page.getByLabel('Username').fill('admin')
await page.getByLabel('Password').fill('admin')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL((u) => !u.pathname.startsWith('/signin'), { timeout: 15000 })
await page.waitForTimeout(1200)
if (page.url().includes('/onboarding')) {
  await page.getByLabel('First name').fill('Ada')
  await page.getByLabel('Birth date or due date').fill(new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10))
  await page.getByRole('button', { name: 'Start tracking' }).click()
  await page.waitForURL((u) => u.pathname === '/', { timeout: 15000 })
}
await page.waitForTimeout(1500) // the household's units are recorded on the first Home

const open = async () => {
  await page.goto(`${BASE}/settings`)
  await page.getByRole('button', { name: /^Integrations/ }).click()
  await page.locator('dialog[open]').last().getByRole('button', { name: /^Voice/ }).click()
  await page.locator('[data-voice-view]').waitFor()
}
const sheet = page.locator('dialog[open]:has(> .sheet-body > .conn-sheet)')
const view = (v) => page.waitForSelector(`[data-voice-view="${v}"]`, { timeout: 8000 })
await open()
await view('off')
check('off until somebody switches it on, with what can be said', /Log a bottle by saying so/.test(await sheet.innerText()) && (await sheet.locator('.voice-lines li').count()) === 5)
await page.waitForTimeout(400)
await page.screenshot({ path: `${OUT}/off-${SCHEME}.png` })
await sheet.getByRole('button', { name: 'Switch on' }).click()
await view('on')
await sheet.getByRole('button', { name: 'Copy address' }).click()
await sheet.getByRole('button', { name: 'Copied' }).waitFor()
const address = await page.evaluate(() => navigator.clipboard.readText())
check('the address is this Bramble’s, with a key in it', new RegExp(`^${BASE}/bramble/assistant/[\\w-]{30,}$`).test(address), address.replace(/[\w-]{30,}$/, '…'))
check('the lasting sign-in is not in it', !address.includes(await page.evaluate(() => localStorage.getItem('bramble.token'))))
await page.screenshot({ path: `${OUT}/on-${SCHEME}.png` })
for (const width of [390, 320]) {
  await page.setViewportSize({ width, height: 844 })
  check(`the sheet fits ${width} wide`, await sheet.evaluate((d) => [...d.querySelectorAll('*')].every((e) => e.getBoundingClientRect().right <= innerWidth + 1)))
}
await page.screenshot({ path: `${OUT}/on-320-${SCHEME}.png` })
await page.setViewportSize({ width: 390, height: 844 })

const say = async (tool, args = {}) => {
  const res = await fetch(address, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: `bramble_${tool}`, arguments: args } }) })
  return res.ok ? (await res.json()).result.content[0].text : `HTTP ${res.status}`
}
const asked = await say('log_bottle', { amount: 90, unit: 'ml' })
check('it asks which milk when it cannot know', /Nothing is saved yet/.test(asked), asked)
const saved = await say('log_bottle', { amount: 90, unit: 'ml', milk: 'formula' })
check('a bottle is saved and said back', /Saved: (90 mL|3\.0 oz) of formula, at \d+:\d\d [AP]M/.test(saved), saved)
check('a diaper too', /Saved: a wet diaper/.test(await say('log_diaper', { what: 'wet' })))
await page.waitForFunction(() => /Last heard/.test(document.querySelector('.conn-band-line')?.textContent ?? ''), null, { timeout: 9000 }).then(() => check('the sheet shows it was heard', true), () => check('the sheet shows it was heard', false))
await page.goto(`${BASE}/`)
const rows = page.locator('.tl-row')
await rows.filter({ hasText: 'Voice' }).nth(1).waitFor({ timeout: 10000 })
const text = await rows.allInnerTexts()
check('both are on the timeline, by Voice', text.some((t) => /Bottle/.test(t) && /Voice/.test(t)) && text.some((t) => /Diaper/i.test(t) && /Voice/.test(t)), text.join(' | '))
await rows.first().scrollIntoViewIfNeeded()
await page.screenshot({ path: `${OUT}/home-${SCHEME}.png` })
check('undo takes the last one back', /Taken back: a wet diaper/.test(await say('undo')))
await page.reload()
await rows.filter({ hasText: 'Voice' }).first().waitFor({ timeout: 10000 })
check('and only that one', (await rows.filter({ hasText: 'Voice' }).count()) === 1)

await open()
await view('on')
await sheet.getByRole('button', { name: 'Switch off' }).click()
await sheet.locator('.conn-confirm').getByRole('button', { name: 'Switch off' }).click()
await view('off')
check('switched off, the address is dead', (await say('latest')) === 'HTTP 404')
check('no page errors', errors.length === 0, errors.join(' | '))
console.log(failures ? `${failures} failures` : 'all good')
await browser.close()
process.exit(failures ? 1 : 0)
