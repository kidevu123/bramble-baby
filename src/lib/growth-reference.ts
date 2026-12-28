/**
 * Which growth chart a measurement is read against, and where it sits on it: the one rule History, the child's page and
 * the pediatrician report share.
 *
 *  - A baby born early (Settings › Born early) is on the Fenton preterm chart, by postmenstrual age, until 50 weeks:
 *    the chart made for babies born before 37 weeks, built to meet the WHO standard there. Only where this copy of
 *    the app has the chart's table (`FENTON`, science/fenton.ts); without it, the next line applies from the due date.
 *  - After that, and for every baby born at term, the WHO standard: from the due date (corrected age) while
 *    correction lasts, else from the birth.
 *  - A day neither chart covers (before the preterm chart's first day; past the WHO table) has no percentile.
 */
import { differenceInCalendarDays } from 'date-fns'
import { asBasis, postmenstrualDays, whoFrom, type AgeFrom } from './preterm'
import { FENTON, describePercentile, fentonCovers, fentonPercentile, fentonValueAtPercentile, percentile, valueAtPercentile, type GrowthMetric, type Sex } from './science'
import { parseDate } from './time'

export type GrowthRef = 'fenton' | 'who'

export type RefAt = { ref: 'fenton'; pmaDays: number } | { ref: 'who'; months: number }

/** The chart a measurement on that day belongs to, or null when there is none (before term with no weeks at birth recorded). */
export function referenceAt(age: AgeFrom, at: Date): RefAt | null {
  const basis = asBasis(age)
  const pma = postmenstrualDays(basis, at)
  if (FENTON && pma !== null && pma <= FENTON.maxDays) return { ref: 'fenton', pmaDays: pma }
  const from = whoFrom(basis, at)
  if (from === null) return null
  return { ref: 'who', months: differenceInCalendarDays(at, parseDate(from)) / 30.4375 }
}

export interface Placed {
  /** 0–100, to a tenth. */
  p: number
  ref: GrowthRef
}

/** Where a value (kg or cm) sits on the chart for that day, or null when no chart covers it. */
export function percentileAt(metric: GrowthMetric, sex: Sex | null | undefined, age: AgeFrom, at: Date, value: number): Placed | null {
  if (!sex) return null
  const where = referenceAt(age, at)
  if (!where) return null
  const p = where.ref === 'fenton' ? fentonPercentile(metric, sex, where.pmaDays, value) : percentile(metric, sex, where.months, value)
  return Number.isNaN(p) ? null : { p, ref: where.ref }
}

/** The value (kg or cm) on a percentile line of that day's chart, for drawing a curve across a range of days: only
 *  on the chart named, so a curve never jumps from one chart's line to the other's. */
export function valueOnLine(ref: GrowthRef, metric: GrowthMetric, sex: Sex, age: AgeFrom, at: Date, p: number): number | null {
  const where = referenceAt(age, at)
  if (!where || where.ref !== ref) return null
  if (where.ref === 'fenton') return fentonCovers(metric, where.pmaDays) ? fentonValueAtPercentile(metric, sex, where.pmaDays, p) : null
  return where.months >= 0 && where.months <= 24 ? valueAtPercentile(metric, sex, where.months, p) : null
}

const ordinal = (r: number) => `${r}${r % 10 === 1 && r % 100 !== 11 ? 'st' : r % 10 === 2 && r % 100 !== 12 ? 'nd' : r % 10 === 3 && r % 100 !== 13 ? 'rd' : 'th'}`

/** "29th", "below the 1st", "above the 99th": a rounded "0th" or "100th" means nothing. */
function position(p: number): { text: string; short: string } {
  if (p < 0.5) return { text: 'below the 1st percentile', short: '<1st pct' }
  if (p > 99.5) return { text: 'above the 99th percentile', short: '>99th pct' }
  const r = Math.round(p)
  return { text: `${ordinal(r)} percentile`, short: `${ordinal(r)} pct` }
}

/**
 * "29th percentile (Fenton)" / "64th percentile (WHO)", and for the WHO standard's far ends the advice History folds
 * away ("… · below the typical range; worth discussing at the next visit"). The preterm chart's place is given
 * without advice: a baby on it is under a care team that plots the same chart, and before the due date nothing is
 * judged by age.
 */
export function describePlaced(placed: Placed | null): string {
  if (!placed) return ''
  return placed.ref === 'fenton' ? `${position(placed.p).text} (Fenton)` : describePercentile(placed.p)
}

/** "29th pct · Fenton" / "64th pct": the short form beside a measurement. */
export function placedLabel(placed: Placed | null): string {
  if (!placed) return ''
  const { short } = position(placed.p)
  return placed.ref === 'fenton' ? `${short} · Fenton` : short
}
