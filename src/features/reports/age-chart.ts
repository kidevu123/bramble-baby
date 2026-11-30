/** Pure layout for the growth chart by age (`GrowthAgeChart`): the window, the fitted lines, the ticks. */

const WEEK_MONTHS = 7 / 30.4375

/** The whole chart, like the pediatrician's card: birth to 3, 6, 12 or 24 months, the smallest that holds the
 *  latest age with a week to spare. */
export function fullWindow(ageMonths: number): number {
  return [3, 6, 12, 24].find((w) => ageMonths + WEEK_MONTHS <= w) ?? 24
}

/** Zoomed in: how far the chart runs past the latest age, in months: a week, or a sixth of the age, whichever is more. */
export function ageWindowEnd(ageMonths: number): number {
  return Math.min(24, Math.max(0.5, ageMonths + Math.max(WEEK_MONTHS, ageMonths / 6)))
}

/**
 * Which lines the height is fitted to (indexes into the lines, low to high): the lines either side of every
 * measurement, and one more beyond them on each side for context. A baby on the 50th sees the 10th to the 90th;
 * a baby under the 2nd sees the 2nd and the 5th. Lines further out are clipped and labelled where they leave.
 */
export function linesAround(ys: number[], lineValuesAt: (k: number, i: number) => number, lineCount: number): number[] {
  if (!ys.length) return Array.from({ length: lineCount }, (_, k) => k)
  let lo = lineCount
  let hi = -1
  ys.forEach((y, i) => {
    let above = 0
    while (above < lineCount && lineValuesAt(above, i) <= y) above++
    lo = Math.min(lo, Math.max(0, above - 1))
    hi = Math.max(hi, Math.min(lineCount - 1, above))
  })
  const from = Math.max(0, lo - 1)
  const to = Math.min(lineCount - 1, hi + 1)
  return Array.from({ length: to - from + 1 }, (_, k) => from + k)
}

/** Age ticks: weeks up to about three months ("Birth", "2 wk", "4 wk"…), months after (always months with
 *  `months`, as on the whole chart); at most five. */
export function ageTicks(end: number, months = false, start = 'Birth'): { m: number; label: string }[] {
  const weeks = end / WEEK_MONTHS
  if (!months && weeks <= 14) {
    const step = [1, 2, 4].find((s) => Math.floor(weeks / s) + 1 <= 5) ?? 4
    return Array.from({ length: Math.floor(weeks / step) + 1 }, (_, k) => ({ m: k * step * WEEK_MONTHS, label: k ? `${k * step} wk` : start }))
  }
  const step = [1, 2, 3, 6].find((s) => Math.floor(end / s) + 1 <= 5) ?? 6
  return Array.from({ length: Math.floor(end / step) + 1 }, (_, k) => ({ m: k * step, label: k ? `${k * step} mo` : start }))
}

/**
 * The preterm chart's stretch of weeks of pregnancy. Whole: from the even week at or before the birth (no later
 * than 28, no earlier than the chart's first week) to 40, 44 or 50 weeks, the first that holds the latest
 * measurement. Zoomed in: the weeks the measurements span, and one more.
 */
export function pretermWindow(bornWeeks: number, firstWeek: number, lastWeek: number, zoom: boolean, chartFrom: number, chartTo = 50): { from: number; to: number } {
  if (zoom) {
    const from = Math.max(chartFrom, Math.floor(firstWeek))
    return { from, to: Math.min(chartTo, Math.max(from + 4, Math.ceil(lastWeek + 1))) }
  }
  const from = Math.max(chartFrom, Math.min(28, Math.floor(bornWeeks / 2) * 2))
  return { from, to: [40, 44, chartTo].find((w) => lastWeek + 0.5 <= w) ?? chartTo }
}

/** Week ticks, at most six; 40 weeks is named as the due date. */
export function pretermTicks(from: number, to: number): { x: number; label: string }[] {
  const span = to - from
  const step = [1, 2, 4, 5].find((s) => Math.floor(span / s) + 1 <= 6) ?? 5
  const out: { x: number; label: string }[] = []
  for (let w = Math.ceil(from / step) * step; w <= to; w += step) out.push({ x: w, label: w === 40 ? '40 wk · due' : `${w} wk` })
  return out
}
