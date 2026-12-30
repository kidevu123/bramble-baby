import { describe, expect, it } from 'vitest'
import { formulaMix, formulaProblem, formulaRecipe, formulaSummary, LABEL_WATER_ML, mixText, NAMED_FORMULAS, wholeScoops } from './formula'
import { strengthToSave } from './calories'
import { batchesToStartOn, batchStrength, feedTypeOf, sameStrength, tapBatch } from './milk'
import { ML_PER_OZ } from './units'

const kcal = (scoops: number, waterMl: number, p: (typeof NAMED_FORMULAS)[number]) => ((scoops * p.gPerScoop * p.kcalPerG) / (waterMl + scoops * p.gPerScoop * p.mlPerG)) * ML_PER_OZ

describe('formula made ahead', () => {
  it('one level scoop to 60 mL of water is 20 kcal/oz for every formula offered by name', () => {
    expect(NAMED_FORMULAS.map((p) => p.id)).toEqual(['bobbie', 'enfamil-ar', 'enfamil-gentlease'])
    for (const p of NAMED_FORMULAS) expect(kcal(1, LABEL_WATER_ML, p)).toBeCloseTo(20, 0)
    for (const p of NAMED_FORMULAS) expect(Math.abs(kcal(1, LABEL_WATER_ML, p) - 20)).toBeLessThan(0.5)
  })

  it("a stronger one follows the maker's own table (Mead Johnson 476, Gentlease: 1 scoop to 53, 48 and 44 mL)", () => {
    const water = (k: number) => Math.round(formulaMix({ kind: 'enfamil-gentlease' }, k)!.waterMl)
    expect([water(22), water(24), water(26)]).toEqual([53, 48, 44])
    // and what it comes to is what the table says it yields
    expect(formulaRecipe(48, formulaMix({ kind: 'enfamil-gentlease' }, 24)!).ml).toBeCloseTo(55, 0)
  })

  it("refuses a strength the maker rules out, and never guesses another can's scoop", () => {
    expect(formulaProblem({ kind: 'enfamil-ar' }, 26)).toMatch(/not be mixed stronger than 24/)
    expect(formulaMix({ kind: 'enfamil-ar' }, 26)).toBeNull()
    expect(formulaProblem({ kind: 'can' })).toMatch(/one level scoop goes into/)
    expect(formulaMix({ kind: 'can' })).toBeNull()
    expect(formulaMix(null)).toBeNull()
    expect(formulaMix({ kind: 'can', waterMl: 30, scoopG: 4.4 })).toMatchObject({ waterMl: 30, scoopG: 4.4, ready: false })
  })

  it('five bottles of 120 mL are ten scoops, 2 oz bottles are whole scoops too, and part of a scoop is never written', () => {
    const mix = formulaMix({ kind: 'bobbie' })!
    expect(formulaRecipe(600, mix)).toMatchObject({ scoops: 10 })
    expect(formulaRecipe(600, mix).grams).toBeCloseTo(86, 5)
    expect(formulaRecipe(600, mix).ml).toBeCloseTo(667.1, 1)
    for (const oz of [2, 4, 6, 8, 20, 30]) expect(formulaRecipe(oz * ML_PER_OZ, mix).scoops).toBe(oz / 2)
    const odd = formulaRecipe(450, mix)
    expect(odd.scoops).toBeNull()
    expect(odd.grams).toBeCloseTo(64.5, 5)
    // For every amount: whole scoops to within 2 %, or none at all.
    for (let ml = 30; ml <= 1200; ml += 5) {
      const r = formulaRecipe(ml, mix)
      if (r.scoops) expect(Math.abs((r.scoops * 60) / ml - 1)).toBeLessThan(0.0205)
    }
  })

  it('offers the nearest amount that is whole scoops', () => {
    const mix = formulaMix({ kind: 'bobbie' })!
    expect(wholeScoops(90, 5, mix)).toEqual({ eachMl: 96, scoops: 8 })
    expect(formulaRecipe(96 * 5, mix).scoops).toBe(8)
    expect(wholeScoops(10, 1, mix)).toEqual({ eachMl: 60, scoops: 1 })
  })

  it('says what went in', () => {
    const mix = formulaMix({ kind: 'bobbie' })!
    expect(mixText(120, mix, 'ml')).toBe('2 scoops of Bobbie in 120 mL of water')
    expect(mixText(90, mix, 'ml')).toBe('12.9 g of Bobbie in 90 mL of water')
    expect(mixText(45, formulaMix({ kind: 'can', waterMl: 30 })!, 'ml')).toBe('Formula in 45 mL of water')
    expect(mixText(120, formulaMix({ kind: 'ready' })!, 'ml')).toBe('Ready-to-feed formula')
    expect(formulaSummary({ kind: 'bobbie' }, 20, 'ml')).toBe('Bobbie · 1 scoop to 60 mL of water')
    expect(formulaSummary({ kind: 'bobbie' }, 20, 'oz')).toBe('Bobbie · 1 scoop to 2 oz of water')
  })

  it('is logged as formula, at the strength it was made to, and is never poured with breast milk', () => {
    expect([feedTypeOf({ formula: true, kcal_per_oz: 22 }), feedTypeOf({ kcal_per_oz: 24 }), feedTypeOf({})]).toEqual(['formula', 'fortified breast milk', 'breast milk'])
    const tracking = { goal: null, fortify: null, formulaKcal: 22 }
    // Made at the can's 20 last night: today's stronger recipe does not rewrite it.
    expect(strengthToSave('formula', { tracking, picked: null, madeFormula: true, edited: null })).toBeNull()
    expect(strengthToSave('formula', { tracking, picked: 24, madeFormula: true, edited: null })).toBe(24)
    expect(strengthToSave('formula', { tracking, picked: null, edited: null })).toBe(22)
    const batch = (id: number, extra: object) => ({ id, kind: 'batch' as const, status: 'stored' as const, ...extra }) as never
    const list = [batch(1, { formula: true }), batch(2, {}), batch(3, { formula: true })]
    expect(sameStrength(list[0], list[1])).toBe(false)
    expect(batchesToStartOn(list)).toEqual([1, 3])
    expect(tapBatch([1, 3], 2, list)).toEqual([2])
    expect([batchStrength({ formula: true }), batchStrength({ formula: true, kcal_per_oz: 22 }), batchStrength({})]).toEqual(['formula', 'formula · 22 kcal/oz', 'plain milk'])
  })
})

describe('a can typed in, when the strength changes', () => {
  it('asks for the water again: water typed for 20 does not make 24', () => {
    const can = { kind: 'can', waterMl: 60 }
    expect(formulaMix(can, 20)?.waterMl).toBe(60)
    expect(formulaMix(can, 24)).toBeNull()
    expect(formulaProblem(can, 24)).toMatch(/mixed to 24 now.*doctor's recipe/)
    expect(formulaSummary(can, 24, 'ml')).toBe('Type the water again for 24 kcal/oz')
    const strong = { kind: 'can', waterMl: 48, waterKcal: 24 }
    expect(formulaMix(strong, 24)?.waterMl).toBe(48)
    expect(formulaMix(strong, 20)).toBeNull()
    expect(formulaProblem(strong, 20)).toMatch(/typed for 24 kcal\/oz.*from the can/)
  })
})
