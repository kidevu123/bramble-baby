/**
 * The Fenton preterm growth chart: where a measurement sits for a baby born before 37 weeks, by postmenstrual age
 * (the weeks of pregnancy at birth plus the days since), from about 22½ to 50 weeks, where the chart meets the WHO
 * standard. This file is only the arithmetic, the same LMS method as the WHO percentiles in `growth.ts`. The table
 * is in `fenton-data.ts`, and a copy of the app may not have one (`FENTON` is null: the chart's numbers are given
 * out by its authors and are not in the public copy); without it nothing here answers and every screen reads a
 * baby born early against the WHO standard from the due date, as before the chart was added.
 */
import { FENTON as TABLE } from './fenton-data'
import { inverseNormal, normalCdf, type GrowthMetric, type Sex } from './growth'

export interface FentonTable {
  /** The edition, as it is named to parents and on the pediatrician report. */
  edition: string
  cite: string
  /** The last day of postmenstrual age the chart covers (50 weeks, where it meets the WHO standard). */
  maxDays: number
  /** The first day each measurement's table has a row for. */
  minDays: Record<GrowthMetric, number>
  /** [L, M, S] per day from `minDays`. Weight kg, length and head circumference cm. */
  lms: Record<GrowthMetric, Record<Sex, [number, number, number][]>>
}

/** The table this copy has, or null. */
export const FENTON: FentonTable | null = TABLE

/** Whether the chart has a row for that day of postmenstrual age. */
export function fentonCovers(metric: GrowthMetric, pmaDays: number): boolean {
  return FENTON !== null && Number.isFinite(pmaDays) && pmaDays >= FENTON.minDays[metric] && pmaDays <= FENTON.maxDays
}

function lmsAt(table: FentonTable, metric: GrowthMetric, sex: Sex, pmaDays: number): [number, number, number] {
  const rows = table.lms[metric][sex]
  const at = Math.max(0, Math.min(rows.length - 1, pmaDays - table.minDays[metric]))
  const lo = Math.floor(at)
  const hi = Math.min(rows.length - 1, lo + 1)
  const t = at - lo
  const a = rows[lo]
  const b = rows[hi]
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

/** Weight in kg, length and head in cm; NaN outside the chart's days, or with no table. */
export function fentonZScore(metric: GrowthMetric, sex: Sex, pmaDays: number, value: number): number {
  if (!FENTON || !fentonCovers(metric, pmaDays) || !(value > 0)) return NaN
  const [L, M, S] = lmsAt(FENTON, metric, sex, pmaDays)
  return Math.abs(L) < 1e-6 ? Math.log(value / M) / S : (Math.pow(value / M, L) - 1) / (L * S)
}

export function fentonPercentile(metric: GrowthMetric, sex: Sex, pmaDays: number, value: number): number {
  const z = fentonZScore(metric, sex, pmaDays, value)
  return Number.isNaN(z) ? NaN : Math.round(normalCdf(z) * 1000) / 10
}

/** The value on a percentile line that day (for drawing the curves); held at the chart's first and last day beyond
 *  them; NaN with no table. */
export function fentonValueAtPercentile(metric: GrowthMetric, sex: Sex, pmaDays: number, p: number): number {
  if (!FENTON) return NaN
  const [L, M, S] = lmsAt(FENTON, metric, sex, pmaDays)
  const z = inverseNormal(p / 100)
  return Math.abs(L) < 1e-6 ? M * Math.exp(S * z) : M * Math.pow(1 + L * S * z, 1 / L)
}
