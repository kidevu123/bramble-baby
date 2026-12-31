// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: orange; icon-glyph: baby;

/*
 * Bramble on the iPhone's Home Screen, for the free app Scriptable (https://scriptable.app).
 *
 * Set up from Bramble, on this iPhone: Settings › Home Screen widget copies this script with that Bramble's address and a
 * one-time sign-in code in it. Paste it into a new script here and run it once; then add a Scriptable widget (small or
 * medium, or on the Lock Screen the rectangle or the circle), hold it, Edit Widget, and choose this script. With the word
 * calendar as its Parameter there it shows the family's calendar instead (large too). See docs/WIDGET.md.
 *
 * It only reads: apart from trading the code for a sign-in, every request is a GET. It never asks for a password. The code
 * works once, for half an hour; the sign-in it buys is kept in the iPhone's Keychain, never in this file.
 * It keeps itself up to date: each time it runs it takes the script from that same Bramble when that one is different (`update`).
 */

const ADDRESS = '' // both filled in by Bramble when the script is copied
const CODE = ''
const KEY = 'bramble.widget' // Keychain: {base, token, child: {id, name}, unit, code}
const CACHE = 'bramble-widget.json' // the last answers, for when the server cannot be reached
const PLANS = 'bramble-widget-calendar.json' // the same, of the calendar
const LOOKS = 'bramble-widget-looks.json' // how the last looks went, for Check the connection
// Where the script proper starts and ends, for `update`: the lines above START are Scriptable's own. Never change either.
const START = '/*\n * Bramble on the iPhone'
const END = 'Script.complete()'
const REFRESH_MIN = 10 // asked for; iOS decides, and is slower at night or on low battery
const PAUSES = [1000, 3000] // before a question that failed is asked again: a phone just woken may not be on its Wi-Fi yet
const PATIENCE = 10000 // but not once this long has gone: iOS gives a widget little time
const FRESH_MIN = 15 // answers younger than this are as good as any a widget shows, so a failed look is no news
const OLD_MIN = 120 // answers older than this: something was probably logged since, so no clock runs on from them
const KEEP_LOOKS = 60
const ML_PER_OZ = 29.5735

// Glass. With the Home Screen's Clear look (iOS 26) iOS takes the ground away, puts its Liquid Glass there, and turns all the rest
// white, keeping only how see-through each thing is. A script cannot tell which look is on. So one drawing serves both:
// panes tinted with the Home tiles' colours and never solid, pictures in lines with see-through fills, no shadows.
const C = {
  ground: Color.dynamic(new Color('#eaf1f6'), new Color('#131c2b')),
  ink: Color.dynamic(new Color('#0b111a'), new Color('#ffffff')),
  muted: Color.dynamic(new Color('#0b111a', 0.7), new Color('#ffffff', 0.7)),
  warn: Color.dynamic(new Color('#a83a0c'), new Color('#ff9a6b')),
  rim: new Color('#ffffff', 0.35),
  white: new Color('#ffffff'),
  faint: new Color('#ffffff', 0.35),
}
// `pane`: the tile's colour. `line`: the same, deep enough to be seen on it in light and in dark; `soft` and `skin` are fills.
const look = (pane, line) => ({ pane, line: new Color(line), soft: new Color(line, 0.35), skin: new Color('#ffffff', 0.1) })
const TILES = {
  feed: look('#fd753f', '#f9662c'),
  diaper: Object.assign(look('#ffb21f', '#d59200'), { wet: new Color('#28a5e0'), dirty: new Color('#b8733a') }),
  pump: look('#9b7cff', '#9a7cff'),
}
// The calendar: a colour says who, as in the app (membersOf in src/lib/calendar.ts); the drawing says what (Apple's own symbols).
const TONES = { feed: '#fd753f', diaper: '#f7c52a', milestones: '#22bfa6', solids: '#d0447f', sleep: '#2fc9e4', growth: '#6cc234', activity: '#b9cc00', pumping: '#9b7cff' }
const CHILD_TONES = ['feed', 'diaper', 'milestones']
const ADULT_TONES = ['solids', 'sleep', 'growth', 'milestones', 'diaper', 'activity']
const SYMBOLS = {
  doctor: 'stethoscope', shots: 'syringe', visit: 'house', work: 'briefcase', dinner: 'fork.knife', walk: 'figure.walk', bath: 'drop', play: 'puzzlepiece', shop: 'cart',
  laundry: 'tshirt', clean: 'sparkles', pharmacy: 'pills', call: 'phone', car: 'car', cake: 'gift', date: 'heart', gym: 'sportscourt', rest: 'cup.and.saucer', star: 'star',
}
const LOCK = { line: C.white, soft: C.faint } // the Lock Screen draws in one colour

// ---- what is kept on the phone

function readSetup() {
  try {
    return Keychain.contains(KEY) ? JSON.parse(Keychain.get(KEY)) : null
  } catch {
    return null // a locked phone may not hand it over: the last answers are shown instead
  }
}

const cachePath = (name) => FileManager.local().joinPath(FileManager.local().libraryDirectory(), name)

function readCache(name) {
  try {
    const fm = FileManager.local()
    return fm.fileExists(cachePath(name)) ? JSON.parse(fm.readString(cachePath(name))) : null
  } catch {
    return null
  }
}

function forget() {
  if (Keychain.contains(KEY)) Keychain.remove(KEY)
  const fm = FileManager.local()
  for (const name of [CACHE, PLANS, LOOKS]) if (fm.fileExists(cachePath(name))) fm.remove(cachePath(name))
}

// ---- reading Bramble

async function ask(setup, path, query) {
  const params = Object.keys(query || {}).map((k) => `${k}=${encodeURIComponent(query[k])}`)
  const req = new Request(`${setup.base}${path}${params.length ? `?${params.join('&')}` : ''}`)
  req.headers = { Authorization: `Token ${setup.token}`, Accept: 'application/json' }
  req.timeoutInterval = 12
  req.onRedirect = () => null // the token goes to Bramble's own address and nowhere else
  const text = await req.loadString()
  const status = req.response.statusCode
  if (status === 401 || status === 403) throw new Error('signed-out')
  if (status !== 200) throw new Error(`HTTP ${status}`)
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('Something else answered in Bramble’s place, such as a Wi-Fi sign-in page.')
  }
}

const pause = (ms) =>
  new Promise((done) => {
    const timer = Timer.schedule(ms, false, () => {
      timer.invalidate()
      done()
    })
  })

/** `ask`, and again when the network or the server stumbled: one lost answer must not cost the whole look. A no is a no. */
async function get(setup, path, query) {
  const began = Date.now()
  for (let tries = 0; ; tries++) {
    try {
      return await ask(setup, path, query)
    } catch (e) {
      if (tries >= PAUSES.length || Date.now() - began > PATIENCE || /^(signed-out|HTTP [34])/.test(e.message)) throw e
      await pause(PAUSES[tries])
    }
  }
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

/** Everything the widget says, as plain facts: which entry was the last, and what is ready in the fridge. One question, so there is one to lose. */
async function load(setup) {
  const { feedings, changes, pumping, settings, milk } = await get(setup, `/bramble/widget/look/${setup.child.id}`)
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
    ready: milk
      .filter((b) => (b.kind === 'bottle' && b.spot) || (b.kind === 'batch' && b.remaining_ml >= 1))
      .map((b) => ({ spot: b.kind === 'bottle' ? b.spot : null, ml: b.remaining_ml, full: b.volume_ml, until: b.expires_at })),
  }
}

/** What is coming up on the family's calendar, each with whose it is: names, and the colour of the first. */
async function loadPlans(setup) {
  const [plans, kids, people] = await Promise.all([get(setup, '/bramble/calendar/next', { days: 30 }), get(setup, '/api/children/'), get(setup, '/bramble/people')])
  const who = {}
  kids.results.sort((a, b) => a.id - b.id).forEach((c, i) => (who[`child:${c.id}`] = { name: c.first_name, tone: CHILD_TONES[i % CHILD_TONES.length] }))
  const adults = people.people.filter((p) => p.active).sort((a, b) => a.username.toLowerCase().localeCompare(b.username.toLowerCase()))
  adults.forEach((p, i) => (who[`user:${p.username.toLowerCase()}`] = { name: p.label, tone: ADULT_TONES[i % ADULT_TONES.length] }))
  return {
    at: new Date().toISOString(),
    plans: plans.events.map((e) => {
      // A linked calendar's event is the child's when its title names the child, as in the app.
      const words = e.title.toLowerCase().split(/[^\p{L}\p{N}]+/u)
      const named = e.linked ? Object.keys(who).filter((id) => id.startsWith('child:') && words.includes(who[id].name.toLowerCase())) : []
      const of = (named.length ? named : e.who).map((id) => who[id]).filter(Boolean)
      return { title: e.title, sticker: e.sticker, start: e.start, end: e.end, allDay: e.allDay, who: of.map((m) => m.name).join(' & '), tone: of.length ? of[0].tone : 'pumping' }
    }),
  }
}

/** Remember how a look went: iOS's own words for what stopped it say more than "Not reached". Nothing of the family's is in it. */
function remember(went, began) {
  try {
    const looks = (readCache(LOOKS) || []).slice(1 - KEEP_LOOKS)
    looks.push({ at: new Date().toISOString(), widget: config.runsInWidget || config.runsInAccessoryWidget, went, ms: Date.now() - began })
    FileManager.local().writeString(cachePath(LOOKS), JSON.stringify(looks))
  } catch {
    // Only the note is missing.
  }
}

/**
 * {data, problem}: fresh, or the last answers with the reason they are not: 'signed-out', 'unreachable', or the 'HTTP 502' Bramble answered.
 * No reason is given while those are minutes old, since the widget says when it read either way. `plans`: the calendar's, else the baby's.
 */
async function answers(setup, plans) {
  const file = plans ? PLANS : CACHE
  if (!setup) {
    const old = readCache(file)
    return { data: old, problem: old ? 'locked' : 'setup' }
  }
  const began = Date.now()
  try {
    const data = Object.assign(await (plans ? loadPlans : load)(setup), { child: setup.child.id, base: setup.base, name: setup.child.name, unit: setup.unit })
    try {
      FileManager.local().writeString(cachePath(file), JSON.stringify(data))
    } catch {
      // It was read all the same: only the copy for a day with no connection is missing.
    }
    remember('ok', began)
    return { data, problem: null }
  } catch (e) {
    remember(String(e.message).slice(0, 120), began)
    // Read now, not before: iOS may run the widget twice at once, and the other run may have got through.
    const old = readCache(file)
    const data = old && old.child === setup.child.id && old.base === setup.base ? old : null
    if (e.message === 'signed-out') return { data, problem: 'signed-out' }
    const recent = data && Date.now() - new Date(data.at).getTime() < FRESH_MIN * 60000
    return { data, problem: recent ? null : /^HTTP/.test(e.message) ? e.message : 'unreachable' }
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

/** The day of a time gone by, when that is not today: "Wed", or "Dec 24" from a week back. */
function dayWord(date, now) {
  const days = Math.round((dayOf(now, 0).getTime() - dayOf(date, 0).getTime()) / 86400000)
  if (days === 0) return ''
  return days > 0 && days < 7 ? DAY_NAMES[date.getDay()] : `${MONTHS[date.getMonth()]} ${date.getDate()}`
}

/** "2:14 PM", "Wed 4:31 PM". */
const dated = (date, now) => `${dayWord(date, now)} ${clock(date)}`.trim()

const isOld = (data, now) => now.getTime() - new Date(data.at).getTime() > OLD_MIN * 60000

const SIDES = { 'left breast': 'left', 'right breast': 'right', 'both breasts': 'both sides' }

/** `then`: from old answers, the entry's own time in place of a clock that would run on as if nothing had been logged since. */
function tilesOf(data, now) {
  const { feed, diaper, pump, unit } = data
  const old = isOld(data, now)
  const tiles = {
    feed: {
      title: feed && !feed.bottle ? 'Nursing' : 'Bottle',
      at: feed && feed.at,
      detail: feed && (feed.bottle ? volume(feed.ml, unit) : SIDES[feed.method]),
      log: feed && !feed.bottle ? 'nursing' : 'bottle',
    },
    diaper: { title: 'Diaper', at: diaper && diaper.at, detail: null, log: 'diaper' },
    pump: { title: 'Pumped', at: pump && pump.at, detail: pump && volume(pump.ml, unit), log: 'pumping' },
  }
  for (const t of Object.values(tiles)) {
    if (!old || !t.at) continue
    const at = new Date(t.at)
    t.then = clock(at)
    t.day = dayWord(at, now)
    if (t.day) t.detail = t.detail ? `${t.day} · ${t.detail}` : t.day
  }
  return tiles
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

/** How old this is, always said: the other parent may have logged something since. `brief`: where there is little room, and what went wrong matters more. */
function asOf(data, problem, now, brief) {
  const read = new Date(data.at)
  const when = dated(read, now)
  const wrong = troubleOf(problem)
  if (brief && wrong) return problem === 'signed-out' ? wrong : `${wrong}, ${dayWord(read, now) || when}`
  return wrong ? `${wrong} · as of ${when}` : `As of ${when}`
}

/** What went wrong, in a word or two: no way to Bramble, or Bramble itself in trouble. Null when nothing did. */
function troubleOf(problem) {
  if (problem === 'signed-out') return 'Sign in again'
  if (problem === 'unreachable') return 'Not reached'
  const answered = /^HTTP (\d+)/.exec(problem || '')
  return answered ? `Bramble error ${answered[1]}` : null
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

/** How far she is into her usual gap: 0 just fed, 1 about when she usually eats. Null when there is no usual yet, or the answers are old. */
const sinceShare = (data, now) => (data.feed && data.usual && !isOld(data, now) ? Math.max(0, (now.getTime() - new Date(data.feed.at).getTime()) / 60000 / data.usual) : null)

/** The moods change at these shares of the usual gap: content, awake, mouth open. */
const MOODS = [0.6, 1]

/**
 * The baby. The ring that fills up over her usual gap between feeds is her head: where she is in a pattern, not a verdict.
 * Lines and see-through fills, never one solid colour on another: see `C`.
 */
function face(size, share, look) {
  return picture(size, size, (c) => {
    const k = size / 60
    const at = (...steps) => path(...steps.map(([kind, ...n]) => [kind, ...n.map((v) => v * k)]))
    const ring = share === null ? 1 : Math.min(1, share)
    if (look.skin) {
      fill(c, look.skin, at(['O', 30, 32, 25]))
      fill(c, look.soft, at(['O', 15.5, 38, 3.4]))
      fill(c, look.soft, at(['O', 44.5, 38, 3.4]))
    }
    if (ring < 1) line(c, look.soft, 5 * k, at(['O', 30, 32, 25]))
    if (ring > 0.02) line(c, look.line, 5 * k, ring === 1 ? at(['O', 30, 32, 25]) : arc(30 * k, 32 * k, 25 * k, ring))
    line(c, look.line, 2.4 * k, at(['M', 30, 22], ['Q', 23.5, 18.5, 28.5, 15.5], ['Q', 35, 14.5, 33.5, 20]))
    const calm = share !== null && share < MOODS[0]
    if (calm) {
      line(c, look.line, 3 * k, at(['M', 17, 31], ['Q', 21, 35.5, 25, 31]))
      line(c, look.line, 3 * k, at(['M', 35, 31], ['Q', 39, 35.5, 43, 31]))
    } else {
      fill(c, look.line, at(['O', 21.5, 31, 3]))
      fill(c, look.line, at(['O', 38.5, 31, 3]))
    }
    if (share !== null && share >= MOODS[1]) fill(c, look.line, at(['O', 30, 43, 6, 5.5]))
    else line(c, look.line, 3 * k, calm ? at(['M', 23, 40], ['Q', 30, 48, 37, 40]) : at(['M', 25.5, 42], ['Q', 30, 45.5, 34.5, 42]))
  })
}

const dropAt = (x, y, r) => path(['M', x, y - r * 1.7], ['Q', x + r * 1.5, y, x, y + r], ['Q', x - r * 1.5, y, x, y - r * 1.7], ['Z'])

/** A diaper with what was in it: a drop, a swirl, both, or clean. */
function diaperPicture(size, was, look) {
  return picture(size, size, (c) => {
    const k = size / 30
    const at = (...steps) => path(...steps.map(([kind, ...n]) => [kind, ...n.map((v) => v * k)]))
    const shape = () => at(['M', 1.5, 5], ['Q', 15, 8, 28.5, 5], ['L', 28.5, 14], ['Q', 21.5, 16, 20, 26], ['Q', 15, 29, 10, 26], ['Q', 8.5, 16, 1.5, 14], ['Z'])
    if (look.skin) fill(c, look.skin, shape())
    line(c, look.line, (look.skin ? 2 : 2.6) * k, shape())
    const both = was.wet && was.dirty
    if (was.wet) fill(c, look.wet || look.line, dropAt((both ? 10.5 : 15) * k, 16 * k, 3.2 * k))
    if (was.dirty) {
      const x = both ? 18.8 : 15
      fill(c, look.dirty || look.line, at(['O', x, 18, 4, 2.1]))
      fill(c, look.dirty || look.line, at(['O', x, 14.4, 2.6, 1.8]))
    }
  })
}

/** A pump: the cup, its neck, and the bottle under it with milk in it. */
function pumpPicture(size, look) {
  return picture(size, size, (c) => {
    const k = size / 30
    const at = (...steps) => path(...steps.map(([kind, ...n]) => [kind, ...n.map((v) => v * k)]))
    fill(c, look.line, at(['M', 2, 1], ['Q', 5, 7, 14, 6], ['L', 21, 6], ['L', 21, 11], ['L', 13, 11], ['Q', 5, 10, 2, 16], ['Q', 0, 8, 2, 1], ['Z']))
    fill(c, look.line, at(['R', 12, 10, 11, 4, 1]))
    fill(c, look.skin, at(['R', 10, 14, 15, 15, 4]))
    fill(c, look.line, at(['M', 10.5, 21], ['Q', 14, 18.5, 17.5, 21], ['Q', 21, 23.5, 24.5, 21], ['L', 24.5, 25], ['Q', 24.5, 28.5, 21, 28.5], ['L', 14, 28.5], ['Q', 10.5, 28.5, 10.5, 25], ['Z']))
    line(c, look.line, 1.6 * k, at(['R', 10, 14, 15, 15, 4]))
  })
}

const FULL_ML = 120 // a bottle drawn full

const shelfWidth = (ready) => (ready.bottles.length ? 95 : 0) + (ready.batch ? 25 : 0)

/** The fridge: the five spots with each bottle at its level, when there are bottles; the batch's jug, when there is one. */
function shelfPicture(ready, height) {
  const step = 19
  const look = TILES.feed
  return picture(shelfWidth(ready), height, (c) => {
    for (let spot = 1; ready.bottles.length && spot <= 5; spot++) {
      const x = (spot - 1) * step + 1
      const bottle = ready.bottles.find((b) => b.spot === spot)
      const body = [x, 6, 15, height - 7]
      if (!bottle) {
        line(c, look.soft, 1.2, path(['R', ...body, 4]))
        continue
      }
      fill(c, look.line, path(['R', x + 4, 1, 7, 5, 2]))
      const tall = Math.max(4, (body[3] - 2) * Math.min(1, bottle.ml / FULL_ML))
      fill(c, look.soft, path(['R', x + 1, 6 + body[3] - 1 - tall, 13, tall, 3]))
      line(c, look.line, 1.4, path(['R', ...body, 4]))
      c.setFont(Font.boldRoundedSystemFont(11))
      c.setTextColor(look.line)
      c.setTextAlignedCenter()
      c.drawTextInRect(String(spot), new Rect(x, 6 + (body[3] - 14) / 2, 15, 14))
    }
    if (!ready.batch) return
    const x = shelfWidth(ready) - 24
    const tall = Math.max(2, (height - 7) * ready.batch.level)
    fill(c, look.soft, path(['R', x + 1, height - 2 - tall, 14, tall, Math.min(3, tall / 2)]))
    line(c, look.line, 1.4, path(['R', x, 4, 16, height - 5, 3]))
    line(c, look.line, 1.6, path(['M', x + 16, 9], ['Q', x + 22, 9, x + 21, 14], ['Q', x + 20, 18, x + 16, 18]))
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

/** When it was: the ticking clock, or from old answers the time itself. */
const sinceOrThen = (stack, info, size, color) => (info.then ? say(stack, info.then, Math.round(size * 0.9), color, true) : ticking(stack, info.at, size, color))

/** A pane of tinted glass, lighter at the top left, with a rim. With no width it takes what is left, through the open spacer at its end. */
function box(parent, look, info, base, size, padding) {
  const s = parent.addStack()
  s.size = size
  s.cornerRadius = 12
  const glass = new LinearGradient()
  glass.colors = [new Color(look.pane, 0.32), new Color(look.pane, 0.12)]
  glass.locations = [0, 1]
  glass.startPoint = new Point(0, 0)
  glass.endPoint = new Point(1, 1)
  s.backgroundGradient = glass
  s.borderWidth = 1
  s.borderColor = C.rim
  s.setPadding(padding, 10, padding, 10)
  if (base && info) s.url = `${base}/?log=${info.log}`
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
  show(s, face(art, share, TILES.feed), art, art)
  s.addSpacer(8)
  const side = s.addStack()
  side.layoutVertically()
  side.size = new Size(words, 0)
  say(side, info.title, 12, C.ink, true)
  if (info.at) sinceOrThen(side, info, type, C.ink)
  else say(side, 'None yet', 14, C.ink, true)
  if (info.detail) say(side, info.detail, 12, C.ink, true)
  if (!size.width) s.addSpacer()
}

/** The same with the height of the fridge's line as well: the clock has the whole width under the face. */
function tallFeedTile(parent, info, share, base, size, type) {
  const s = box(parent, TILES.feed, info, base, size, 6)
  s.layoutVertically()
  const top = s.addStack()
  top.centerAlignContent()
  const art = Math.floor(size.height - 14 - type * 1.2)
  show(top, face(art, share, TILES.feed), art, art)
  top.addSpacer(10)
  const side = top.addStack()
  side.layoutVertically()
  side.size = new Size(size.width - 30 - art, 0)
  say(side, info.title, 15, C.ink, true)
  if (info.detail) say(side, info.detail, 15, C.ink, true)
  s.addSpacer()
  if (info.at) sinceOrThen(s, info, type, C.ink)
  else say(s, 'None yet', 18, C.ink, true)
}

/** A picture and how long ago, with the amount under it when there is one. */
function strip(parent, look, info, image, base, height, words, art, type) {
  const s = box(parent, look, info, base, new Size(0, height), 3)
  s.centerAlignContent()
  show(s, image, art, art)
  s.addSpacer(7)
  const side = s.addStack()
  side.layoutVertically()
  side.size = new Size(words, 0)
  if (info.at) sinceOrThen(side, info, type, C.ink)
  else say(side, 'None yet', 12, C.ink, true)
  if (info.detail) say(side, info.detail, type === 15 ? 11 : 12, C.ink, true)
  s.addSpacer()
}

function header(w, data, problem, now, brief) {
  const h = w.addStack()
  h.centerAlignContent()
  say(h, data.name, 13, C.ink, true)
  h.addSpacer()
  say(h, asOf(data, problem, now, brief), 11, problem ? C.warn : C.muted, false)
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

/** A bottle, or for nursing a drop, for the Lock Screen. */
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

/** On the Lock Screen: the rectangle (her face, the feed and the diaper) or the circle (her face and the feed). */
function lockScreen(family, data, problem, now) {
  const w = new ListWidget()
  const t = tilesOf(data, now)
  const share = sinceShare(data, now)
  const since = (row, info, size) => (info.at ? sinceOrThen(row, info, size, C.white) : say(row, 'None yet', size - 3, C.white, true))
  if (family === 'accessoryInline') {
    say(w, t.feed.at ? `${t.feed.title} ${dated(new Date(t.feed.at), now)}` : 'No feed yet', 12, C.white, true)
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
    middle((row) => show(row, face(38, share, LOCK), 38, 38))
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
  show(row, face(54, share, LOCK), 54, 54)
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
  fact(diaperPicture(17, data.diaper || {}, LOCK), t.diaper, 16)
  say(side, asOf(data, problem, now, true), 10, C.white, false)
  return w
}

// ---- the calendar

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A wall clock of the family's ("2026-12-29T14:30") as a moment on this phone. */
function wall(text) {
  const [y, m, d, h, min] = text.split(/[-T:]/).map(Number)
  return new Date(y, m - 1, d, h, min)
}

const dayOf = (d, plus) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + (plus || 0))

/** What is still ahead, or going on now, as {…plan, from, to, day}: `day` is the day it is told under, today for what began earlier. */
function aheadOf(data, now) {
  const today = dayOf(now)
  return data.plans
    .map((p) => {
      const from = wall(p.start)
      const to = p.allDay ? dayOf(wall(p.end), 1) : wall(p.end)
      return Object.assign({}, p, { from, to, day: dayOf(from) < today ? today : dayOf(from) })
    })
    .filter((p) => p.to > now)
}

/** "Today", "Tomorrow", "Tue" within a week, else "Jan 5". */
function dayName(day, now, long) {
  const away = Math.round((day - dayOf(now)) / 86400000)
  if (away < 2) return away ? (long ? 'Tomorrow' : DAY_NAMES[day.getDay()]) : 'Today'
  const date = `${MONTHS[day.getMonth()]} ${day.getDate()}`
  return long ? `${DAY_NAMES[day.getDay()]}, ${date}` : away < 7 ? DAY_NAMES[day.getDay()] : date
}

/** When, in as few words as it takes. `under`: a heading above already says the day. */
function whenOf(p, now, under) {
  const today = p.day.getTime() === dayOf(now).getTime()
  if (p.allDay) return under ? 'All day' : dayName(p.day, now)
  const ends = dayOf(p.to).getTime() === dayOf(now).getTime() ? clock(p.to) : `${DAY_NAMES[p.to.getDay()]} ${clock(p.to)}`
  const time = p.from <= now ? `Until ${ends}` : clock(p.from)
  return today || under ? time : `${dayName(p.day, now)} ${time}`
}

function symbol(stack, sticker, size, color) {
  const s = SFSymbol.named(SYMBOLS[sticker] || SYMBOLS.star)
  if (!s) return // an iPhone too old to have it: the words are enough
  s.applyFont(Font.boldSystemFont(size))
  const i = show(stack, s.image, size + 3, size + 3)
  i.tintColor = color
}

/** One event: a pane in the colour of whoever it is for, what it is, and when. `room`: for the words. */
function planPane(parent, p, now, { height, room, art, under, brief }) {
  const s = box(parent, { pane: TONES[p.tone] }, null, null, new Size(0, height), 2)
  s.centerAlignContent()
  symbol(s, p.sticker, art, C.ink)
  s.addSpacer(8)
  const side = s.addStack()
  side.layoutVertically()
  side.size = new Size(room - art - 31, 0)
  say(side, p.title, height > 38 ? 14 : 13, C.ink, true)
  say(side, `${whenOf(p, now, under)}${p.who && !brief ? ` · ${p.who}` : ''}`, height > 38 ? 12 : 11, C.ink, false)
  s.addSpacer()
}

function plansOnLockScreen(family, ahead, problem, now) {
  const w = new ListWidget()
  const next = ahead[0]
  if (family === 'accessoryInline') {
    say(w, next ? `${whenOf(next, now)} ${next.title}` : 'Nothing planned', 12, C.white, true)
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
    middle((row) => symbol(row, next ? next.sticker : 'rest', 20, C.white))
    if (next) {
      middle((row) => {
        const s = row.addStack()
        s.size = new Size(50, 0)
        s.addSpacer()
        say(s, next.day > dayOf(now) || next.allDay ? dayName(next.day, now) : next.from <= now ? 'Now' : clock(next.from), 12, C.white, true)
        s.addSpacer()
      })
    }
    w.addSpacer()
    return w
  }
  if (!next) {
    say(w, 'Nothing planned', 15, C.white, true)
    say(w, problem ? troubleOf(problem) || '' : 'In the next month', 12, C.white, false)
    return w
  }
  const row = w.addStack()
  row.centerAlignContent()
  symbol(row, next.sticker, 15, C.white)
  row.addSpacer(5)
  say(row, next.title, 15, C.white, true)
  say(w, whenOf(next, now), 14, C.white, true)
  if (problem || ahead[1]) say(w, problem ? troubleOf(problem) || '' : `${whenOf(ahead[1], now)} ${ahead[1].title}`, 11, C.white, false)
  return w
}

/** The family's calendar: the date and what comes next. Small, medium, large, and on the Lock Screen. */
function buildPlans(family, setup, { data, problem }, now) {
  const missing = nothingYet(data, problem)
  if (missing) return missing
  const ahead = aheadOf(data, now)
  if (family && family.indexOf('accessory') === 0) return plansOnLockScreen(family, ahead, problem, now)
  const screen = Device.screenSize().width // see `build` for how large the widget is
  const wide = Math.floor(screen * 0.84) - 20
  const high = Math.floor(screen * (family === 'large' ? 0.86 : 0.394)) - 20
  const w = new ListWidget()
  w.backgroundColor = C.ground
  w.setPadding(10, 10, 10, 10)
  w.url = `${setup ? setup.base : data.base}/calendar`
  const trouble = troubleOf(problem)
  const none = (parent) => say(parent, 'Nothing planned', 15, C.muted, true)

  if (family === 'medium') {
    const row = w.addStack()
    const date = row.addStack()
    date.layoutVertically()
    date.size = new Size(76, high)
    say(date, DAY_NAMES[now.getDay()], 15, C.muted, true)
    say(date, String(now.getDate()), 44, C.ink, true)
    say(date, MONTHS[now.getMonth()], 13, C.muted, true)
    date.addSpacer()
    say(date, trouble || `As of ${clock(new Date(data.at))}`, 10, trouble ? C.warn : C.muted, false)
    row.addSpacer(6)
    const side = row.addStack()
    side.layoutVertically()
    side.spacing = 5
    if (!ahead.length) none(side)
    for (const p of ahead.slice(0, 3)) planPane(side, p, now, { height: Math.floor((high - 10) / 3), room: wide - 82, art: 17 })
    w.addSpacer()
    return w
  }

  const top = w.addStack()
  top.centerAlignContent()
  say(top, `${DAY_NAMES[now.getDay()]} ${now.getDate()}`, family === 'large' ? 22 : 18, C.ink, true)
  top.addSpacer()
  say(top, family === 'small' ? trouble || clock(new Date(data.at)) : asOf(data, problem, now), family === 'small' ? 10 : 11, trouble ? C.warn : C.muted, false)
  w.addSpacer(5)
  if (!ahead.length) none(w)
  if (family === 'small') {
    ahead.slice(0, 2).forEach((p, i) => {
      if (i) w.addSpacer(5)
      planPane(w, p, now, { height: Math.floor((high - 32) / 2), room: Math.floor((wide - 6) / 2) - 9, art: 15, brief: true })
    })
    w.addSpacer()
    return w
  }
  // Large: under a heading for each day, as many as there is room for; what is left over makes them taller.
  let left = high - 32
  const rows = []
  for (const p of ahead) {
    const heading = !rows.length || p.day.getTime() !== rows[rows.length - 1].p.day.getTime()
    const takes = 43 + (heading ? 20 : 0)
    if (takes > left) break
    left -= takes
    rows.push({ p, heading })
  }
  const height = Math.min(52, 38 + Math.floor(left / Math.max(1, rows.length)))
  for (const { p, heading } of rows) {
    if (heading) {
      const name = say(w, dayName(p.day, now, true), 12, C.muted, true)
      name.lineLimit = 1
      w.addSpacer(4)
    }
    planPane(w, p, now, { height, room: wide, art: 17, under: true })
    w.addSpacer(5)
  }
  w.addSpacer()
  return w
}

/** Ten minutes from now, or sooner: when something begins or ends, or the day does. */
function nextPlansRefresh(data, now) {
  const times = [now.getTime() + REFRESH_MIN * 60000, dayOf(now, 1).getTime() + 1000]
  for (const p of data ? aheadOf(data, now) : []) for (const at of [p.from, p.to]) if (at > now) times.push(at.getTime() + 1000)
  return new Date(Math.min(...times))
}

/** What to say when there is nothing to show at all, else null. */
function nothingYet(data, problem) {
  if (data) return null
  if (problem === 'setup') return message('Bramble', 'Open Scriptable and run this script once.')
  if (problem === 'signed-out') return message('Sign in again', 'Copy the script from Bramble again: Settings › Home Screen widget.')
  if (problem !== 'unreachable' && troubleOf(problem)) return message(troubleOf(problem), 'It will try again by itself.')
  return message('Bramble', 'Could not reach your server. It will try again by itself.')
}

function build(family, setup, { data, problem }, now) {
  const missing = nothingYet(data, problem)
  if (missing) return missing

  const base = setup ? setup.base : data.base
  const t = tilesOf(data, now)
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
  header(w, data, problem, now, family === 'small')
  w.addSpacer(5)
  const share = sinceShare(data, now)
  if (family === 'small') {
    const art = screen < 390 ? 44 : 48
    const words = Math.floor((wide - 6) / 2) - 18 - 28 - art
    if (t.feed.day) t.feed.detail = t.feed.day // the day matters more than the amount, and there is no room for both
    feedTile(w, t.feed, share, null, new Size(0, high - 80), art, screen < 390 ? 14 : 16, words)
    w.addSpacer(5)
    strip(w, TILES.diaper, t.diaper, diaperPicture(27, data.diaper || {}, TILES.diaper), null, 34, words + art - 26, 27, 15)
    return w
  }
  // With milk ready in the fridge its shelf has the bottom line; with none the tiles are taller and what is on them larger.
  const ready = readyOf(data, now)
  const tall = high - (ready ? 75 : 41)
  const right = Math.floor(wide * (ready ? 0.4 : 0.44))
  const left = wide - 6 - right
  const half = (tall - 6) / 2
  const row = w.addStack()
  row.spacing = 6
  if (ready) {
    const art = Math.min(66, tall - 14)
    feedTile(row, t.feed, share, base, new Size(left, tall), art, screen < 390 ? 20 : 23, left - 28 - art)
  } else tallFeedTile(row, t.feed, share, base, new Size(left, tall), screen < 390 ? 30 : 33)
  const side = row.addStack()
  side.layoutVertically()
  side.spacing = 6
  const art = ready ? 27 : 35
  strip(side, TILES.diaper, t.diaper, diaperPicture(art, data.diaper || {}, TILES.diaper), base, half, right - 27 - art, art, ready ? 15 : 17)
  strip(side, TILES.pump, t.pump, pumpPicture(art, TILES.pump), base, half, right - 27 - art, art, ready ? 15 : 17)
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

/** Why a widget says it was not reached: a look now, from the app, beside how the widget's own went, in iOS's words. */
async function checkConnection(setup) {
  const now = new Date()
  await answers(setup)
  const said = (look) => (look.went === 'ok' ? 'answered' : look.went === 'signed-out' ? 'the sign-in was refused' : look.went.replace(/^HTTP (\d+)$/, 'Bramble answered with error $1'))
  const looks = (readCache(LOOKS) || []).slice().reverse()
  const here = looks.find((l) => !l.widget)
  // The same thing many times over is one line: from when to when, and how often.
  const runs = []
  for (const l of looks.filter((l) => l.widget)) {
    const last = runs[runs.length - 1]
    if (last && last.look.went === l.went) Object.assign(last, { from: l.at, times: last.times + 1 })
    else runs.push({ look: l, from: l.at, times: 1 })
  }
  const lines = runs.slice(0, 6).map((r) => `${dated(new Date(r.from), now)}${r.times > 1 ? ` to ${dated(new Date(r.look.at), now)}, ${r.times} times` : ''}: ${said(r.look)}`)
  const onlyHere = here && here.went === 'ok' && runs.length && runs[0].look.went !== 'ok' && !/^(HTTP|signed)/.test(runs[0].look.went)
  await tell(
    'Connection',
    [
      here ? `Here, just now: ${said(here)}, after ${(here.ms / 1000).toFixed(1)} s.` : 'Here, just now: nothing could be noted.',
      lines.length ? `The widget, latest first:\n${lines.join('\n')}` : 'The widget has no looks noted yet.',
      onlyHere ? 'It works here now and did not in the widget. If Bramble is only on your home network or a VPN, the widget needs that too, and Scriptable has to be on in iPhone Settings › Privacy & Security › Local Network.' : null,
    ]
      .filter(Boolean)
      .join('\n\n'),
  )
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
    const pick = await choose('Bramble widget', `${setup.child.name} · ${setup.base}`, ['Preview small', 'Preview medium', 'Preview calendar', 'Check the connection', 'Change child or units', 'Remove from this phone'])
    if (pick < 0) return
    if (pick === 3) return checkConnection(setup)
    if (pick === 5) {
      forget()
      return tell('Removed', 'The sign-in and the last answers are gone from this phone.')
    }
    if (pick === 4) {
      const changed = await pickChild(setup, null)
      if (!changed) return
      setup = changed
      keep(setup)
    }
    if (pick === 2) return buildPlans('medium', setup, await answers(setup, true), new Date()).presentMedium()
    if (pick === 0) return build('small', setup, await answers(setup), new Date()).presentSmall()
  }
  await build('medium', setup, await answers(setup), new Date()).presentMedium()
}

if (config.runsInWidget || config.runsInAccessoryWidget) {
  const kept = readSetup()
  const setup = kept && kept.child ? kept : null
  const plans = /^\s*cal/i.test(args.widgetParameter || '') // Edit Widget › Parameter
  const [found] = await Promise.all([answers(setup, plans), setup ? update(setup) : null])
  const now = new Date()
  const widget = (plans ? buildPlans : build)(config.widgetFamily, setup, found, now)
  widget.refreshAfterDate = (plans ? nextPlansRefresh : nextRefresh)(found.data, now)
  Script.setWidget(widget)
} else {
  await inApp()
  const setup = readSetup()
  if (setup && setup.child) await update(setup)
}
Script.complete()
