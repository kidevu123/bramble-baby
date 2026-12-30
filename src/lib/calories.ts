/**
 * Calories by bottle: per feed, per day, and per kilogram a day, the figure a pediatrician raises when a baby needs
 * to grow faster.
 *
 * A bottle's strength rides on the feeding as a `kcal:<n>` tag (like `pump:` and `caregiver:`; Baby Buddy has no
 * field for it): written for every fortified bottle the app saves, so a later change of recipe never rewrites the
 * past. Without a tag, breast milk and standard formula count at 20 kcal/oz and fortified milk at the household's
 * strength. Nursing has no volume, so its calories are unknown: a day with nursing is "bottles only", never judged.
 *
 * What a day needs (`needFor`): the doctor's goal times the weight when there is a goal, else the average for a healthy
 * baby of that age and weight (FAO/WHO/UNU, science/energy.ts). Catch-up growth is planned higher, around 120–150
 * kcal/kg (NASPGHAN estimates about 150 for under-ones), which only the doctor's goal says. There is a verdict
 * against the doctor's own number alone, never against the average.
 */
import type { Feeding } from './api/types'
import { FORMULA_KCAL_PER_OZ, MILK_KCAL_PER_OZ, validStrength, type FortifySettings } from './fortify'
import { averageEnergyNeed, type AgeContext, type Sex } from './science'
import { convertVolume, ML_PER_OZ, type VolumeUnit } from './units'

const PREFIX = 'kcal:'

/** A daily average this far under the doctor's goal reads as under it. */
export const GOAL_SLACK = 0.05

export const kcalTag = (kcal: number) => `${PREFIX}${Math.round(kcal * 10) / 10}`

/** The strength a feed was mixed at, from its tags. */
export function kcalOf(tags: string[] | null | undefined): number | null {
  const tag = (tags ?? []).find((t) => t.startsWith(PREFIX))
  const n = tag ? Number(tag.slice(PREFIX.length)) : NaN
  return Number.isFinite(n) && n > 0 && n <= 60 ? n : null
}

/** The feed's tags with its strength set (or cleared), every other tag kept. */
export function withKcalTag(tags: string[] | null | undefined, kcal: number | null): string[] {
  const rest = (tags ?? []).filter((t) => !t.startsWith(PREFIX))
  return kcal ? [...rest, kcalTag(kcal)] : rest
}

export interface FeedStrength {
  kcalPerOz: number
  /** Fortified with no strength on it and none set for the household: counted at 20, said so. */
  unknown: boolean
}

/** What a bottle is counted at, kcal/oz; null for nursing and solids (no volume). */
export function feedStrength(f: Pick<Feeding, 'type' | 'method' | 'tags'>, fortify?: FortifySettings | null): FeedStrength | null {
  if (f.method !== 'bottle' || f.type === 'solid food') return null
  const tagged = kcalOf(f.tags)
  if (tagged) return { kcalPerOz: tagged, unknown: false }
  if (f.type === 'formula') return { kcalPerOz: FORMULA_KCAL_PER_OZ, unknown: false }
  if (f.type === 'fortified breast milk') return fortify && validStrength(fortify.kcalPerOz) ? { kcalPerOz: fortify.kcalPerOz, unknown: false } : { kcalPerOz: MILK_KCAL_PER_OZ, unknown: true }
  return { kcalPerOz: MILK_KCAL_PER_OZ, unknown: false }
}

/** Calories in `ml` at `kcalPerOz`. */
export const kcalIn = (ml: number, kcalPerOz: number) => (ml * kcalPerOz) / ML_PER_OZ

/** A bottle's calories, its amount read in `unit` (the phone's display unit); null without an amount. */
export function feedKcal(f: Pick<Feeding, 'type' | 'method' | 'tags' | 'amount'>, unit: VolumeUnit, fortify?: FortifySettings | null): number | null {
  const s = feedStrength(f, fortify)
  if (!s || !f.amount || f.amount <= 0) return null
  return kcalIn(convertVolume(f.amount, unit, 'ml'), s.kcalPerOz)
}

export interface DayCalories {
  kcal: number
  /** The bottles' volume counted (mL). */
  ml: number
  bottles: number
  /** Any nursing that day: its calories are not in `kcal`. */
  nursing: boolean
  /** A fortified bottle counted at 20 because its strength is unknown. */
  unknown: boolean
}

export function dayCalories(feeds: Pick<Feeding, 'type' | 'method' | 'tags' | 'amount'>[], unit: VolumeUnit, fortify?: FortifySettings | null): DayCalories {
  let kcal = 0
  let ml = 0
  let bottles = 0
  let nursing = false
  let unknown = false
  for (const f of feeds) {
    if (f.type === 'solid food') continue
    if (f.method !== 'bottle') {
      nursing = true
      continue
    }
    const k = feedKcal(f, unit, fortify)
    if (k === null) continue
    kcal += k
    ml += convertVolume(f.amount ?? 0, unit, 'ml')
    bottles += 1
    if (feedStrength(f, fortify)?.unknown) unknown = true
  }
  return { kcal, ml, bottles, nursing, unknown }
}

/** The weight that applies to a day: the latest weighing on or before its end, else the first one after it. */
export function weightForDay(weights: { kg: number; at: Date }[], dayEnd: Date): number | null {
  if (!weights.length) return null
  const sorted = [...weights].sort((a, b) => a.at.getTime() - b.at.getTime())
  const before = sorted.filter((w) => w.at.getTime() <= dayEnd.getTime())
  return (before.length ? before[before.length - 1] : sorted[0]).kg
}

export interface DailyNeed {
  /** What the day needs, in kcal: the doctor's goal at this weight, else the average. */
  kcal: number
  from: 'doctor' | 'average'
  /** The average for a healthy baby of this age and weight; null in the first two weeks, from a year on and while held. */
  average: number | null
}

/** What a day needs at this weight and age; null with neither a doctor's goal nor an age the average covers. */
export function needFor(kg: number | null, age: Pick<AgeContext, 'ageMonths' | 'dayOfLife'> & { hold?: unknown }, sex: Sex | null, goal: number | null): DailyNeed | null {
  if (!kg || kg <= 0) return null
  const average = age.hold ? null : averageEnergyNeed(kg, age.ageMonths, age.dayOfLife, sex)
  if (goal) return { kcal: goal * kg, from: 'doctor', average }
  return average === null ? null : { kcal: average, from: 'average', average }
}

/** The average as it is written: to the nearest 10 kcal, since babies of one weight differ by ten times that. */
export const averageKcal = (kcal: number) => Math.round(kcal / 10) * 10

/** What a day needs as it is written: the doctor's number whole, the average to the nearest 10. */
export const needKcal = (need: DailyNeed) => (need.from === 'doctor' ? Math.round(need.kcal) : averageKcal(need.kcal))

export type GoalStatus = 'under' | 'met'

/** The average against the doctor's goal; null when there is no goal or nursing makes the total unknown. */
export function judgeCalories(perKg: number, goal: number | null | undefined, nursing: boolean): GoalStatus | null {
  if (!goal || nursing || perKg <= 0) return null
  return perKg < goal * (1 - GOAL_SLACK) ? 'under' : 'met'
}

/** The bottle volume a day that reaches `goal` kcal/kg at `kcalPerOz` for a baby of `kg` (mL). */
export const mlForGoal = (goal: number, kg: number, kcalPerOz: number) => (goal * kg * ML_PER_OZ) / kcalPerOz

/** The household's calorie tracking (Settings › Calories & fortifying) when it is on; null when off. */
export interface CalorieTracking {
  goal: number | null
  fortify: FortifySettings | null
  /** What formula bottles are mixed to; 20 unless the doctor gave a stronger recipe. */
  formulaKcal: number
}

export function calorieTracking(s: { caloriesOn?: boolean; calorieGoal?: number | null; fortify?: FortifySettings | null; formulaKcalPerOz?: number | null }): CalorieTracking | null {
  const on = s.caloriesOn ?? Boolean(s.calorieGoal || s.fortify)
  if (!on) return null
  const formula = s.formulaKcalPerOz && s.formulaKcalPerOz >= FORMULA_KCAL_PER_OZ && s.formulaKcalPerOz <= 30 ? s.formulaKcalPerOz : FORMULA_KCAL_PER_OZ
  return { goal: s.calorieGoal ?? null, fortify: s.fortify ?? null, formulaKcal: formula }
}

/**
 * The strength a bottle is saved at (its `kcal:` tag), null for "no tag". An edit that keeps the milk keeps what the
 * bottle was saved with (an untagged formula bottle was 20); a premade bottle brings its own; otherwise the household's
 * fortification for fortified milk, its formula strength for formula when stronger than 20. Plain breast milk is never tagged.
 */
export function strengthToSave(milk: 'breast milk' | 'formula' | 'fortified breast milk', opts: { tracking: CalorieTracking | null; picked: number | null; /** Poured from formula made ahead: it says its own strength (none is the can's 20), whatever the household mixes now. */ madeFormula?: boolean; edited: { type: string; tags: string[] } | null }): number | null {
  const kept = opts.edited && opts.edited.type === milk ? kcalOf(opts.edited.tags) : undefined
  if (milk === 'fortified breast milk') return opts.picked ?? kept ?? opts.tracking?.fortify?.kcalPerOz ?? null
  if (milk === 'formula') {
    if (opts.madeFormula) return opts.picked
    if (kept !== undefined) return kept
    const f = opts.tracking?.formulaKcal ?? FORMULA_KCAL_PER_OZ
    return f !== FORMULA_KCAL_PER_OZ ? f : null
  }
  return null
}
