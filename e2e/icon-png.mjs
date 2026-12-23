/**
 * Draws the app icon: public/icons/*.svg and the PNGs phones use, from the one drawing below (the same berry as `Logo` in
 * src/components/icons/index.tsx). Run it after changing the drawing: node e2e/icon-png.mjs
 * The PNGs are full squares with no transparency: iOS rounds the corners itself and fills anything transparent with black.
 */
import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const out = new URL('../public/icons/', import.meta.url).pathname
// The beads are the Home tiles' colours (tokens.css, --tile-*).
const BEADS = [
  [194, 218, '#fd753f'],
  [318, 218, '#f7c52a'],
  [132, 320, '#9b7cff'],
  [256, 320, '#d0447f'],
  [380, 320, '#2fc9e4'],
  [194, 422, '#22bfa6'],
  [318, 422, '#fd753f'],
]
const berry =
  '<circle cx="256" cy="320" r="84" fill="#a8326a"/>' +
  BEADS.map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="66" fill="${c}"/>`).join('') +
  `<g fill="#fff" opacity=".55">${BEADS.slice(2).map(([x, y]) => `<circle cx="${x - 20}" cy="${y - 23}" r="15"/>`).join('')}</g>` +
  '<path d="M256 184C200 188 142 164 130 98c60-6 114 24 126 86Z" fill="#8dc63f"/>' +
  '<path d="M256 184c56 4 114-20 126-86-60-6-114 24-126 86Z" fill="#6ea32b"/>' +
  '<path d="M256 198c-32-40-32-98 0-138 32 40 32 98 0 138Z" fill="#a6d95a"/>'
const icon = (radius, scale) =>
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">' +
  '<stop stop-color="#fffdf8"/><stop offset="1" stop-color="#fdebd8"/></linearGradient></defs>' +
  `<rect width="512" height="512"${radius ? ` rx="${radius}"` : ''} fill="url(#g)"/>` +
  `<g transform="translate(256 256) scale(${scale}) translate(-256 -274)">${berry}</g></svg>\n`

writeFileSync(`${out}icon.svg`, icon(0, 0.9))
writeFileSync(`${out}favicon.svg`, icon(112, 1.06))

const browser = await chromium.launch()
for (const [name, size] of [['apple-touch-icon', 180], ['icon-192', 192], ['icon-512', 512]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${icon(0, 0.9)}`)
  await page.screenshot({ path: `${out}${name}.png` })
  await page.close()
}
await browser.close()
