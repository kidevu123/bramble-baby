/**
 * How many calories a day a healthy baby of this age and weight needs on average, birth to 12 months.
 *
 * FAO/WHO/UNU, "Human energy requirements" (Rome 2001, published 2004), chapter 3, read 2026-12-30 at
 * https://www.fao.org/4/y5686e/y5686e05.htm. The need is what a baby burns plus what growing lays down:
 *  - burned a day: 88.6 kcal per kg less 99.4 (section 3.2, 320 measurements of breastfed and formula-fed babies
 *    from 1 to 24 months; babies of one weight differed by about 109 kcal a day, the standard error);
 *  - growth, kcal a day by month of age: table 3.2, column "Energy deposition", boys and girls.
 * The table gives growth a month at a time, so read as it stands a baby would need some 80 kcal less on the day of
 * being three months old. Here each month's figure stands at the middle of its month and is joined to the next, so
 * the table comes out at every mid-month and nothing jumps (Butte et al.'s 2021 update, PMC8575726, joins it too).
 *
 * The report leaves out babies born early, small for dates or malnourished (section 3.5): catching up takes more, and
 * how much is worked out for each baby. So this is never a target for such a baby and never judged against: the
 * doctor's goal is, when there is one (`needFor` in lib/calories.ts).
 */
import type { Sex } from './growth'

/** Table 3.2, energy deposition in kcal a day, months 0–1 to 11–12. */
export const GROWTH_KCAL: Record<Sex, number[]> = {
  male: [211, 183, 139, 53, 45, 36, 17, 16, 14, 21, 21, 22],
  female: [178, 161, 134, 68, 57, 47, 20, 17, 15, 18, 15, 14],
}

/** Intake climbs day by day in the first two weeks, so there is no daily need to show before then. */
export const ENERGY_FROM_DAY = 14
export const ENERGY_UNTIL_MONTHS = 12
/** Babies of one weight differed by about this much (kcal a day; the report's standard error of the estimate). */
export const ENERGY_SPREAD_KCAL = 109

function growthKcal(ageMonths: number, sex: Sex | null): number {
  if (!sex) return (growthKcal(ageMonths, 'male') + growthKcal(ageMonths, 'female')) / 2
  const row = GROWTH_KCAL[sex]
  const at = Math.min(row.length - 1, Math.max(0, ageMonths - 0.5))
  const i = Math.min(row.length - 2, Math.floor(at))
  return row[i] + (row[i + 1] - row[i]) * (at - i)
}

/** The average need in kcal a day; null in the first two weeks and from a year on. */
export function averageEnergyNeed(kg: number, ageMonths: number, dayOfLife: number, sex: Sex | null): number | null {
  if (!(kg > 0) || dayOfLife < ENERGY_FROM_DAY || ageMonths >= ENERGY_UNTIL_MONTHS) return null
  const need = 88.6 * kg - 99.4 + growthKcal(ageMonths, sex)
  return need > 0 ? need : null
}
