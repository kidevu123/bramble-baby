// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: orange; icon-glyph: baby;

/*
 * Bramble on the iPhone's Home Screen, for the free app Scriptable (https://scriptable.app).
 *
 * Set up from Bramble, on this iPhone: Settings › Home Screen widget copies this script with that Bramble's address and a
 * one-time sign-in code in it. Paste it into a new script here and run it once; then add a Scriptable widget (small or
 * medium, or on the Lock Screen the rectangle or the circle), hold it, Edit Widget, and choose this script. See docs/WIDGET.md.
 *
 * It only reads: apart from trading the code for a sign-in, every request is a GET. It never asks for a password. The code
 * works once, for half an hour; the sign-in it buys is kept in the iPhone's Keychain, never in this file.
 * It keeps itself up to date: each time it runs it takes the script from that same Bramble when that one is different (`update`).
 */

const ADDRESS = '' // both filled in by Bramble when the script is copied
const CODE = ''
const KEY = 'bramble.widget' // Keychain: {base, token, child: {id, name}, unit, code}
const CACHE = 'bramble-widget.json' // the last answers, for when the server cannot be reached
// Where the script proper starts and ends, for `update`: the lines above START are Scriptable's own. Never change either.
const START = '/*\n * Bramble on the iPhone'
const END = 'Script.complete()'
const DAYS = 3 // how far back "the last one" is looked for
const REFRESH_MIN = 10 // asked for; iOS decides, and is slower at night or on low battery
const ML_PER_OZ = 29.5735

// The Home tiles' own colours (src/styles/tokens.css), with their lettering: white, and dark ink on yellow.
const C = {
  ground: Color.dynamic(new Color('#f3f8fa'), new Color('#0f1723')),
  ink: Color.dynamic(new Color('#0b111a'), new Color('#ffffff')),
  muted: Color.dynamic(new Color('#4d5b6b'), new Color('#a9b6c4')),
  warn: Color.dynamic(new Color('#b3400f'), new Color('#ff9a6b')),
  white: new Color('#ffffff'),
  navy: new Color('#0b111a'),
  shadow: new Color('#000000', 0.35),
  // For the drawings, which cannot change with light and dark: they sit on colours that do not change either.
  faint: new Color('#ffffff', 0.35),
  cheek: new Color('#ff9fb2'),
  wet: new Color('#38b6e8'),
  dirty: new Color('#9a6234'),
  milk: new Color('#ffbd85'),
  glass: new Color('#7e93a8'),
  glassFaint: new Color('#7e93a8', 0.4),
}
const TILES = {
  feed: { fill: new Color('#fd753f'), ink: C.white },
  diaper: { fill: new Color('#f7c52a'), ink: C.navy },
  pump: { fill: new Color('#9b7cff'), ink: C.white },
}

// ---- what is kept on the phone

function readSetup() {
  try {
    return Keychain.contains(KEY) ? JSON.parse(Keychain.get(KEY)) : null
  } catch {
    return null // a locked phone may not hand it over: the last answers are shown instead
  }
}

const cachePath = () => FileManager.local().joinPath(FileManager.local().libraryDirectory(), CACHE)

function readCache() {
  try {
    const fm = FileManager.local()
    return fm.fileExists(cachePath()) ? JSON.parse(fm.readString(cachePath())) : null
  } catch {
    return null
  }
}

function forget() {
  if (Keychain.contains(KEY)) Keychain.remove(KEY)
  const fm = FileManager.local()
  if (fm.fileExists(cachePath())) fm.remove(cachePath())
}

// ---- reading Bramble

async function get(setup, path, query) {
  const params = Object.keys(query || {}).map((k) => `${k}=${encodeURIComponent(query[k])}`)
  const req = new Request(`${setup.base}${path}${params.length ? `?${params.join('&')}` : ''}`)
  req.headers = { Authorization: `Token ${setup.token}`, Accept: 'application/json' }
  req.timeoutInterval = 12
  req.onRedirect = () => null // the token goes to Bramble's own address and nowhere else
  const text = await req.loadString()
  const status = req.response.statusCode
  if (status === 401 || status === 403) throw new Error('signed-out')
  if (status !== 200) throw new Error(`HTTP ${status}`)
  return JSON.parse(text)
}

/**
 * The usual time between her feeds, in minutes: the middle one of the last three days' gaps. Null with fewer than five
 * gaps, and while she is in the NICU, where feeds go by the hospital's clock. Feeds under half an hour apart are one.
 */
function usualGap(feeds, settings) {
  if (settings.nicu && !settings.nicu.home) return null
  const starts = feeds.map((f) => new Date(f.start).getTime()).sort((a, b) => a - b)
  const gaps = starts.slice(1).map((t, i) => (t - starts[i]) / 60000).filter((m) => m >= 30).sort((a, b) => a - b)
  return gaps.length < 5 ? null : Math.round(gaps[Math.floor(gaps.length / 2)])
}

const latest = (rows, at) => rows.reduce((best, r) => (!best || new Date(r[at]) > new Date(best[at]) ? r : best), null)

/** Everything the widget says, as plain facts: which entry was the last, and what is ready in the fridge. */
async function load(setup) {
  const child = setup.child.id
  const since = new Date(Date.now() - DAYS * 86400000).toISOString()
  const list = async (path, query) => (await get(setup, path, Object.assign({ child, limit: 500 }, query))).results
  const [feedings, changes, pumping, settings, bags] = await Promise.all([
    list('/api/feedings/', { start_min: since }),
    list('/api/changes/', { date_min: since }),
    list('/api/pumping/', { start_min: since }),
    get(setup, `/bramble/settings/${child}`),
    get(setup, '/bramble/milk', { child, status: 'stored' }),
  ])
  const stored = settings.storageUnits ? settings.storageUnits.volume : null
  // Without the household's recorded unit an amount is left out, never guessed.
  const ml = (amount) => (typeof amount !== 'number' || !stored ? null : stored === 'oz' ? amount * ML_PER_OZ : amount)

  const feeds = feedings.filter((f) => f.type !== 'solid food')
  const feed = latest(feeds, 'start')
  const diaper = latest(changes.filter((d) => !(d.tags || []).includes('potty')), 'time')
  const pump = latest(pumping, 'start')
  return {
    at: new Date().toISOString(),
    usual: usualGap(feeds, settings),
    feed: feed && { at: feed.start, bottle: feed.method === 'bottle', method: feed.method, ml: ml(feed.amount) },
    diaper: diaper && { at: diaper.time, wet: diaper.wet, dirty: diaper.solid },
    pump: pump && { at: pump.start, ml: ml(pump.amount) },
    ready: bags
      .filter((b) => (b.kind === 'bottle' && b.spot) || (b.kind === 'batch' && b.remaining_ml >= 1))
      .map((b) => ({ spot: b.kind === 'bottle' ? b.spot : null, ml: b.remaining_ml, full: b.volume_ml, until: b.expires_at })),
  }
}

/** {data, problem}: fresh, or the last answers with the reason they are not. */
async function answers(setup) {
  const old = readCache()
  if (!setup) return { data: old, problem: old ? 'locked' : 'setup' }
  const mine = old && old.child === setup.child.id && old.base === setup.base ? old : null
  try {
    const data = Object.assign(await load(setup), { child: setup.child.id, base: setup.base, name: setup.child.name, unit: setup.unit })
    FileManager.local().writeString(cachePath(), JSON.stringify(data))
    return { data, problem: null }
  } catch (e) {
    return { data: mine, problem: e.message === 'signed-out' ? 'signed-out' : 'unreachable' }
  }
}

/**
 * Replace this file with the script the family's own Bramble serves, when that one is different; it runs from the next refresh on.
 * Only a whole script is taken, and whatever goes wrong the one here stays. Scriptable's lines at the top (the icon
 * picked there) are kept. A copy whose code has not been traded yet is left alone: the code is only in this file.
 */
async function update(setup) {
  try {
    if (CODE && CODE !== setup.code) return
    const req = new Request(`${setup.base}/widget.js`) // the same for everyone, so no sign-in is sent with it
    req.timeoutInterval = 12
    req.onRedirect = () => null
    const file = (await req.load()).toRawString() // as UTF-8, whatever the server calls it
    const text = (file || '').trimEnd()
    const from = text.indexOf(START)
    if (req.response.statusCode !== 200 || from < 0 || !text.endsWith(END)) return
    const local = FileManager.local()
    const fm = local.isFileStoredIniCloud(module.filename) ? FileManager.iCloud() : local
    const mine = fm.readString(module.filename)
    const at = mine.indexOf(START)
    if (at < 0 || mine.slice(at).trimEnd() === text.slice(from)) return
    fm.writeString(module.filename, `${mine.slice(0, at)}${text.slice(from)}\n`)
  } catch {
    // Not reached: the next run tries again.
  }
}

// ---- words

function clock(date) {
  const f = new DateFormatter()
  f.useNoDateStyle()
  f.useShortTimeStyle()
  return f.string(date)
}

function volume(ml, unit) {
  if (ml === null || ml === undefined) return null
  return unit === 'oz' ? `${Math.round((ml / ML_PER_OZ) * 10) / 10} oz` : `${Math.round(ml)} mL`
}

const SIDES = { 'left breast': 'left', 'right breast': 'right', 'both breasts': 'both sides' }

function tilesOf(data) {
  const { feed, diaper, pump, unit } = data
  return {
    feed: {
      title: feed && !feed.bottle ? 'Nursing' : 'Bottle',
      at: feed && feed.at,
      detail: feed && (feed.bottle ? volume(feed.ml, unit) : SIDES[feed.method]),
      log: feed && !feed.bottle ? 'nursing' : 'bottle',
    },
    diaper: { title: 'Diaper', at: diaper && diaper.at, detail: null, log: 'diaper' },
    pump: { title: 'Pumped', at: pump && pump.at, detail: pump && volume(pump.ml, unit), log: 'pumping' },
  }
}

/** What is made ahead and still good: the bottles by spot, the batch, and the first to use with its deadline. */
function readyOf(data, now) {
  const good = data.ready.filter((r) => new Date(r.until) > now).sort((a, b) => new Date(a.until).getTime() - new Date(b.until).getTime())
  if (!good.length) return null
  const until = new Date(good[0].until)
  const day = until.toDateString() === now.toDateString() ? '' : `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][until.getDay()]} `
  const batches = good.filter((r) => !r.spot)
  const sum = (key) => batches.reduce((total, r) => total + (r[key] || r.ml), 0)
  const batch = batches.length ? { ml: sum('ml'), level: Math.min(1, sum('ml') / sum('full')) } : null
  return { bottles: good.filter((r) => r.spot), batch, first: good[0].spot, by: `by ${day}${clock(until)}` }
}

/** How old this is, always said: the other parent may have logged something since. */
function asOf(data, problem, now) {
  const read = new Date(data.at)
  const when = read.toDateString() === now.toDateString() ? clock(read) : 'an earlier day'
  if (problem === 'signed-out') return `Sign in again · as of ${when}`
  if (problem === 'unreachable') return `Not reached · as of ${when}`
  return `As of ${when}`
}

// ---- the pictures, each saying one fact

function picture(width, height, draw) {
  const c = new DrawContext()
  c.size = new Size(width, height)
  c.opaque = false
  c.respectScreenScale = true
  draw(c)
  return c.getImage()
}

function fill(c, color, path) {
  c.addPath(path)
  c.setFillColor(color)
  c.fillPath()
}

function line(c, color, width, path) {
  c.addPath(path)
  c.setStrokeColor(color)
  c.setLineWidth(width)
  c.strokePath()
}

function path(...steps) {
  const p = new Path()
  for (const [kind, ...n] of steps) {
    if (kind === 'M') p.move(new Point(n[0], n[1]))
    if (kind === 'L') p.addLine(new Point(n[0], n[1]))
    if (kind === 'Q') p.addQuadCurve(new Point(n[2], n[3]), new Point(n[0], n[1]))
    if (kind === 'O') p.addEllipse(new Rect(n[0] - n[2], n[1] - (n[3] || n[2]), n[2] * 2, (n[3] || n[2]) * 2))
    if (kind === 'R') p.addRoundedRect(new Rect(n[0], n[1], n[2], n[3]), n[4], n[4])
    if (kind === 'Z') p.closeSubpath()
  }
  return p
}

/** Part of a circle, clockwise from the top. */
function arc(x, y, r, share) {
  const n = Math.max(2, Math.ceil(share * 60))
  const steps = []
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * share * 2 * Math.PI - Math.PI / 2
    steps.push([i ? 'L' : 'M', x + r * Math.cos(a), y + r * Math.sin(a)])
  }
  return path(...steps)
}

/** How far she is into her usual gap: 0 just fed, 1 about when she usually eats. Null when there is no usual yet. */
const sinceShare = (data, now) => (data.feed && data.usual ? Math.max(0, (now.getTime() - new Date(data.feed.at).getTime()) / 60000 / data.usual) : null)

/** The moods change at these shares of the usual gap: content, awake, mouth open. */
const MOODS = [0.6, 1]

/** The baby, with a ring that fills up over her usual gap between feeds. Where she is in a pattern, not a verdict. */
function face(size, share) {
  return picture(size, size, (c) => {
    const k = size / 60
    const at = (...steps) => path(...steps.map(([kind, ...n]) => [kind, ...n.map((v) => v * k)]))
    if (share !== null) {
      line(c, C.faint, 5 * k, at(['O', 30, 30, 27]))
      if (share > 0.02) line(c, C.white, 5 * k, share >= 1 ? at(['O', 30, 30, 27]) : arc(30 * k, 30 * k, 27 * k, share))
    }
    fill(c, C.white, at(['O', 30, 31, 20]))
    line(c, C.navy, 2 * k, at(['M', 30, 18], ['Q', 24, 14, 29, 12], ['Q', 35, 11, 33, 16]))
    fill(c, C.cheek, at(['O', 18, 36, 3.2]))
    fill(c, C.cheek, at(['O', 42, 36, 3.2]))
    if (share !== null && share < MOODS[0]) {
      line(c, C.navy, 2.2 * k, at(['M', 19, 30], ['Q', 22.5, 33.5, 26, 30]))
      line(c, C.navy, 2.2 * k, at(['M', 34, 30], ['Q', 37.5, 33.5, 41, 30]))
      line(c, C.navy, 2.2 * k, at(['M', 24, 38], ['Q', 30, 45, 36, 38]))
      return
    }
    fill(c, C.navy, at(['O', 23, 30, 2.4]))
    fill(c, C.navy, at(['O', 37, 30, 2.4]))
    if (share !== null && share >= MOODS[1]) {
      fill(c, C.navy, at(['O', 30, 41, 5.5, 5]))
      fill(c, C.cheek, at(['O', 30, 43.6, 3.2, 1.9]))
    } else line(c, C.navy, 2.2 * k, at(['M', 26, 39], ['Q', 30, 42.5, 34, 39]))
  })
}

const dropAt = (x, y, r) => path(['M', x, y - r * 1.7], ['Q', x + r * 1.5, y, x, y + r], ['Q', x - r * 1.5, y, x, y - r * 1.7], ['Z'])

/** A diaper with what was in it: a drop, a swirl, both, or clean. */
function diaperPicture(size, was) {
  return picture(size, size, (c) => {
    const k = size / 30
    const at = (...steps) => path(...steps.map(([kind, ...n]) => [kind, ...n.map((v) => v * k)]))
    const shape = () => at(['M', 1, 6], ['Q', 15, 9, 29, 6], ['L', 29, 14], ['Q', 21, 15, 19, 26], ['Q', 15, 28, 11, 26], ['Q', 9, 15, 1, 14], ['Z'])
    fill(c, C.white, shape())
    line(c, C.navy, 1.4 * k, shape())
    const both = was.wet && was.dirty
    if (was.wet) fill(c, C.wet, dropAt((both ? 10.5 : 15) * k, 15 * k, 3.1 * k))
    if (was.dirty) {
      const x = both ? 18.5 : 15
      fill(c, C.dirty, at(['O', x, 17.5, 4, 2]))
      fill(c, C.dirty, at(['O', x, 14.8, 2.8, 1.8]))
      fill(c, C.dirty, at(['O', x, 12.5, 1.5, 1.5]))
    }
  })
}

/** A pump: the cup, its neck, and the bottle under it with milk in it. */
function pumpPicture(size) {
  return picture(size, size, (c) => {
    const k = size / 30
    const at = (...steps) => path(...steps.map(([kind, ...n]) => [kind, ...n.map((v) => v * k)]))
    fill(c, C.white, at(['M', 2, 1], ['Q', 5, 7, 14, 6], ['L', 21, 6], ['L', 21, 11], ['L', 13, 11], ['Q', 5, 10, 2, 16], ['Q', 0, 8, 2, 1], ['Z']))
    fill(c, C.white, at(['R', 12, 10, 11, 4, 1]))
    fill(c, C.faint, at(['R', 10, 14, 15, 15, 4]))
    fill(c, C.white, at(['M', 10.5, 21], ['Q', 14, 18.5, 17.5, 21], ['Q', 21, 23.5, 24.5, 21], ['L', 24.5, 25], ['Q', 24.5, 28.5, 21, 28.5], ['L', 14, 28.5], ['Q', 10.5, 28.5, 10.5, 25], ['Z']))
    line(c, C.white, 1.6 * k, at(['R', 10, 14, 15, 15, 4]))
  })
}

const FULL_ML = 120 // a bottle drawn full

const shelfWidth = (ready) => (ready.bottles.length ? 95 : 0) + (ready.batch ? 25 : 0)

/** The fridge: the five spots with each bottle at its level, when there are bottles; the batch's jug, when there is one. */
function shelfPicture(ready, height) {
  const step = 19
  return picture(shelfWidth(ready), height, (c) => {
    for (let spot = 1; ready.bottles.length && spot <= 5; spot++) {
      const x = (spot - 1) * step + 1
      const bottle = ready.bottles.find((b) => b.spot === spot)
      const body = [x, 6, 15, height - 7]
      if (!bottle) {
        line(c, C.glassFaint, 1.2, path(['R', ...body, 4]))
        continue
      }
      fill(c, C.glass, path(['R', x + 4, 1, 7, 5, 2]))
      fill(c, C.white, path(['R', ...body, 4]))
      const tall = Math.max(4, (body[3] - 2) * Math.min(1, bottle.ml / FULL_ML))
      fill(c, C.milk, path(['R', x + 1, 6 + body[3] - 1 - tall, 13, tall, 3]))
      line(c, C.glass, 1.4, path(['R', ...body, 4]))
      c.setFont(Font.boldRoundedSystemFont(11))
      c.setTextColor(C.navy)
      c.setTextAlignedCenter()
      c.drawTextInRect(String(spot), new Rect(x, 6 + (body[3] - 14) / 2, 15, 14))
    }
    if (!ready.batch) return
    const x = shelfWidth(ready) - 24
    const tall = Math.max(2, (height - 7) * ready.batch.level)
    fill(c, C.white, path(['R', x, 4, 16, height - 5, 3]))
    fill(c, C.milk, path(['R', x + 1, height - 2 - tall, 14, tall, Math.min(3, tall / 2)]))
    line(c, C.glass, 1.4, path(['R', x, 4, 16, height - 5, 3]))
    line(c, C.glass, 1.6, path(['M', x + 16, 9], ['Q', x + 22, 9, x + 21, 14], ['Q', x + 20, 18, x + 16, 18]))
  })
}

// ---- drawing

function say(stack, text, size, color, bold) {
  const t = stack.addText(text)
  t.font = bold ? Font.boldRoundedSystemFont(size) : Font.mediumRoundedSystemFont(size)
  t.textColor = color
  t.lineLimit = 1
  t.minimumScaleFactor = 0.6
  return t
}

/**
 * How long ago, as a clock that ticks: the one thing iOS lets a widget like this keep moving. Counted from the entry's
 * whole second: each clock keeps its own seconds, and they all change at the same moment.
 */
function ticking(stack, iso, size, color) {
  const d = stack.addDate(new Date(Math.floor(new Date(iso).getTime() / 1000) * 1000))
  d.applyTimerStyle()
  d.font = Font.boldRoundedSystemFont(size)
  d.textColor = color
  d.lineLimit = 1
  d.minimumScaleFactor = 0.5
  return d
}

const shade = (line) => {
  line.shadowColor = C.shadow
  line.shadowRadius = 2
}

/** A coloured tile. With no width it takes what is left, through the open spacer at its end. */
function box(parent, look, info, base, size, padding) {
  const s = parent.addStack()
  s.size = size
  s.cornerRadius = 12
  s.backgroundColor = look.fill
  s.setPadding(padding, 10, padding, 10)
  if (base) s.url = `${base}/?log=${info.log}`
  return s
}

function show(stack, image, width, height) {
  const i = stack.addImage(image)
  i.imageSize = new Size(width, height)
  return i
}

/** The big one: her face and its ring, and the time since, ticking. */
function feedTile(parent, info, share, base, size, art, type, words) {
  const s = box(parent, TILES.feed, info, base, size, 6)
  s.centerAlignContent()
  show(s, face(art, share), art, art)
  s.addSpacer(8)
  const side = s.addStack()
  side.layoutVertically()
  side.size = new Size(words, 0)
  shade(say(side, info.title, 12, C.white, true))
  shade(info.at ? ticking(side, info.at, type, C.white) : say(side, 'None yet', 14, C.white, true))
  if (info.detail) shade(say(side, info.detail, 12, C.white, true))
  if (!size.width) s.addSpacer()
}

/** A picture and how long ago, with the amount under it when there is one. */
function strip(parent, look, info, image, base, height, words) {
  const s = box(parent, look, info, base, new Size(0, height), 3)
  s.centerAlignContent()
  show(s, image, 27, 27)
  s.addSpacer(7)
  const side = s.addStack()
  side.layoutVertically()
  side.size = new Size(words, 0)
  const lines = [info.at ? ticking(side, info.at, 15, look.ink) : say(side, 'None yet', 12, look.ink, true)]
  if (info.detail) lines.push(say(side, info.detail, 11, look.ink, true))
  s.addSpacer()
  if (look.ink === C.white) lines.forEach(shade)
}

function header(w, data, problem, now) {
  const h = w.addStack()
  h.centerAlignContent()
  say(h, data.name, 13, C.ink, true)
  h.addSpacer()
  say(h, asOf(data, problem, now), 11, problem ? C.warn : C.muted, false)
}

function message(title, text) {
  const w = new ListWidget()
  w.backgroundColor = C.ground
  say(w, title, 15, C.ink, true)
  w.addSpacer(4)
  const t = w.addText(text)
  t.font = Font.mediumRoundedSystemFont(12)
  t.textColor = C.muted
  t.minimumScaleFactor = 0.7
  return w
}

/**
 * The Lock Screen draws in one colour, so these are lines and holes, never one colour on another. The ring that fills
 * over her usual gap is her head: eyes and mouth as on the Home Screen.
 */
function lineFace(size, share) {
  return picture(size, size, (c) => {
    const k = size / 60
    const at = (...steps) => path(...steps.map(([kind, ...n]) => [kind, ...n.map((v) => v * k)]))
    const ring = share === null ? 1 : Math.min(1, share)
    if (ring < 1) line(c, C.faint, 5 * k, at(['O', 30, 32, 25]))
    if (ring > 0.02) line(c, C.white, 5 * k, ring === 1 ? at(['O', 30, 32, 25]) : arc(30 * k, 32 * k, 25 * k, ring))
    line(c, C.white, 2.4 * k, at(['M', 30, 22], ['Q', 23.5, 18.5, 28.5, 15.5], ['Q', 35, 14.5, 33.5, 20]))
    const calm = share !== null && share < MOODS[0]
    if (calm) {
      line(c, C.white, 3 * k, at(['M', 17, 31], ['Q', 21, 35.5, 25, 31]))
      line(c, C.white, 3 * k, at(['M', 35, 31], ['Q', 39, 35.5, 43, 31]))
    } else {
      fill(c, C.white, at(['O', 21.5, 31, 3]))
      fill(c, C.white, at(['O', 38.5, 31, 3]))
    }
    if (share !== null && share >= MOODS[1]) fill(c, C.white, at(['O', 30, 43, 6, 5.5]))
    else line(c, C.white, 3 * k, calm ? at(['M', 23, 40], ['Q', 30, 48, 37, 40]) : at(['M', 25.5, 42], ['Q', 30, 45.5, 34.5, 42]))
  })
}

/** A bottle, or for nursing a drop, in lines. */
function lineFeed(size, bottle) {
  return picture(size, size, (c) => {
    const k = size / 30
    const at = (...steps) => path(...steps.map(([kind, ...n]) => [kind, ...n.map((v) => v * k)]))
    if (!bottle) return fill(c, C.white, dropAt(15 * k, 19 * k, 9 * k))
    fill(c, C.white, at(['R', 11.5, 1, 7, 6, 3]))
    fill(c, C.white, at(['R', 8, 7.5, 14, 4, 1.5]))
    line(c, C.white, 2.6 * k, at(['R', 8.5, 13, 13, 15.5, 4]))
    fill(c, C.white, at(['R', 11, 19, 8, 7.5, 2]))
  })
}

/** The diaper in lines, with its drop, its swirl or both. */
function lineDiaper(size, was) {
  return picture(size, size, (c) => {
    const k = size / 30
    const at = (...steps) => path(...steps.map(([kind, ...n]) => [kind, ...n.map((v) => v * k)]))
    line(c, C.white, 2.6 * k, at(['M', 1.5, 5], ['Q', 15, 8, 28.5, 5], ['L', 28.5, 14], ['Q', 21.5, 16, 20, 26], ['Q', 15, 29, 10, 26], ['Q', 8.5, 16, 1.5, 14], ['Z']))
    const both = was.wet && was.dirty
    if (was.wet) fill(c, C.white, dropAt((both ? 10.5 : 15) * k, 16 * k, 3.2 * k))
    if (was.dirty) {
      const x = both ? 18.8 : 15
      fill(c, C.white, at(['O', x, 18, 4, 2.1]))
      fill(c, C.white, at(['O', x, 14.4, 2.6, 1.8]))
    }
  })
}

/** On the Lock Screen: the rectangle (her face, the feed and the diaper) or the circle (her face and the feed). */
function lockScreen(family, data, problem, now) {
  const w = new ListWidget()
  const t = tilesOf(data)
  const share = sinceShare(data, now)
  const since = (row, info, size) => (info.at ? ticking(row, info.at, size, C.white) : say(row, 'None yet', size - 3, C.white, true))
  if (family === 'accessoryInline') {
    say(w, t.feed.at ? `${t.feed.title} ${clock(new Date(t.feed.at))}` : 'No feed yet', 12, C.white, true)
    return w
  }
  w.setPadding(0, 0, 0, 0)
  if (family === 'accessoryCircular') {
    const middle = (what) => {
      const row = w.addStack()
      row.addSpacer()
      what(row)
      row.addSpacer()
    }
    w.addSpacer()
    middle((row) => show(row, lineFace(38, share), 38, 38))
    middle((row) => {
      const s = row.addStack()
      s.size = new Size(46, 0)
      const d = since(s, t.feed, 12)
      d.centerAlignText()
    })
    w.addSpacer()
    return w
  }
  const row = w.addStack()
  row.centerAlignContent()
  show(row, lineFace(54, share), 54, 54)
  row.addSpacer(8)
  const side = row.addStack()
  side.layoutVertically()
  const fact = (image, info, size) => {
    const r = side.addStack()
    r.centerAlignContent()
    show(r, image, 17, 17)
    r.addSpacer(5)
    since(r, info, size)
  }
  fact(lineFeed(17, !data.feed || data.feed.bottle), t.feed, 19)
  fact(lineDiaper(17, data.diaper || {}), t.diaper, 16)
  // Short: there is little room, and what went wrong matters more than when it was last read.
  say(side, problem === 'signed-out' ? 'Sign in again' : asOf(data, problem, now).replace(' · as of', ','), 10, C.white, false)
  return w
}

function build(family, setup, { data, problem }, now) {
  if (!data && problem === 'setup') return message('Bramble', 'Open Scriptable and run this script once.')
  if (!data && problem === 'signed-out') return message('Sign in again', 'Copy the script from Bramble again: Settings › Home Screen widget.')
  if (!data) return message('Bramble', 'Could not reach your server. It will try again by itself.')

  const base = setup ? setup.base : data.base
  const t = tilesOf(data)
  if (family && family.indexOf('accessory') === 0) return lockScreen(family, data, problem, now)

  // Scriptable does not say how large the widget is. Measured on phones: a medium one is 84.5 to 87.5% of the screen's
  // width, and both are 39.5 to 41% of it tall. Counting from the low end, nothing is cut; the spacers take the rest.
  const screen = Device.screenSize().width
  const wide = Math.floor(screen * 0.84) - 20
  const high = Math.floor(screen * 0.394)
  const w = new ListWidget()
  w.backgroundColor = C.ground
  w.setPadding(10, 10, 10, 10)
  w.url = base // a small widget has one tap; on a medium one each colour opens its own log sheet
  header(w, data, problem, now)
  w.addSpacer(5)
  const share = sinceShare(data, now)
  const diaper = diaperPicture(27, data.diaper || {})
  if (family === 'small') {
    const art = screen < 390 ? 44 : 48
    const words = Math.floor((wide - 6) / 2) - 18 - 28 - art
    feedTile(w, t.feed, share, null, new Size(0, high - 80), art, screen < 390 ? 14 : 16, words)
    w.addSpacer(5)
    strip(w, TILES.diaper, t.diaper, diaper, null, 34, words + art - 26)
    return w
  }
  const tall = high - 75
  const art = Math.min(66, tall - 14)
  const right = Math.floor(wide * 0.4)
  const left = wide - 6 - right
  const row = w.addStack()
  row.spacing = 6
  feedTile(row, t.feed, share, base, new Size(left, tall), art, screen < 390 ? 20 : 23, left - 28 - art)
  const side = row.addStack()
  side.layoutVertically()
  side.spacing = 6
  strip(side, TILES.diaper, t.diaper, diaper, base, (tall - 6) / 2, right - 54)
  strip(side, TILES.pump, t.pump, pumpPicture(27), base, (tall - 6) / 2, right - 54)
  const ready = readyOf(data, now)
  w.addSpacer() // the fridge sits on the bottom edge, whatever height iOS gives
  if (ready) {
    const shelf = w.addStack()
    shelf.url = `${base}/milk`
    shelf.centerAlignContent()
    show(shelf, shelfPicture(ready, 25), shelfWidth(ready), 25)
    shelf.addSpacer(8)
    const which = ready.bottles.length + (ready.batch ? 1 : 0) > 1 ? `${ready.first || 'batch'} ` : ''
    say(shelf, `${ready.batch ? `${volume(ready.batch.ml, data.unit)} · ` : ''}use ${which}${ready.by}`, 12, C.ink, true)
  }
  return w
}

/** Ten minutes from now, or sooner when the picture changes: her mood, or a bottle running out. */
function nextRefresh(data, now) {
  const times = [now.getTime() + REFRESH_MIN * 60000]
  if (data) {
    const changes = data.ready.map((r) => new Date(r.until).getTime())
    if (data.feed && data.usual) for (const m of MOODS) changes.push(new Date(data.feed.at).getTime() + m * data.usual * 60000)
    for (const at of changes) if (at > now.getTime()) times.push(at + 1000)
  }
  return new Date(Math.min(...times))
}

// ---- setting up, in the Scriptable app

async function tell(title, text) {
  const a = new Alert()
  a.title = title
  a.message = text
  a.addAction('OK')
  await a.present()
}

async function choose(title, text, options) {
  const a = new Alert()
  a.title = title
  a.message = text
  for (const o of options) a.addAction(o)
  a.addCancelAction('Cancel')
  return a.present()
}

const COPY_AGAIN = 'In Bramble on this iPhone, open Settings › Home Screen widget, tap Copy script, and paste it here over the old one.'

/** Trade the copied code for a sign-in: {base, token}, or null once the person was told why not. */
async function claim() {
  const req = new Request(`${ADDRESS}/bramble/widget/claim`)
  req.method = 'POST'
  req.headers = { 'Content-Type': 'application/json', Accept: 'application/json' }
  req.body = JSON.stringify({ code: CODE })
  req.timeoutInterval = 12
  req.onRedirect = () => null
  let text
  try {
    text = await req.loadString()
  } catch {
    await tell('Could not reach Bramble', `${ADDRESS} did not answer. Are you on the home Wi-Fi or VPN, if it needs that? Then run this again.`)
    return null
  }
  const status = req.response.statusCode
  if (status === 410) {
    await tell('This copy has run out', `A copied script signs in once, within half an hour. ${COPY_AGAIN}`)
    return null
  }
  if (status !== 200) {
    await tell('Could not sign in', `Bramble answered ${status}. Try again in a minute.`)
    return null
  }
  return { base: ADDRESS, token: JSON.parse(text).token, code: CODE }
}

/** Which child, and mL or oz. `old`: what this phone had, kept while that child is still there. */
async function pickChild(signedIn, old) {
  let children
  try {
    children = (await get(signedIn, '/api/children/')).results
  } catch (e) {
    await tell('Could not read from Bramble', e.message === 'signed-out' ? `The sign-in was refused. ${COPY_AGAIN}` : String(e.message))
    return null
  }
  if (!children.length) {
    await tell('No child yet', 'Add your child in Bramble first, then run this again.')
    return null
  }
  const same = old && old.base === signedIn.base && children.find((c) => c.id === old.child.id)
  if (same) return Object.assign({}, signedIn, { child: { id: same.id, name: same.first_name }, unit: old.unit })
  let index = 0
  if (children.length > 1) index = await choose('Which child?', 'This phone’s widget shows one.', children.map((c) => c.first_name))
  if (index < 0) return null
  const unit = await choose('Show milk in', '', ['mL', 'oz'])
  if (unit < 0) return null
  return Object.assign({}, signedIn, { child: { id: children[index].id, name: children[index].first_name }, unit: unit === 1 ? 'oz' : 'ml' })
}

const keep = (setup) => Keychain.set(KEY, JSON.stringify(setup))

async function inApp() {
  let setup = readSetup()
  let fresh = false
  if (CODE && !(setup && setup.code === CODE)) {
    // A newly copied script: sign in with it. The code is spent here, so what it bought is kept before anything is asked.
    const signedIn = await claim()
    if (signedIn) {
      const waiting = Object.assign({}, signedIn, { child: null })
      keep(waiting)
      const old = setup && setup.child ? setup : null
      setup = (await pickChild(signedIn, old)) || waiting
      keep(setup)
      fresh = true
    }
  }
  if (!setup) return CODE ? undefined : tell('Copy it from Bramble', COPY_AGAIN)
  if (!setup.child) {
    if (fresh) return
    const picked = await pickChild(setup, null)
    if (!picked) return
    setup = picked
    keep(setup)
    fresh = true
  }
  if (!fresh) {
    const pick = await choose('Bramble widget', `${setup.child.name} · ${setup.base}`, ['Preview small', 'Preview medium', 'Change child or units', 'Remove from this phone'])
    if (pick < 0) return
    if (pick === 3) {
      forget()
      return tell('Removed', 'The sign-in and the last answers are gone from this phone.')
    }
    if (pick === 2) {
      const changed = await pickChild(setup, null)
      if (!changed) return
      setup = changed
      keep(setup)
    }
    if (pick === 0) return build('small', setup, await answers(setup), new Date()).presentSmall()
  }
  await build('medium', setup, await answers(setup), new Date()).presentMedium()
}

if (config.runsInWidget || config.runsInAccessoryWidget) {
  const kept = readSetup()
  const setup = kept && kept.child ? kept : null
  const [found] = await Promise.all([answers(setup), setup ? update(setup) : null])
  const now = new Date()
  const widget = build(config.widgetFamily, setup, found, now)
  widget.refreshAfterDate = nextRefresh(found.data, now)
  Script.setWidget(widget)
} else {
  await inApp()
  const setup = readSetup()
  if (setup && setup.child) await update(setup)
}
Script.complete()
