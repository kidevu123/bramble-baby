/**
 * The iPhone Home Screen widget (widget/bramble-widget.js, for the app Scriptable), run for real against the mock stack
 * with a stand-in for Scriptable (its drawings come out as SVG): signing in with the code Settings copies, the last feed, diaper and pump, the premade
 * bottles and their deadline, the server out of reach, a refused token, and that it never writes or sends the token
 * anywhere but to Bramble. The stand-in draws an approximation (iOS lays the real one out), good for a look only.
 *   MOCK_BB=http://127.0.0.1:<bb-port> node e2e/widget.mjs <out-dir> <base-url> [light|dark]
 * Start from a fresh mock stack.
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright'

const OUT = process.argv[2] ?? './e2e/out/widget'
const BASE = process.argv[3] ?? 'http://localhost:5173'
const SCHEME = process.argv[4] === 'dark' ? 'dark' : 'light'
const BB = process.env.MOCK_BB ?? 'http://127.0.0.1:8000'
if (![BASE, BB].every((u) => ['localhost', '127.0.0.1'].includes(new URL(u).hostname))) {
  console.error('Refusing to run against a non-local stack: this probe writes entries.')
  process.exit(2)
}
mkdirSync(OUT, { recursive: true })
const SOURCE = readFileSync(new URL('../widget/bramble-widget.js', import.meta.url), 'utf8')
const HOST = 'https://bramble.test' // what the script is told; the stand-in sends it to the local stack
const MIN = 60_000
let fails = 0
const check = (name, cond, detail) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} [${SCHEME}] ${name}${cond || detail === undefined ? '' : ` — ${detail}`}`)
  if (!cond) fails += 1
}

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: SCHEME, permissions: ['clipboard-read', 'clipboard-write'] })).newPage()
// The widget signs in over https only, so the app is opened at HOST too, answered by the local stack.
await page.route(`${HOST}/**`, async (route) => route.fulfill({ response: await route.fetch({ url: route.request().url().replace(HOST, BASE) }) }))

// ---- a stand-in for Scriptable: only what the script uses, with the names of @types/scriptable-ios
const phone = { keychain: new Map(), files: new Map(), requests: [], offline: false, stumbles: null, width: 390, script: '', iCloud: false, serves: null }
class Color { constructor(hex, alpha = 1) { this.hex = hex; this.alpha = alpha } static dynamic(l, d) { return SCHEME === 'dark' ? d : l } }
const Size = class { constructor(width, height) { Object.assign(this, { width, height }) } }
const Point = class { constructor(x, y) { Object.assign(this, { x, y }) } }
const Rect = class { constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }) } }
class Path {
  constructor() { this.d = '' }
  move(p) { this.d += `M${p.x} ${p.y}` }
  addLine(p) { this.d += `L${p.x} ${p.y}` }
  addQuadCurve(p, c) { this.d += `Q${c.x} ${c.y} ${p.x} ${p.y}` }
  closeSubpath() { this.d += 'Z' }
  addEllipse(r) { const a = r.width / 2; const b = r.height / 2; this.d += `M${r.x} ${r.y + b}a${a} ${b} 0 1 0 ${r.width} 0a${a} ${b} 0 1 0 ${-r.width} 0Z` }
  addRoundedRect(r, w) { const q = Math.min(w, r.width / 2, r.height / 2); this.d += `M${r.x + q} ${r.y}h${r.width - 2 * q}q${q} 0 ${q} ${q}v${r.height - 2 * q}q0 ${q} ${-q} ${q}h${2 * q - r.width}q${-q} 0 ${-q} ${-q}v${2 * q - r.height}q0 ${-q} ${q} ${-q}Z` }
}
class DrawContext {
  constructor() { this.out = [] }
  addPath(p) { if (/NaN|undefined/.test(p.d)) throw new Error(`a drawing with no number in it: ${p.d}`); this.path = p }
  setFillColor(c) { this.fill = c } setStrokeColor(c) { this.stroke = c } setLineWidth(w) { this.width = w }
  setFont(f) { this.font = f } setTextColor(c) { this.ink = c } setTextAlignedCenter() {}
  fillPath() { this.out.push(`<path d="${this.path.d}" fill="${this.fill.hex}" fill-opacity="${this.fill.alpha}"/>`); this.path = null }
  strokePath() { this.out.push(`<path d="${this.path.d}" fill="none" stroke="${this.stroke.hex}" stroke-opacity="${this.stroke.alpha}" stroke-width="${this.width}"/>`); this.path = null }
  drawTextInRect(t, r) { this.out.push(`<text x="${r.x + r.width / 2}" y="${r.y + this.font.size}" text-anchor="middle" font-size="${this.font.size}" font-weight="800" fill="${this.ink.hex}">${t}</text>`) }
  getImage() { if (this.opaque !== false) throw new Error('an opaque picture'); return { svg: this.out.join(''), size: this.size } }
}
class LinearGradient {}
const Font = { boldRoundedSystemFont: (size) => ({ size, weight: 800 }), boldSystemFont: (size) => ({ size, weight: 800 }), mediumRoundedSystemFont: (size) => ({ size, weight: 500 }) }
class Stack {
  constructor(type = 'stack') { Object.assign(this, { type, kids: [], dir: 'row', pad: [0, 0, 0, 0] }) }
  put(kid) { this.kids.push(kid); return kid }
  addText(text) { return this.put({ type: 'text', text: String(text), centerAlignText() {} }) }
  addDate(date) { return this.put({ type: 'date', date, applyRelativeStyle() { this.style = 'relative' }, applyTimerStyle() { this.style = 'timer' }, centerAlignText() { this.middle = true } }) }
  addImage(image) { return this.put({ type: 'image', image }) }
  addSpacer(length) { return this.put({ type: 'spacer', length }) }
  addStack() { return this.put(new Stack()) }
  setPadding(...pad) { this.pad = pad }
  layoutVertically() { this.dir = 'column' }
  centerAlignContent() { this.center = true }
}
class ListWidget extends Stack {
  constructor() { super('widget'); this.dir = 'column'; this.pad = [16, 16, 16, 16] }
  async presentSmall() { phone.shown = ['small', this] }
  async presentMedium() { phone.shown = ['medium', this] }
  async presentLarge() { phone.shown = ['large', this] }
}
class Request {
  constructor(url) { this.url = url; this.method = 'GET' }
  async load() { const text = await this.loadString(); return { toRawString: () => text } }
  async loadString() {
    phone.requests.push({ url: this.url, method: this.method, auth: this.headers?.Authorization, stopsRedirects: this.onRedirect?.({}) === null })
    const stumble = phone.stumbles?.(this.url)
    if (stumble === 'lost') throw new Error('The network connection was lost.')
    if (stumble) { this.response = { statusCode: stumble }; return '<html>nginx</html>' }
    if (phone.offline) throw new Error('The Internet connection appears to be offline.')
    if (!this.url.startsWith(`${HOST}/`)) throw new Error(`a request left for ${this.url}`)
    if (phone.serves && this.url === `${HOST}/widget.js`) { this.response = { statusCode: phone.serves.status ?? 200 }; return phone.serves.text }
    const r = await fetch(this.url.replace(HOST, BASE), { method: this.method, headers: this.headers, body: this.body })
    this.response = { statusCode: r.status }
    return r.text()
  }
}
// Apple's symbols cannot be drawn here: the app's own drawing of the same thing stands in for each (StickerArt.tsx), for a look only.
const SYMBOL_ART = (() => {
  const art = readFileSync(new URL('../src/features/calendar/StickerArt.tsx', import.meta.url), 'utf8')
  const list = /const SYMBOLS = \{([^}]*)\}/.exec(SOURCE)[1]
  return Object.fromEntries([...list.matchAll(/(\w+): '([^']+)'/g)].map(([, id, name]) => {
    const jsx = new RegExp(`\\n  ${id}: (?:\\(([\\s\\S]*?)\\n  \\)|(<path[^\\n]*))`).exec(art)
    return [name, (jsx?.[1] ?? jsx?.[2] ?? '').replace(/<\/?>/g, '').replace(/\{\.\.\.F\}/g, 'fill="currentColor" stroke="none"').replace(/,\s*$/, '')]
  }))
})()
const FILE = '/scripts/Bramble.js' // the script's own file, kept in iCloud or on the phone as Scriptable is set
const files = (iCloud) => {
  const own = (p) => { if (p === FILE && iCloud !== phone.iCloud) throw new Error('the script is not in this place'); return p === FILE }
  return {
    libraryDirectory: () => '/lib', joinPath: (a, b) => `${a}/${b}`, fileExists: (p) => own(p) || phone.files.has(p), isFileStoredIniCloud: (p) => p === FILE && phone.iCloud,
    readString: (p) => (own(p) ? phone.script : phone.files.get(p)), writeString: (p, t) => { if (own(p)) phone.script = t; else phone.files.set(p, t) }, remove: (p) => void phone.files.delete(p),
  }
}
const run = async ({ family = null, answers = [], source = SOURCE, param = null }) => {
  phone.script = source
  phone.alerts = []
  phone.pauses = []
  phone.shown = null
  phone.widget = null
  class Alert {
    constructor() { this.actions = []; this.fields = [] }
    addAction(t) { this.actions.push(t) }
    addCancelAction(t) { this.cancel = t }
    addTextField(placeholder, text) { this.fields.push(text ?? '') }
    textFieldValue(i) { return this.fields[i] }
    async present() {
      phone.alerts.push({ title: this.title, message: this.message, actions: this.actions })
      if (this.actions.join() === 'OK') return 0
      const a = answers.shift()
      if (a && typeof a === 'object') { this.fields[0] = a.type ?? this.fields[0]; return 0 }
      const i = this.actions.indexOf(a)
      if (a !== undefined && i < 0) throw new Error(`no "${a}" in ${this.actions}`)
      return i
    }
  }
  const env = {
    Color, Size, Point, Rect, Path, DrawContext, LinearGradient, Font, ListWidget, Request, Alert,
    Keychain: { contains: (k) => phone.keychain.has(k), get: (k) => phone.keychain.get(k), set: (k, v) => void phone.keychain.set(k, v), remove: (k) => void phone.keychain.delete(k) },
    FileManager: { local: () => files(false), iCloud: () => files(true) },
    module: { filename: FILE },
    args: { widgetParameter: param },
    Timer: { schedule: (ms, repeats, fire) => { phone.pauses.push(ms); const t = setTimeout(fire, ms / 100); return { invalidate: () => clearTimeout(t) } } },
    SFSymbol: { named: (name) => { const s = { applyFont(f) { s.image.size = new Size(f.size, f.size) }, image: { symbol: name, svg: SYMBOL_ART[name] ?? '', size: new Size(24, 24) } }; return s } },
    DateFormatter: class { useNoDateStyle() {} useShortTimeStyle() {} string(d) { return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) } },
    Device: { screenSize: () => new Size(phone.width, 844) },
    config: { runsInWidget: Boolean(family) && !family.startsWith('accessory'), runsInAccessoryWidget: Boolean(family?.startsWith('accessory')), widgetFamily: family },
    Script: { setWidget: (w) => { phone.widget = w }, complete() {} },
  }
  const AsyncFunction = (async () => {}).constructor
  await new AsyncFunction(...Object.keys(env), source)(...Object.values(env))
  return phone.widget ?? phone.shown?.[1] ?? null
}

// ---- reading and drawing what came out
const ticks = (d) => { const s = Math.floor((Date.now() - d) / 1000); const two = (v) => String(v).padStart(2, '0'); return `${s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${two(s % 60)}` }
const flat = (n) => (n.type === 'text' ? [n.text] : n.type === 'date' ? [ticks(n.date)] : (n.kids ?? []).flatMap(flat))
const words = (n) => flat(n).join(' ').replace(/\s+/g, ' ').trim()
const all = (n, test) => [...(test(n) ? [n] : []), ...(n.kids ?? []).flatMap((k) => all(k, test))]
// `clear`: as the Clear look shows it (Apple, "Optimizing your widget for accented rendering mode and Liquid Glass"): the ground is gone, all is white, how see-through it is stays.
let clear = false
const css = (c) => (c ? `color-mix(in srgb, ${clear ? '#fff' : c.hex} ${c.alpha * 100}%, transparent)` : 'inherit')
const ground = (n) => {
  if (n.type === 'widget') return clear ? 'background:#ffffff2e;backdrop-filter:blur(14px);box-shadow:inset 0 0 1px 1px #fff8;' : `background:${css(n.backgroundColor)};`
  const g = n.backgroundGradient
  return `${g ? `background:linear-gradient(135deg,${g.colors.map((c, i) => `${css(c)} ${g.locations[i] * 100}%`).join()});` : ''}${n.borderWidth ? `box-shadow:inset 0 0 0 ${n.borderWidth}px ${css(n.borderColor)};` : ''}`
}
// As SwiftUI does it: only what holds an open spacer grows, everything else keeps its own width.
const grows = (n) => !n.size?.width && Boolean(n.kids?.some((k) => (n.dir === 'row' && k.type === 'spacer' && !k.length) || grows(k)))
const html = (n, parent = null) => {
  if (n.type === 'spacer') return `<i style="flex:${n.length ? `0 0 ${n.length}px` : '1 1 0'}"></i>`
  if (n.type === 'text' || n.type === 'date') return `<span style="font-size:${n.font.size}px;font-weight:${n.font.weight};color:${css(n.textColor)};${n.shadowColor ? `text-shadow:0 0 ${n.shadowRadius}px ${css(n.shadowColor)}` : ''};white-space:${n.lineLimit ? 'pre' : 'normal'};line-height:1.2">${flat(n)[0]}</span>`
  if (n.type === 'image' && n.image.symbol) return `<svg style="flex:none;color:${css(n.tintColor)}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="${n.imageSize.width}" height="${n.imageSize.height}" viewBox="0 0 24 24">${n.image.svg}</svg>`
  if (n.type === 'image') return `<svg style="flex:none" width="${n.imageSize.width}" height="${n.imageSize.height}" viewBox="0 0 ${n.image.size.width} ${n.image.size.height}">${clear ? n.image.svg.replace(/#[0-9a-f]{6}/g, '#ffffff') : n.image.svg}</svg>`
  const [t, r, b, l] = n.pad
  return `<div style="display:flex;flex:${grows(n) && parent?.dir === 'row' ? '1 1 auto' : 'none'};${parent?.dir === 'column' ? `align-self:${grows(n) ? 'stretch' : 'flex-start'};` : ''}box-sizing:border-box;flex-direction:${n.dir};${n.center ? 'align-items:center;' : ''}gap:${n.spacing ?? 0}px;padding:${t}px ${r}px ${b}px ${l}px;${ground(n)}border-radius:${n.cornerRadius ?? 0}px;${n.size?.width ? `width:${n.size.width}px;` : ''}${n.size?.height ? `height:${n.size.height}px;` : ''}${n.type === 'widget' ? 'width:100%;height:100%;border-radius:22px' : ''}">${n.kids.map((k) => html(k, n)).join('')}</div>`
}
// The sizes iOS gives a widget on a phone this wide.
const SIZES = { 375: { small: [148, 148], medium: [321, 148], large: [321, 324] }, 390: { small: [158, 158], medium: [338, 158], large: [338, 354] }, 402: { small: [164, 164], medium: [349, 164], large: [349, 367] }, // 402: measured on a phone
  430: { small: [170, 170], medium: [364, 170], large: [364, 382] } }
const board = await (await browser.newContext({ viewport: { width: 460, height: 440 }, deviceScaleFactor: 2 })).newPage()
// The Lock Screen: one colour on the wallpaper, in the sizes iOS gives the rectangle and the circle on a small phone.
const drawLock = async (name, widget, [w, h]) => {
  await board.setContent(`<body style="margin:24px;background:#b39c86;font-family:Nunito,ui-rounded,system-ui"><div id="w" style="width:${w}px;height:${h}px;${w === h ? 'border-radius:50%;background:#0003;overflow:hidden' : ''}">${html(widget)}</div>`)
  await board.screenshot({ path: `${OUT}/lock-${name}-${SCHEME}.png` })
  return board.evaluate(([w, h]) => {
    const r = document.querySelector('#w').getBoundingClientRect()
    // iOS shrinks a line of text that is a little too wide; a picture it does not.
    return [...document.querySelectorAll('#w span, #w svg')].map((e) => ({ b: e.getBoundingClientRect(), give: e.tagName === 'SPAN' ? 0.15 : 0 })).map(({ b, give }) => ({ right: b.right - b.width * give, bottom: b.bottom })).filter((b) => b.right > r.left + w + 0.5 || b.bottom > r.top + h + 0.5).map((b) => `${Math.round(b.right - r.left)}×${Math.round(b.bottom - r.top)} of ${w}×${h}`)
  }, [w, h])
}
const draw = async (name, widget, family) => {
  const [w, h] = SIZES[phone.width][family]
  await board.setContent(`<body style="margin:24px;background:${SCHEME === 'dark' ? '#333' : '#b9c4cf'};font-family:Nunito,ui-rounded,system-ui"><div id="w" style="width:${w}px;height:${h}px">${html(widget)}</div>`)
  await board.screenshot({ path: `${OUT}/${name}-${phone.width}-${SCHEME}.png` })
  if (name === 'medium' && phone.width === 390 && SCHEME === 'dark') { // public/widget-preview.png, the picture in Settings
    await board.evaluate(() => { document.body.style.background = 'transparent' })
    await board.locator('#w').screenshot({ path: `${OUT}/widget-preview.png`, omitBackground: true })
  }
  clear = true
  await board.setContent(`<body style="margin:0;padding:24px;height:100vh;box-sizing:border-box;background:radial-gradient(circle at 70% 60%,#4a3b36,transparent 45%),linear-gradient(170deg,#d9c3b4,#a9806c 60%,#5d4a45);font-family:Nunito,ui-rounded,system-ui"><div id="w" style="width:${w}px;height:${h}px">${html(widget)}</div>`)
  clear = false
  await board.screenshot({ path: `${OUT}/clear-${name}-${phone.width}-${SCHEME}.png` })
  // The coloured tiles reach the right edge, and nothing is taller or wider than the widget, and no box's words wider than the box by more than iOS will shrink them.
  return board.evaluate(() => {
    const w = document.querySelector('#w > div')
    const r = w.getBoundingClientRect()
    const out = []
    const tiles = [...w.querySelectorAll('div')].filter((d) => d.style.borderRadius === '12px').map((d) => d.getBoundingClientRect().right)
    if (tiles.length && Math.abs(r.right - 10 - Math.max(...tiles)) > 1) out.push(`the tiles end ${Math.round(r.right - Math.max(...tiles))} from the edge`)
    for (const el of w.querySelectorAll('div')) { const b = el.getBoundingClientRect(); if (b.right > r.right - 9 || b.bottom > r.bottom - 5) out.push(`box ${Math.round(b.right - r.left)}×${Math.round(b.bottom - r.top)} of ${r.width}×${r.height}`) }
    for (const el of w.querySelectorAll('div')) if (el.scrollWidth > el.clientWidth * 1.3) out.push(`words ${el.scrollWidth} in ${el.clientWidth}: ${el.textContent}`)
    return out
  })
}

// ---- before it is set up
check('a widget placed before the sign-in says what to do', /run this script once/.test(words(await run({ family: 'small' }))))
check('and asks the server nothing', phone.requests.length === 0)

// ---- setting up: a phone signed in to Bramble copies the script, and the script signs in by itself
await run({})
check('the bare script says where to copy it, and asks the server nothing', phone.alerts.at(-1).title === 'Copy it from Bramble' && phone.keychain.size === 0 && phone.requests.length === 0, JSON.stringify(phone.alerts))
await page.goto(`${HOST}/signin`)
await page.getByLabel('Username').fill('admin')
await page.getByLabel('Password').fill('admin')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL((u) => !u.pathname.startsWith('/signin'), { timeout: 15000 })
await page.waitForTimeout(1000)
if (page.url().includes('/onboarding')) {
  await page.getByLabel('First name').fill('Ada')
  await page.getByLabel('Birth date or due date').fill(new Date(Date.now() - 35 * 86400000).toISOString().slice(0, 10))
  await page.getByRole('button', { name: 'Start tracking' }).click()
  await page.waitForURL((u) => u.pathname === '/', { timeout: 15000 })
  await page.waitForTimeout(1500)
}
await page.goto(`${HOST}/settings`)
await page.getByRole('button', { name: /^Home Screen widget/ }).click()
const sheet = page.locator('dialog[open]').last()
const copy = async () => {
  await page.evaluate(() => navigator.clipboard.writeText(''))
  await sheet.getByRole('button', { name: /^(Copy script|Copied)$/ }).click()
  await page.waitForFunction(() => navigator.clipboard.readText().then((t) => t.length > 0), null, { timeout: 5000 })
  return page.evaluate(() => navigator.clipboard.readText())
}
const copied = await copy()
const CODE = /const CODE = '([\w-]{20,})'/.exec(copied)?.[1] ?? ''
check('Settings copies the whole script, with this address and a code in it', copied.includes(`const ADDRESS = '${HOST}'`) && copied.replace(`'${HOST}'`, "''").replace(`'${CODE}'`, "''") === SOURCE && CODE.length > 20, `${copied.length} of ${SOURCE.length}`)
check('it says the copy works once', /works once, for half an hour/.test(await sheet.innerText()))
check('the lasting sign-in is never in what is copied', !copied.includes(await page.evaluate(() => localStorage.getItem('bramble.token'))))
await page.waitForTimeout(800)
const again = await copy()
check('a second tap copies a new code', again !== copied && again.length === copied.length)
check('six steps, with the way to the App Store', (await sheet.locator('.widget-steps > li').count()) === 6 && /apps\.apple\.com\/app\/scriptable\/id\d+$/.test(await sheet.getByRole('link', { name: 'Open the App Store' }).getAttribute('href')))
check('its picture loads', await sheet.locator('.widget-stage img').evaluate((i) => i.complete && i.naturalWidth > 300))
await page.waitForTimeout(400)
await page.screenshot({ path: `${OUT}/settings-${SCHEME}.png` })
await sheet.locator('.about summary').click()
for (const width of [390, 320]) {
  await page.setViewportSize({ width, height: 844 })
  check(`the sheet fits ${width} wide`, await sheet.evaluate((d) => [...d.querySelectorAll('*')].every((e) => e.getBoundingClientRect().right <= innerWidth + 1)))
}
await sheet.locator('.widget-steps > li').last().scrollIntoViewIfNeeded()
await page.screenshot({ path: `${OUT}/settings-320-${SCHEME}.png` })
await page.setViewportSize({ width: 390, height: 844 })

phone.offline = true
await run({ source: copied })
check('with no way to the server it says so and keeps the code for next time', phone.alerts.at(-1).title === 'Could not reach Bramble' && phone.keychain.size === 0)
phone.offline = false
await run({ source: copied, answers: [undefined] })
check('cancelled at the last question, the sign-in is not lost', JSON.parse(phone.keychain.get('bramble.widget') ?? '{}').token?.length > 20 && /run this script once/.test(words(await run({ family: 'small', source: copied }))))
const first = await run({ source: copied, answers: ['mL'] })
const saved = JSON.parse(phone.keychain.get('bramble.widget') ?? 'null')
check('the copied script signs in with no address and no password typed', saved?.base === HOST && saved.child.name === 'Ada' && saved.unit === 'ml' && saved.token?.length > 20, JSON.stringify({ ...saved, token: '…' }))
check('the script never asks for a password, and opens no web page', phone.alerts.every((a) => !/password/i.test(`${a.title} ${a.message}`)) && !/addSecureTextField|addTextField|new WebView/.test(SOURCE))
check('with nothing logged it says so, with no invented time', /Ada/.test(words(first)) && (words(first).match(/None yet/g) ?? []).length === 3, words(first))

const mine = { keychain: phone.keychain, files: phone.files }
Object.assign(phone, { keychain: new Map(), files: new Map() })
await run({ source: copied, answers: ['mL'] })
check('the same copy does not work on a second phone, and says what to do', phone.alerts.at(-1).title === 'This copy has run out' && /Copy script/.test(phone.alerts.at(-1).message) && phone.keychain.size === 0, JSON.stringify(phone.alerts.at(-1)))
Object.assign(phone, mine)
phone.keychain.set('bramble.widget', JSON.stringify({ ...saved, token: 'retired' }))
await run({ source: again })
check('signed out, a new copy signs in again and keeps the child and units', JSON.parse(phone.keychain.get('bramble.widget')).token === saved.token && phone.alerts.length === 0, JSON.stringify(phone.alerts))
await run({ source: copied, answers: ['Preview small'] })
check('an old copy pasted over a working one says so and goes on working', phone.alerts[0].title === 'This copy has run out' && phone.shown?.[0] === 'small', JSON.stringify(phone.alerts))

// ---- a day of entries
const headers = { Authorization: `Token ${saved.token}`, 'Content-Type': 'application/json' }
const send = async (url, method, body) => { const r = await fetch(url, { method, headers, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`${method} ${url} ${r.status} ${await r.text()}`); return r.json() }
const child = saved.child.id
const back = (min) => new Date(Date.now() - min * MIN).toISOString()
const settings = await (await fetch(`${BASE}/bramble/settings/${child}`, { headers })).json()
if (settings.storageUnits?.volume !== 'ml') await send(`${BASE}/bramble/settings/${child}`, 'PUT', { storageUnits: { volume: 'ml', weight: 'lb', temp: 'f', length: 'in' } }).catch(() => null)
const stored = (await (await fetch(`${BASE}/bramble/settings/${child}`, { headers })).json()).storageUnits.volume
const amount = (ml) => (stored === 'oz' ? ml / 29.5735 : ml)
const feed = (min, body) => send(`${BB}/api/feedings/`, 'POST', { child, start: back(min), end: back(min - 10), type: 'breast milk', method: 'bottle', tags: [], ...body })
await feed(134, { amount: amount(60) })
for (const min of [300, 480, 660, 840, 1020]) await feed(min, { amount: amount(90) }) // every three hours or so
await feed(20, { type: 'solid food', method: 'parent fed', amount: null })
await send(`${BB}/api/changes/`, 'POST', { child, time: back(50.3), wet: true, solid: true, color: '', tags: [] })
await send(`${BB}/api/changes/`, 'POST', { child, time: back(5), wet: true, solid: false, color: '', tags: ['potty'] })
await send(`${BB}/api/pumping/`, 'POST', { child, start: back(200.6), end: back(180), amount: amount(110), tags: [] })
const bag = await send(`${BASE}/bramble/milk`, 'POST', { child, pumped_at: back(400), volume_ml: 200, location: 'fridge', client_key: `w-${Date.now()}` })
await send(`${BASE}/bramble/milk/bottles`, 'POST', { child, bottles: [{ spot: 1, takes: [{ bag: bag.id, amount_ml: 60 }], client_key: `w1-${Date.now()}` }, { spot: 3, takes: [{ bag: bag.id, amount_ml: 60 }], client_key: `w3-${Date.now()}` }] })

phone.requests = []
const medium = await run({ family: 'medium' })
const said = words(medium)
const pictures = (w) => all(w, (n) => n.type === 'image').map((n) => n.image.svg)
check('the last bottle, ticking, not the solids after it', /Bottle 2:1[345]:\d\d 60 mL/.test(said), said)
check('the last diaper, not the potty after it', / 5[01]:\d\d /.test(said) && pictures(medium)[1].includes('#28a5e0') && pictures(medium)[1].includes('#b8733a'), said)
check('the last pumping with its amount', /3:2\d:\d\d 110 mL/.test(said), said)
check('the fridge drawn: bottles 1 and 3 on the shelf, with the first deadline', JSON.stringify(pictures(medium)[3].match(/>\d</g)) === '[">1<",">3<"]' && /use [13] by (\w{3} )?\d+:\d\d [AP]M/.test(said), said)
check('few words: nothing said twice, no sentences', said.split(' ').length <= 26, `${said.split(' ').length}: ${said}`)
check('it says when it was read', /As of \d+:\d\d [AP]M/.test(said), said)
check('times keep counting on their own (iOS timers)', all(medium, (n) => n.type === 'date').length === 3 && all(medium, (n) => n.type === 'date').every((d) => d.style === 'timer'))
const clocks = all(medium, (n) => n.type === 'date').map((n) => new Date(n.date).getTime())
check('the clocks keep their own seconds and change at the same moment', clocks.every((t) => t % 1000 === 0) && new Set(clocks.map((t) => (t / 1000) % 60)).size === 3, clocks.map((t) => (t / 1000) % 60).join(' '))
check('each colour opens its own log sheet, the milk line the Stash', ['/?log=bottle', '/?log=diaper', '/?log=pumping', '/milk'].every((u) => all(medium, (n) => n.url === HOST + u).length === 1))
const wait = medium.refreshAfterDate - Date.now()
check('it asks for the next read in ten minutes at most', wait > 0 && wait <= 10 * MIN, wait)
check('one question and its own script: only reads, only from Bramble, and never follows a redirect with the token', phone.requests.length === 2 && phone.requests.every((r) => r.method === 'GET' && r.url.startsWith(`${HOST}/`) && (r.auth === `Token ${saved.token}` || r.url === `${HOST}/widget.js`) && r.stopsRedirects))
check('the token is in no file and on no screen', [...phone.files.values()].every((f) => !f.includes(saved.token)) && !said.includes(saved.token))

for (const width of [375, 390, 402, 430]) {
  phone.width = width
  for (const family of ['medium', 'small']) {
    const faults = await draw(family, await run({ family }), family)
    check(`${family} fits on a phone ${width} wide`, faults.length === 0, faults.join(' | '))
  }
}
phone.width = 390
const small = await run({ family: 'small' })
// The Clear look makes everything white: solid on solid would be a white block, so nothing with something on it is solid.
const panes = [medium, small].flatMap((w) => all(w, (n) => n.type === 'stack' && (n.backgroundColor || n.backgroundGradient)))
check('every pane is see-through, for the Clear look', panes.length === 5 && panes.every((n) => !n.backgroundColor && n.backgroundGradient.colors.every((c) => c.alpha < 0.4)))
check('small: bottle and diaper, one tap to Bramble', /Bottle 2:1[34]:\d\d 60 mL 5\d:\d\d/.test(words(small)) && small.url === HOST && all(small, (n) => n !== small && n.url).length === 0, words(small))
const lock = await run({ family: 'accessoryRectangular' })
check('Lock Screen: her face, the two times with a drawing each, and when it was read', /^2:1[3-5]:\d\d 5\d:\d\d As of \d+:\d\d [AP]M$/.test(words(lock)) && pictures(lock).length === 3, words(lock))
check('it is drawn in one colour, as iOS shows it', pictures(lock).join('').match(/#[0-9a-f]{6}/g).every((c) => c === '#ffffff'))
const lockFaults = await drawLock('rectangle', lock, [157, 70])
check('the rectangle fits', lockFaults.length === 0, lockFaults.join(' | '))
const round = await run({ family: 'accessoryCircular' })
const roundFaults = await drawLock('circle', round, [70, 70])
check('the circle: her face and the feed', /^2:1[3-5]:\d\d$/.test(words(round)) && pictures(round).length === 1 && roundFaults.length === 0, words(round) + roundFaults.join(' | '))
check('the line above the clock: the feed at its time', /^Bottle \d+:\d\d [AP]M$/.test(words(await run({ family: 'accessoryInline' }))), words(phone.widget))
check('every clock, in every size, changes on the whole second', [medium, small, lock, round].flatMap((w) => all(w, (n) => n.type === 'date')).every((n) => n.date.getTime() % 1000 === 0))


const aged = (name, min) => {
  const file = `/lib/${name}.json`
  phone.files.set(file, JSON.stringify({ ...JSON.parse(phone.files.get(file)), at: back(min) }))
}

// ---- the picture follows the time since the last feed: asleep and content, awake, mouth open
const moodAt = async (min) => {
  const file = JSON.parse(phone.files.get('/lib/bramble-widget.json'))
  phone.files.set('/lib/bramble-widget.json', JSON.stringify({ ...file, at: back(20), usual: 180, feed: { ...file.feed, at: back(min) } }))
  phone.offline = true
  const w = await run({ family: 'medium' })
  phone.offline = false
  await draw(`mood-${min}`, w, 'medium')
  phone.offline = true
  const faults = await drawLock(`mood-${min}`, await run({ family: 'accessoryRectangular' }), [157, 70])
  check(`the Lock Screen fits with no connection, ${min} min after a feed`, faults.length === 0 && /Not reached, \d/.test(words(phone.widget)), faults.join(' | ') + words(phone.widget))
  phone.offline = false
  return { svg: pictures(w)[0], next: (w.refreshAfterDate - Date.now()) / MIN }
}
const moods = [await moodAt(20), await moodAt(104), await moodAt(200)]
check('three faces: just fed, in between, past her usual gap', new Set(moods.map((m) => m.svg)).size === 3)
check('it asks to be drawn again when the mood changes', Math.abs(moods[1].next - 4) < 0.3, moods[1].next)
await run({ family: 'medium' })
check('her usual gap is worked out from her own feeds', JSON.parse(phone.files.get('/lib/bramble-widget.json')).usual === 180, JSON.parse(phone.files.get('/lib/bramble-widget.json')).usual)
await send(`${BASE}/bramble/settings/${child}`, 'PUT', { nicu: { since: back(50000).slice(0, 10), home: null } })
check('in the NICU there is no ring and no mood', (await run({ family: 'medium' })) && JSON.parse(phone.files.get('/lib/bramble-widget.json')).usual === null)
await send(`${BASE}/bramble/settings/${child}`, 'PUT', { nicu: null })

// ---- a batch alone, as when nothing is poured ahead: no empty spots, and the jug at what is really left
const batchBag = await send(`${BASE}/bramble/milk`, 'POST', { child, pumped_at: back(300), volume_ml: 200, location: 'fridge', client_key: `wb-${Date.now()}` })
const batch = await send(`${BASE}/bramble/milk/batch`, 'POST', { child, takes: [{ bag: batchBag.id, amount_ml: 200 }], added_ml: 0, client_key: `wbb-${Date.now()}` })
check('bottles and a batch together', /200 mL · use ([13]|batch) by/.test(words(await run({ family: 'medium' }))), words(phone.widget))
for (const b of await (await fetch(`${BASE}/bramble/milk?child=${child}&status=stored`, { headers })).json()) if (b.kind === 'bottle') await send(`${BASE}/bramble/milk/${b.id}`, 'PATCH', { status: 'discarded' })
const jugAt = async (ml) => {
  await send(`${BASE}/bramble/milk/${batch.id}`, 'PATCH', { remaining_ml: ml })
  const w = await run({ family: 'medium' })
  await draw(`batch-${ml}`, w, 'medium')
  const shelf = all(w, (n) => n.type === 'image').at(-1).image
  return { says: words(w), width: shelf.size.width, milk: Number(/M[\d.]+ ([\d.]+)[^"]*" fill="#f9662c" fill-opacity="0.35"/.exec(shelf.svg)[1]) }
}
const [plenty, little] = [await jugAt(180), await jugAt(40)]
check('a batch alone: its amount and deadline, no empty bottle outlines', /180 mL · use by/.test(plenty.says) && plenty.width === 25, JSON.stringify(plenty))
check('the jug is drawn at what is left', plenty.milk < 8 && little.milk > 17, `${plenty.milk} ${little.milk}`)

await feed(3, { method: 'left breast', amount: null })
// ---- nothing ready in the fridge: no empty line at the bottom
await send(`${BASE}/bramble/milk/${batch.id}`, 'PATCH', { status: 'discarded' })
for (const width of [375, 390, 402, 430]) {
  phone.width = width
  const w = await run({ family: 'medium' })
  const wrong = await draw('bare', w, 'medium')
  const gap = await board.evaluate(() => { const r = document.querySelector('#w > div').getBoundingClientRect(); return r.bottom - Math.max(...[...document.querySelectorAll('#w div')].filter((d) => d.style.borderRadius === '12px').map((d) => d.getBoundingClientRect().bottom)) })
  check(`with nothing in the fridge the tiles fill the widget (${width})`, wrong.length === 0 && gap >= 6 && gap <= 20, `${Math.round(gap)} below · ${wrong}`)
}
phone.width = 390
const nursed = words(await run({ family: 'medium' }))
check('a nursing feed is named as one, with its side', /Nursing left [34]:\d\d/.test(nursed), nursed)

// ---- in ounces
phone.keychain.set('bramble.widget', JSON.stringify({ ...saved, unit: 'oz' }))
check('in ounces when picked', /110 mL|3\.7 oz/.exec(words(await run({ family: 'medium' })))?.[0] === '3.7 oz')
phone.keychain.set('bramble.widget', JSON.stringify(saved))
await run({ family: 'medium' })

// ---- it keeps itself the same as the script this Bramble serves
check('the server’s script is the one here: nothing is written', phone.script === SOURCE && phone.requests.some((r) => r.url === `${HOST}/widget.js`))
const pink = copied.replace('icon-color: orange', 'icon-color: pink')
for (const iCloud of [false, true]) {
  phone.iCloud = iCloud
  phone.keychain.set('bramble.widget', JSON.stringify({ ...saved, code: 'another' }))
  await run({ family: 'small', source: pink })
  check('a copy still to be run for its sign-in is left alone', phone.script === pink)
  phone.keychain.set('bramble.widget', JSON.stringify(saved))
  await run({ family: 'small', source: pink })
  check(`once signed in it becomes the server’s, ${iCloud ? 'in iCloud' : 'on the phone'}; the icon picked in Scriptable stays`, phone.script === SOURCE.replace('icon-color: orange', 'icon-color: pink'))
}
phone.iCloud = false
phone.keychain.set('bramble.widget', JSON.stringify(saved))
const newer = SOURCE.replace("'Nursing' : 'Bottle'", "'Breast' : 'Bottle'")
phone.serves = { text: newer }
check('a newer script on the server: this refresh is drawn as it was', /Nursing/.test(words(await run({ family: 'medium' }))) && phone.script === newer)
check('and the next one is the new script', /Breast/.test(words(await run({ family: 'medium', source: phone.script }))) && phone.script === newer)
await run({ answers: ['Preview small'] })
check('running it in Scriptable takes the new one too', phone.script === newer)
for (const [what, serves] of [['half a script', { text: newer.slice(0, 9000) }], ['the app’s page, from an older server', { text: '<!doctype html><title>Bramble</title>' }], ['an error page', { text: newer, status: 502 }]]) {
  phone.serves = serves
  check(`${what} is not taken, and the widget is drawn`, /Bottle|Nursing/.test(words(await run({ family: 'small' }))) && phone.script === SOURCE)
}
phone.serves = { text: newer }
await run({ family: 'small', source: SOURCE.replace("title: 'Diaper'", 'title: nothing.here') }).catch((e) => check('a script that cannot draw', /nothing/.test(e.message), e.message))
check('is still mended by the next one', phone.script === newer)
phone.serves = null
check('no sign-in is sent for the script', phone.requests.filter((r) => r.url.endsWith('/widget.js')).every((r) => !r.auth && r.method === 'GET' && r.stopsRedirects))

// ---- the calendar, as an option: the same script with "calendar" as the widget's Parameter
const cal = (family, more = {}) => run({ family, param: 'Calendar', ...more })
check('with nothing planned it says so, in every size', /Nothing planned/.test(words(await cal('small'))) && /Nothing planned/.test(words(await cal('medium'))) && /Nothing planned/.test(words(await cal('large'))) && /Nothing planned/.test(words(await cal('accessoryRectangular'))) && words(await cal('accessoryInline')) === 'Nothing planned')
const wallOf = (d) => new Date(d.getTime() - d.getTimezoneOffset() * MIN).toISOString().slice(0, 16)
const at = (days, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return wallOf(d) }
const plan = (id, title, sticker, start, end, over = {}) => ({ id: `widget-${id}`, title, sticker, start, end, allDay: false, who: [], repeat: null, until: null, skips: [], todo: false, done: [], remind: null, notes: '', ...over })
const hm = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
const soonEnd = new Date(Math.ceil((Date.now() + 4 * MIN) / MIN) * MIN)
await send(`${BASE}/bramble/calendar`, 'PUT', { child, remove: [], put: [
  plan('now-1', 'Walk', 'walk', wallOf(new Date(soonEnd.getTime() - 60 * MIN)), wallOf(soonEnd)),
  plan('visit-1', 'Dr. Lee, Pediatrics', 'doctor', at(1, 10, 10), at(1, 10, 40), { who: [`child:${child}`] }),
  plan('bins-1', 'Bins', 'clean', at(1, 7), at(1, 7, 10), { who: ['user:admin'] }),
  plan('mimi-1', 'Grandma visits', 'visit', at(2, 0), at(4, 0), { allDay: true }),
  plan('dinner-1', 'Dinner with Sam and Walt', 'dinner', at(9, 18, 30), at(9, 20)),
  plan('class-1', 'Swimming', 'gym', at(12, 9), at(12, 10), { who: [`child:${child}`] }),
  plan('shots-1', 'Shots', 'shots', at(20, 9), at(20, 9, 20), { who: [`child:${child}`] }),
] })
phone.requests = []
const plans = await cal('medium')
const planned = words(plans)
const tomorrow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][(new Date().getDay() + 1) % 7]
check('medium: today’s date and the next three, the one going on first', planned.startsWith(`${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()]} ${new Date().getDate()} `) && planned.includes(`Walk Until ${hm(soonEnd)} Bins ${tomorrow} 7:00 AM · `) && planned.includes(`Dr. Lee, Pediatrics ${tomorrow} 10:10 AM · Ada`) && !/Grandma/.test(planned), planned)
check('no clock of the baby’s on it, and a tap opens the calendar', all(plans, (n) => n.type === 'date').length === 0 && plans.url === `${HOST}/calendar` && !/Bottle|Nursing/.test(planned))
check('a colour says who, a drawing what', all(plans, (n) => n.type === 'image').map((n) => n.image.symbol).join() === 'figure.walk,sparkles,stethoscope' && all(plans, (n) => n.backgroundGradient).map((n) => n.backgroundGradient.colors[0].hex).join() === '#9b7cff,#d0447f,#fd753f')
check('it is drawn again when what is going on ends', Math.abs(plans.refreshAfterDate - soonEnd) < 5000, (plans.refreshAfterDate - soonEnd) / MIN)
check('it only reads, only from Bramble', phone.requests.length === 4 && phone.requests.every((q) => q.method === 'GET' && q.url.startsWith(`${HOST}/`) && q.stopsRedirects), phone.requests.map((q) => q.url).join(' '))
for (const width of [375, 390, 402, 430]) {
  phone.width = width
  for (const family of ['medium', 'small', 'large']) {
    const wrong = await draw(`calendar-${family}`, await cal(family), family)
    check(`calendar, ${family}, fits on a phone ${width} wide`, wrong.length === 0, wrong.join(' | '))
  }
}
phone.width = 390
const large = words(await cal('large'))
check('large: under a heading for each day', /Today Walk .* Tomorrow Bins 7:00 AM .* Dr\. Lee, Pediatrics 10:10 AM · Ada .*Grandma visits All day/.test(large), large)
check('its panes are see-through too', all(await cal('large'), (n) => n.type === 'stack' && n.backgroundGradient).every((n) => n.backgroundGradient.colors.every((c) => c.alpha < 0.4)))
for (const [family, size] of [['accessoryRectangular', [157, 70]], ['accessoryCircular', [70, 70]]]) {
  const w = await cal(family)
  const wrong = await drawLock(`calendar-${family}`, w, size)
  check(`calendar on the Lock Screen, ${family}`, wrong.length === 0 && (family === 'accessoryCircular' || new RegExp(`Walk Until ${hm(soonEnd)} ${tomorrow} 7:00 AM Bins`).test(words(w))), wrong.join(' | ') + words(w))
}
aged('bramble-widget-calendar', 20)
phone.offline = true
check('out of reach: the last plans, and it says so', /Not reached/.test(words(await cal('medium'))) && /Dr\. Lee/.test(words(phone.widget)))
phone.offline = false
check('without the Parameter it is the widget it was', /Nursing/.test(words(await run({ family: 'medium' }))))
await run({ answers: ['Preview calendar'] })
check('it can be looked at in Scriptable first', phone.shown?.[0] === 'medium' && /Dr\. Lee/.test(words(phone.shown[1])))

// ---- when it cannot read
// One lost answer used to put "Not reached" over answers seconds old, until iOS next refreshed (Mom's phone, 2026-12-29).
const CACHE_FILE = '/lib/bramble-widget.json'
const once = (path, how) => { let left = 1; return (url) => (url.includes(path) && left-- > 0 ? how : null) }
for (const [path, how, name] of [['/bramble/widget/look', 'lost', 'the answer lost on the way'], ['/bramble/widget/look', 502, 'the server stumbling once']]) {
  phone.files.delete(CACHE_FILE)
  phone.stumbles = once(path, how)
  const w = await run({ family: 'medium' })
  check(`${name}: asked again, and nothing is wrong`, /As of/.test(words(w)) && !/Not reached/.test(words(w)) && phone.pauses.join() === '1000', words(w) + phone.pauses)
}
phone.stumbles = (url) => (url.includes('/bramble/widget/look') ? 404 : null)
aged('bramble-widget', 20)
check('a no is not asked again, and is Bramble’s, not the network’s', /Bramble error 404 · as of/.test(words(await run({ family: 'medium' }))) && phone.pauses.length === 0)
phone.stumbles = null
await run({ family: 'medium' })
phone.offline = true
const soon = await run({ family: 'medium' })
check('a failed look minutes after a good one says when it read, not that something is wrong', /As of \d/.test(words(soon)) && !/Not reached/.test(words(soon)) && /Nursing/.test(words(soon)), words(soon))
check('and it gives up after two more tries', phone.pauses.join() === '1000,3000', phone.pauses.join())
aged('bramble-widget', 20)
const off = await run({ family: 'medium' })
check('out of reach: the last answers, and it says so', /Not reached · as of/.test(words(off)) && /Nursing/.test(words(off)), words(off))
check('two hours are not old yet: the clocks run on', all(off, (n) => n.type === 'date').length === 3)
await draw('offline', off, 'medium')
// Over two hours without an answer somebody has logged something since: "18:33:40" since a bottle was wrong on the owner's phone (2026-12-31).
{
  const file = JSON.parse(phone.files.get(CACHE_FILE))
  const wall = (h, m, days = 1) => { const d = new Date(); d.setDate(d.getDate() - days); d.setHours(h, m, 0, 0); return d.toISOString() }
  const day = (days) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(wall(12, 0, days)).getDay()]
  phone.files.set(CACHE_FILE, JSON.stringify({ ...file, at: wall(16, 31), usual: 180, feed: { at: wall(16, 26), bottle: true, method: 'bottle', ml: 100 }, diaper: { at: wall(16, 25), wet: true, dirty: false }, pump: { at: wall(13, 15, 2), ml: 95 }, ready: [{ spot: null, ml: 65, full: 200, until: wall(18, 37, -2) }] }))
  const old = await run({ family: 'medium' })
  check('old answers: the times themselves with their day, no clock running on', all(old, (n) => n.type === 'date').length === 0 && words(old).includes(`Not reached · as of ${day(1)} 4:31 PM Bottle 4:26 PM ${day(1)} · 100 mL 4:25 PM ${day(1)} 1:15 PM ${day(2)} · 95 mL`), words(old))
  check('and no hungry face from them', pictures(old)[0] !== moods[2].svg && !/8:33/.test(words(old)))
  for (const width of [375, 390, 402, 430]) {
    phone.width = width
    for (const family of ['medium', 'small']) {
      const wrong = await draw(`old-${family}`, await run({ family }), family)
      check(`old answers, ${family}, fit on a phone ${width} wide`, wrong.length === 0, wrong.join(' | '))
    }
  }
  phone.width = 390
  for (const [family, size] of [['accessoryRectangular', [157, 70]], ['accessoryCircular', [70, 70]]]) {
    const w = await run({ family })
    const wrong = await drawLock(`old-${family}`, w, size)
    check(`old answers on the Lock Screen, ${family}`, wrong.length === 0 && all(w, (n) => n.type === 'date').length === 0 && /4:26 PM/.test(words(w)), wrong.join(' | ') + words(w))
  }
  check('and on the line above the clock, with the day', words(await run({ family: 'accessoryInline' })) === `Bottle ${day(1)} 4:26 PM`, words(phone.widget))
  phone.files.set(CACHE_FILE, JSON.stringify({ ...file, at: back(20) }))
}
// ---- why it was not reached, in iOS's own words
await run({ answers: ['Check the connection'] })
const why = phone.alerts.at(-1)
check('Check the connection: what happens now, and what the widget met', why.title === 'Connection' && /^Here, just now: The Internet connection appears to be offline\./.test(why.message) && /The widget, latest first:\n[^\n]*\d+ times: The Internet connection appears to be offline\.\n/.test(why.message) && /Bramble answered with error 404/.test(why.message), why.message)
check('nothing of the family’s, no address and no sign-in is noted', !/Ada|bramble\.test|mL/.test(phone.files.get('/lib/bramble-widget-looks.json')) && !phone.files.get('/lib/bramble-widget-looks.json').includes(saved.token))
phone.offline = false
await run({ answers: ['Check the connection'] })
check('when only the widget is cut off it says where to look', /^Here, just now: answered, after/.test(phone.alerts.at(-1).message) && /Privacy & Security › Local Network/.test(phone.alerts.at(-1).message), phone.alerts.at(-1).message)
await run({ family: 'medium' })
await run({ answers: ['Check the connection'] })
check('and nothing of the sort once the widget is through', !/Local Network/.test(phone.alerts.at(-1).message))
phone.keychain.set('bramble.widget', JSON.stringify({ ...saved, token: 'wrong' }))
check('a refused token: sign in again', /Sign in again/.test(words(await run({ family: 'small' }))))
phone.keychain.set('bramble.widget', JSON.stringify({ ...saved, child: { id: 999, name: 'Leo' } }))
phone.offline = true
check('another child’s last answers are never shown', !/Ada|Nursing/.test(words(await run({ family: 'small' }))))
phone.offline = false
phone.keychain.set('bramble.widget', JSON.stringify(saved))

await run({ answers: ['Preview small'] })
check('opened in Scriptable it offers a preview', phone.shown?.[0] === 'small')
await run({ answers: ['Remove from this phone'] })
check('Remove leaves nothing behind', phone.keychain.size === 0 && phone.files.size === 0)

await browser.close()
console.log(fails ? `${fails} failed` : 'all ok')
process.exit(fails ? 1 : 0)
