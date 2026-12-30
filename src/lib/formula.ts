/**
 * Formula made ahead with water: how much water and how many scoops, for the premade bottles and the batches of a
 * family that feeds formula (no breast milk in them; `fortify.ts` is the formula stirred into breast milk).
 *
 * The measure is the can's own: so much water to one level scoop. Too much water underfeeds a baby and too little is
 * hard on the kidneys (CDC, "Infant Formula Preparation and Storage", read 2026-12-30), so nothing here is rounded to
 * a part of a scoop: an amount that is not whole scoops is given in grams for a scale, with the nearest amount that
 * is whole scoops one tap away.
 *
 * Only formulas whose maker's own sheets have been read are listed by name (`POWDERS` in fortify.ts names the sheets):
 * one level scoop goes to 2 fl oz (60 mL) of water. Any other can is typed in from its label, never assumed: a can
 * that takes a scoop to 1 fl oz or 30 mL would come out at half strength.
 */
import { FORMULA_KCAL_PER_OZ, gramsText, POWDERS, type Powder } from './fortify'
import { ML_PER_OZ, type VolumeUnit } from './units'
import { formatMl } from './milk'

/** The household's formula (Settings › Formula), shared by every phone. */
export interface FormulaSettings {
  /** A `POWDERS` id from `NAMED`, 'can' for a label typed in, or 'ready' for ready-to-feed (nothing to mix). */
  kind: string
  /** 'can': the water one level scoop goes to, in mL (from the label, or from the doctor's recipe). */
  waterMl?: number | null
  /** 'can': the strength that water makes, kcal/oz (20 when nothing says so). It holds for no other. */
  waterKcal?: number | null
  /** 'can': grams in one level scoop, when the label gives them. */
  scoopG?: number | null
}

/** Formulas whose scoop, calories and volume were read off the maker's own sheets. */
const NAMED = ['bobbie', 'enfamil-ar', 'enfamil-gentlease']
export const NAMED_FORMULAS: Powder[] = NAMED.map((id) => POWDERS.find((p) => p.id === id)!)
/** Water to one level scoop at the can's own strength, as their labels round 2 fl oz. */
export const LABEL_WATER_ML = 60
/** Prepared formula keeps a day in the fridge from mixing (CDC). */
export const FORMULA_KEEP_HOURS = 24
/** An amount this near whole scoops is whole scoops: 2 oz is 59.1 mL, and a label calls it 60. */
const NEAR = 0.02
/** What a scoop adds to the water when nothing says so: about 6.7 mL to 60. */
const ADDS_SHARE = 0.11

export interface FormulaMix {
  /** How it is called in a step: "Bobbie", or "formula" for a can typed in. */
  name: string
  /** Ready to feed: poured as it is. */
  ready: boolean
  /** Water for one level scoop, mL. */
  waterMl: number
  scoopG: number | null
  /** How much a scoop adds to the volume, mL. */
  addsMl: number
  /** The strength it makes, kcal/oz (20 is the can's own). */
  kcalPerOz: number
  mixNote?: string
}

/** Why there is no measure for this household's formula yet, in words, or null when there is one. */
export function formulaProblem(f: FormulaSettings, kcalPerOz = FORMULA_KCAL_PER_OZ): string | null {
  if (f.kind === 'ready') return null
  const named = NAMED_FORMULAS.find((p) => p.id === f.kind)
  if (named) {
    if (named.maxKcalPerOz !== undefined && kcalPerOz > named.maxKcalPerOz) return `${named.name} should not be mixed stronger than ${named.maxKcalPerOz} kcal/oz: its maker says it gets too thick. For ${kcalPerOz}, ask the doctor which formula to use.`
    return null
  }
  if (!f.waterMl || !(f.waterMl >= 20 && f.waterMl <= 250)) return 'Type how much water one level scoop goes into. It is on the can, beside the scoop.'
  if ((f.waterKcal ?? FORMULA_KCAL_PER_OZ) !== kcalPerOz)
    return `${f.waterKcal ? `The water was typed for ${f.waterKcal} kcal/oz, and your` : 'Your'} formula is mixed to ${kcalPerOz} now. Type how much water one level scoop goes into again, from ${kcalPerOz > FORMULA_KCAL_PER_OZ ? "the doctor's recipe" : 'the can'}.`
  if (f.scoopG && !(f.scoopG >= 2 && f.scoopG <= 40)) return 'A level scoop holds between 2 and 40 grams.'
  return null
}

/** The measure for the household's formula at the strength it mixes to; null while `formulaProblem` has something to say. */
export function formulaMix(f: FormulaSettings | null | undefined, kcalPerOz = FORMULA_KCAL_PER_OZ): FormulaMix | null {
  if (!f || formulaProblem(f, kcalPerOz)) return null
  if (f.kind === 'ready') return { name: 'formula', ready: true, waterMl: 0, scoopG: null, addsMl: 0, kcalPerOz }
  const p = NAMED_FORMULAS.find((x) => x.id === f.kind)
  if (!p) return { name: 'formula', ready: false, waterMl: f.waterMl!, scoopG: f.scoopG || null, addsMl: f.scoopG ? f.scoopG * 0.77 : f.waterMl! * ADDS_SHARE, kcalPerOz }
  const addsMl = p.gPerScoop * p.mlPerG
  // Stronger than the can (the doctor's order): less water to the same scoop, from the maker's calories and volume. This is
  // how the maker's own dilution table reads (formula.test.ts holds it to that table).
  const waterMl = kcalPerOz > FORMULA_KCAL_PER_OZ ? (p.gPerScoop * p.kcalPerG * ML_PER_OZ) / kcalPerOz - addsMl : LABEL_WATER_ML
  return { name: p.name, ready: false, waterMl, scoopG: p.gPerScoop, addsMl, kcalPerOz, mixNote: p.mixNote }
}

export interface FormulaRecipe {
  /** Whole level scoops, or null when this much water is not a whole number of them. */
  scoops: number | null
  /** The powder on a scale, g; null when the can's scoop has no weight. */
  grams: number | null
  /** What it comes to once mixed, mL. */
  ml: number
}

export function formulaRecipe(waterMl: number, mix: FormulaMix): FormulaRecipe {
  if (mix.ready) return { scoops: null, grams: null, ml: waterMl }
  const exact = waterMl / mix.waterMl
  const whole = Math.round(exact)
  const fits = whole >= 1 && Math.abs(whole - exact) <= exact * NEAR
  const scoops = fits ? whole : exact
  return { scoops: fits ? whole : null, grams: mix.scoopG ? scoops * mix.scoopG : null, ml: Math.round((waterMl + scoops * mix.addsMl) * 10) / 10 }
}

/** The water in each of `count` containers, nearest to `eachMl`, at which they take whole level scoops together. */
export function wholeScoops(eachMl: number, count: number, mix: FormulaMix): { eachMl: number; scoops: number } {
  const scoops = Math.max(1, Math.round((eachMl * count) / mix.waterMl))
  return { eachMl: (scoops * mix.waterMl) / count, scoops }
}

const scoopWord = (n: number) => `scoop${n === 1 ? '' : 's'}`
export const scoopsText = (n: number) => `${n} level ${scoopWord(n)}`

/** What went in, kept with the bottle or the batch: "4 scoops of Bobbie in 240 mL of water". Its amounts are per container. */
export function mixText(waterMl: number, mix: FormulaMix, unit: VolumeUnit): string {
  if (mix.ready) return 'Ready-to-feed formula'
  const r = formulaRecipe(waterMl, mix)
  const measure = r.scoops ? `${r.scoops} ${scoopWord(r.scoops)}` : r.grams ? gramsText(r.grams) : null
  return `${measure ? `${measure} of ${mix.name}` : mix.name[0].toUpperCase() + mix.name.slice(1)} in ${formatMl(waterMl, unit)} of water`
}

/** Settings' line for it: "Bobbie · 1 scoop to 60 mL of water". */
export function formulaSummary(f: FormulaSettings | null | undefined, kcalPerOz: number, unit: VolumeUnit): string {
  if (!f) return 'Not set · for bottles made ahead with formula'
  if (f.kind === 'ready') return 'Ready to feed · nothing to mix'
  const mix = formulaMix(f, kcalPerOz)
  if (!mix) return f.kind === 'can' && f.waterMl ? `Type the water again for ${kcalPerOz} kcal/oz` : 'The scoop is missing'
  return `${f.kind === 'can' ? 'From the can' : mix.name} · 1 scoop to ${formatMl(mix.waterMl, unit)} of water`
}
