import { describe, expect, it } from 'vitest'
import { calorieTracking, dayCalories, feedKcal, feedStrength, judgeCalories, kcalOf, mlForGoal, needFor, strengthToSave, weightForDay, withKcalTag } from './calories'
import type { FortifySettings } from './fortify'

const fortify: FortifySettings = { kcalPerOz: 24, with: 'powder', powder: 'standard' }
const bottle = (type: 'breast milk' | 'formula' | 'fortified breast milk', amount: number, tags: string[] = []) => ({ type, method: 'bottle' as const, amount, tags })

describe('calories', () => {
  it('reads and writes the strength tag beside the others', () => {
    expect(withKcalTag(['caregiver:sam', 'kcal:22'], 24)).toEqual(['caregiver:sam', 'kcal:24'])
    expect(withKcalTag(['caregiver:sam', 'kcal:22'], null)).toEqual(['caregiver:sam'])
    expect(kcalOf(['kcal:24'])).toBe(24)
    expect(kcalOf(['kcal:x'])).toBeNull()
  })

  it('counts plain milk and formula at 20, fortified at its tag, else the household strength', () => {
    expect(feedStrength(bottle('breast milk', 60))).toEqual({ kcalPerOz: 20, unknown: false })
    expect(feedStrength(bottle('fortified breast milk', 60, ['kcal:26']), fortify)?.kcalPerOz).toBe(26)
    expect(feedStrength(bottle('fortified breast milk', 60), fortify)?.kcalPerOz).toBe(24)
    expect(feedStrength(bottle('fortified breast milk', 60))).toEqual({ kcalPerOz: 20, unknown: true })
    expect(feedStrength({ type: 'breast milk', method: 'left breast', tags: [] })).toBeNull()
    expect(feedKcal(bottle('fortified breast milk', 3, ['kcal:24']), 'oz')).toBeCloseTo(72, 5)
    expect(feedKcal(bottle('breast milk', 90), 'ml')).toBeCloseTo(60.9, 1)
  })

  it('adds up a day, and says when nursing leaves calories out', () => {
    const d = dayCalories([bottle('fortified breast milk', 3, ['kcal:24']), bottle('formula', 2), { type: 'breast milk', method: 'both breasts', amount: null, tags: [] }], 'oz', fortify)
    expect(d.kcal).toBeCloseTo(112, 5)
    expect(d.bottles).toBe(2)
    expect(d.nursing).toBe(true)
  })

  it('judges only against the doctor goal, and never with nursing', () => {
    expect(judgeCalories(110, 120, false)).toBe('under')
    expect(judgeCalories(116, 120, false)).toBe('met')
    expect(judgeCalories(110, 120, true)).toBeNull()
    expect(judgeCalories(110, null, false)).toBeNull()
  })

  it('takes the weighing that applied that day', () => {
    const w = [{ kg: 2.5, at: new Date(2026, 9, 1) }, { kg: 2.7, at: new Date(2026, 9, 10) }]
    expect(weightForDay(w, new Date(2026, 9, 5))).toBe(2.5)
    expect(weightForDay(w, new Date(2026, 8, 20))).toBe(2.5)
    expect(weightForDay(w, new Date(2026, 9, 12))).toBe(2.7)
    // 120 kcal/kg for 2.7 kg at 24 kcal/oz: about 399 mL a day.
    expect(mlForGoal(120, 2.7, 24)).toBeCloseTo(399, 0)
  })

  it('is off unless switched on (a household that set a goal or a recipe before the switch counts as on)', () => {
    expect(calorieTracking({})).toBeNull()
    expect(calorieTracking({ caloriesOn: false, calorieGoal: 150, fortify })).toBeNull()
    expect(calorieTracking({ calorieGoal: 150 })).toEqual({ goal: 150, fortify: null, formulaKcal: 20 })
    expect(calorieTracking({ caloriesOn: true, formulaKcalPerOz: 24 })?.formulaKcal).toBe(24)
    expect(calorieTracking({ caloriesOn: true, formulaKcalPerOz: 99 })?.formulaKcal).toBe(20)
  })

  it('tags a bottle with the strength it was mixed at, and never rewrites an edited one', () => {
    const on = calorieTracking({ caloriesOn: true, fortify, formulaKcalPerOz: 22 })
    const plainFormula = calorieTracking({ caloriesOn: true })
    expect(strengthToSave('fortified breast milk', { tracking: on, picked: null, edited: null })).toBe(24)
    expect(strengthToSave('fortified breast milk', { tracking: on, picked: 26, edited: null })).toBe(26)
    expect(strengthToSave('formula', { tracking: on, picked: null, edited: null })).toBe(22)
    expect(strengthToSave('formula', { tracking: plainFormula, picked: null, edited: null })).toBeNull()
    // an old 20 kcal/oz formula bottle edited after the recipe went to 22 stays 20 (untagged)
    expect(strengthToSave('formula', { tracking: on, picked: null, edited: { type: 'formula', tags: [] } })).toBeNull()
    expect(strengthToSave('fortified breast milk', { tracking: on, picked: null, edited: { type: 'fortified breast milk', tags: ['kcal:22'] } })).toBe(22)
    expect(strengthToSave('breast milk', { tracking: on, picked: null, edited: null })).toBeNull()
    expect(strengthToSave('fortified breast milk', { tracking: null, picked: null, edited: null })).toBeNull()
  })
})

describe('needFor', () => {
  const age = { ageMonths: 2, dayOfLife: 60 }
  it("is the doctor's goal at this weight when there is one, with the average beside it", () => {
    const need = needFor(2.722, age, 'female', 150)!
    expect(need).toMatchObject({ from: 'doctor' })
    expect(need.kcal).toBeCloseTo(408, 0)
    // 88.6 × 2.722 − 99.4 burned, and (161 + 134) / 2 for growing at two months
    expect(need.average).toBeCloseTo(289, 0)
  })
  it('is the average without a goal, and nothing by age while in the NICU or before the due date', () => {
    expect(needFor(5, age, 'female', null)).toMatchObject({ from: 'average' })
    expect(needFor(2, { ...age, hold: 'nicu' }, 'female', null)).toBeNull()
    expect(needFor(2, { ...age, hold: 'nicu' }, 'female', 120)).toEqual({ kcal: 240, from: 'doctor', average: null })
    expect(needFor(null, age, 'female', 120)).toBeNull()
  })
})
