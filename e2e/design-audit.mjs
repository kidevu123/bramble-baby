/**
 * Measures the design instead of looking at it, on the stack `design-tour.mjs seed` filled: on every main screen and
 * sheet, text under AA contrast, controls under 44 px, anything wider than the phone, and (given a second build on
 * the same data) any text that got smaller than it was there.
 *   node e2e/design-audit.mjs <base-url> [light|dark] [width] [reference-base-url]
 */
import { chromium, devices } from 'playwright'

const [, , BASE = 'http://localhost:5173', THEME = 'light', WIDTH = '390', REF = ''] = process.argv
if (!['localhost', '127.0.0.1'].includes(new URL(BASE).hostname)) process.exit(2)
const W = Number(WIDTH)
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})

/** Runs in the page: what is on screen, measured. */
function measure() {
  const root = [...document.querySelectorAll('dialog[open]')].pop() ?? document.body
  const parse = (c) => { const m = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]; const k = c.startsWith('color(srgb') ? 255 : 1; return [m[0] * k, m[1] * k, m[2] * k, m[3] ?? 1] }
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1)
  const backdrop = (el) => {
    const stack = []
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e)
      if (s.backgroundImage !== 'none') return null // a picture or a gradient: looked at, not measured
      const c = parse(s.backgroundColor)
      if (c[3] > 0) { stack.push(c); if (c[3] === 1) break }
    }
    return stack.reverse().reduce((acc, c) => over(c, acc), [255, 255, 255, 1])
  }
  const shown = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && !el.closest('.sr-only') && el.checkVisibility?.({ opacityProperty: true }) !== false }
  const texts = []
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    const t = walk.currentNode.textContent.trim()
    const el = walk.currentNode.parentElement
    if (!t || !el || el.closest('svg, script, style, option') || !shown(el)) continue
    const s = getComputedStyle(el)
    const size = parseFloat(s.fontSize)
    let ratio = null
    const off = el.closest(':disabled, [aria-disabled=true]')
    const bg = backdrop(el)
    if (bg && !off && s.textShadow === 'none') { const a = lum(over(parse(s.color), bg)), b = lum(bg); ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) }
    const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700)
    texts.push({ t: t.replace(/\d+/g, '#').slice(0, 60), size, ratio, low: ratio !== null && ratio < (large ? 3 : 4.5), cls: el.className?.toString().slice(0, 40) })
  }
  const small = [...root.querySelectorAll('button, a, input:not([type=range]), select, summary, [role=slider]')].filter(shown).filter((el) => !el.closest('label') || el.tagName !== 'INPUT').filter((el) => !el.matches('.cal-cell-num')).map((el) => { const r = el.getBoundingClientRect(); return { t: (el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 40), w: Math.round(r.width), h: Math.round(r.height), inline: getComputedStyle(el).display === 'inline' } }).filter((x) => !x.inline && (x.h < 43.5 || x.w < 43.5))
  const vw = document.documentElement.clientWidth
  const wide = [...root.querySelectorAll('*')].filter((el) => shown(el) && !el.closest('svg') && el.getBoundingClientRect().right > vw + 1).filter((el) => { for (let e = el.parentElement; e; e = e.parentElement) { const o = getComputedStyle(e).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return false } return true }).map((el) => el.className?.toString().slice(0, 40))
  return { texts, small, wide: [...new Set(wide)], sideways: document.documentElement.scrollWidth > vw + 1 }
}

async function tour(base) {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], viewport: { width: W, height: W < 360 ? 640 : 844 }, deviceScaleFactor: 1, colorScheme: THEME === 'dark' ? 'dark' : 'light', reducedMotion: 'reduce' })
  await ctx.addInitScript(() => { if (!localStorage.getItem('bramble.prefs')) localStorage.setItem('bramble.prefs', JSON.stringify({ theme: 'system', units: { volume: 'ml', weight: 'lb', length: 'in', temp: 'f' } })) })
  const page = await ctx.newPage()
  const out = {}
  const settle = (ms = 350) => page.waitForTimeout(ms)
  const take = async (name) => { out[name] = await page.evaluate(measure) }
  await page.goto(base + '/signin')
  await settle(500)
  await take('signin')
  await page.getByLabel('Username').fill('admin')
  await page.getByLabel('Password').fill('admin')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/signin'), { timeout: 15000 })
  await settle(1200)
  await page.getByRole('button', { name: 'Got it' }).click({ timeout: 800 }).catch(() => {})
  await take('home')
  for (const kind of ['sleep', 'nursing', 'bottle', 'solids', 'diaper', 'pumping', 'milestones', 'medicine', 'activity', 'growth', 'temperature']) {
    await page.locator(`.tile-${kind} .tile-main`).click()
    await settle(350)
    await take(`sheet ${kind}`)
    if (kind === 'bottle') { await page.locator('.night-pill').first().click(); await settle(300); await take('sheet bottle, premade picked') }
    if (kind === 'diaper') { await page.getByRole('radio', { name: 'Poo', exact: true }).click(); await settle(150); await take('sheet diaper, poo') }
    await page.keyboard.press('Escape')
    await settle(200)
  }
  await page.getByRole('button', { name: 'Notifications' }).click(); await settle(500); await take('sheet inbox'); await page.keyboard.press('Escape'); await settle(200)
  for (const [path, name] of [['/reports', 'reports day'], ['/milk', 'stash'], ['/play', 'play'], ['/calendar', 'calendar'], ['/child', 'child'], ['/guide', 'guide'], ['/insights', 'insights'], ['/report', 'report'], ['/nap', 'nap'], ['/plans', 'plans'], ['/contractions', 'contractions'], ['/settings', 'settings']]) {
    await page.goto(base + path)
    await settle(900)
    await take(name)
    if (path === '/reports') {
      await page.getByRole('tab', { name: /^(Trends|Summary)$/ }).click() // Summary in a reference build before 2.1
      for (const c of ['Overview', 'Sleep', 'Feeding', 'Diapers', 'Pumping', 'Growth']) { await page.getByRole('button', { name: c, exact: true }).click(); await settle(500); await take(`reports ${c}`) }
    }
    if (path === '/play') {
      await page.getByTestId('play-today').first().click(); await settle(400); await take('sheet play idea'); await page.keyboard.press('Escape'); await settle(200)
    }
    if (path === '/calendar') {
      for (const v of ['Day', 'Week', 'Month']) { await page.getByRole('tab', { name: v, exact: true }).click(); await settle(400); await take(`calendar ${v}`) }
      await page.locator('[data-sticker="new"]').click(); await settle(400); await take('sheet event'); await page.keyboard.press('Escape'); await settle(200)
    }
    if (path === '/milk') {
      const open = async (n, loc) => { await loc.click(); await settle(400); await take(n); await page.keyboard.press('Escape'); await settle(200) }
      await open('sheet premade bottle', page.getByRole('button', { name: /^Premade bottle 1,/ }))
      await open('sheet batch', page.locator('.batch-row').first())
      await open('sheet bag', page.locator('.bag-row').first())
      await open('sheet make bottles', page.getByRole('button', { name: 'Make premade bottles' }))
      await open('sheet make a batch', page.getByRole('button', { name: 'Make a batch' }))
      await open('sheet add milk', page.getByRole('button', { name: 'Add milk you already have' }))
    }
    if (path === '/settings') {
      for (const row of ['Notifications', 'Milk labels & printer', 'Pumps', 'Calories & fortifying', 'Weight gain goal', 'Weighing', 'Day and night', 'Nap window', 'Born early', 'Integrations', 'People', 'Units']) {
        await page.locator('main .settings-row', { hasText: row }).first().click()
        await settle(400)
        await take(`settings ${row}`)
        await page.keyboard.press('Escape')
        await settle(200)
      }
    }
  }
  await ctx.close()
  return out
}

const [now, ref] = await Promise.all([tour(BASE), REF ? tour(REF) : null])
await browser.close()
let bad = 0
const say = (screen, what, items) => { if (!items.length) return; bad += items.length; console.log(`${screen}: ${what}\n   ${[...new Set(items)].join('\n   ')}`) }
for (const [name, m] of Object.entries(now)) {
  say(name, 'contrast', m.texts.filter((x) => x.low).map((x) => `${x.ratio.toFixed(2)} "${x.t}" .${x.cls} ${x.size}px`))
  say(name, 'under 44 px', m.small.map((x) => `${x.w}×${x.h} "${x.t}"`))
  say(name, 'wider than the phone', m.wide.concat(m.sideways ? ['(the page scrolls sideways)'] : []))
  if (ref?.[name]) {
    const was = new Map()
    for (const x of ref[name].texts) was.set(x.t, Math.max(was.get(x.t) ?? 0, x.size))
    const largest = new Map()
    for (const x of m.texts) largest.set(x.t, Math.max(largest.get(x.t) ?? 0, x.size))
    say(name, 'smaller than it was', [...largest].filter(([t, s]) => was.has(t) && s < was.get(t) - 0.1).map(([t, s]) => `${was.get(t)} → ${s} "${t}"`))
  }
}
console.log(`${THEME} ${W}: ${Object.keys(now).length} screens, ${bad} findings`)
