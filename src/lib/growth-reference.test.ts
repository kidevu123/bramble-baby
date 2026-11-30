import { describe, expect, it } from 'vitest'
import { describePlaced, percentileAt, placedLabel, referenceAt, valueOnLine } from './growth-reference'
import { ageBasis } from './preterm'
import { FENTON } from './science'

const at = (s: string) => new Date(`${s}T12:00:00`)
// Born Sep 18 at 28 weeks (196 days): due Dec 11; 50 weeks (350 days) is Feb 19.
const early = ageBasis({ birth_date: '2026-09-18' }, { bornAtDays: 196, nicu: null })
// The chart's table is not in every copy of the app (science/fenton.ts); `growth-reference.no-table.test.ts` covers a copy without it.
const withTable = FENTON !== null

describe('which growth chart a measurement is read against', () => {
  it.runIf(withTable)('is the preterm chart until 50 weeks for a baby born early, then the WHO standard from the due date', () => {
    expect(referenceAt(early, at('2026-09-18'))).toEqual({ ref: 'fenton', pmaDays: 196 })
    // Past the due date and still before 50 weeks: the preterm chart, which runs on to meet the WHO standard.
    expect(referenceAt(early, at('2027-01-10'))).toEqual({ ref: 'fenton', pmaDays: 310 })
    expect(referenceAt(early, at('2027-02-19'))).toEqual({ ref: 'fenton', pmaDays: 350 })
    const after = referenceAt(early, at('2027-02-20'))
    expect(after?.ref).toBe('who')
    expect(after && after.ref === 'who' ? after.months : NaN).toBeCloseTo(71 / 30.4375, 6)
  })
  it('is the WHO standard from the birth for a baby born at term', () => {
    expect(referenceAt('2026-09-18', at('2026-10-18'))).toEqual({ ref: 'who', months: 30 / 30.4375 })
  })
  it.runIf(withTable)('places a value on that chart, and nowhere without a sex or off the chart', () => {
    // 1.5 kg at 30 wk 5 d.
    const placed = percentileAt('weight', 'female', early, at('2026-10-07'), 1.5)
    expect(placed?.ref).toBe('fenton')
    expect(placed!.p).toBeGreaterThan(25)
    expect(placed!.p).toBeLessThan(85)
    expect(percentileAt('weight', null, early, at('2026-10-07'), 1.5)).toBeNull()
    // Born at 22 weeks: a length on the first day is before the chart has a row for it.
    const tiny = ageBasis({ birth_date: '2026-09-18' }, { bornAtDays: 154, nicu: null })
    expect(percentileAt('length', 'female', tiny, at('2026-09-18'), 28)).toBeNull()
    expect(percentileAt('weight', 'male', '2026-09-18', at('2026-10-18'), 4.5)?.ref).toBe('who')
  })
  it('says the place on the preterm chart without advice, and keeps the WHO wording', () => {
    expect(describePlaced({ p: 29.4, ref: 'fenton' })).toBe('29th percentile (Fenton)')
    expect(describePlaced({ p: 0.2, ref: 'fenton' })).toBe('below the 1st percentile (Fenton)')
    expect(describePlaced({ p: 1.6, ref: 'fenton' })).toBe('2nd percentile (Fenton)')
    expect(describePlaced({ p: 99.8, ref: 'fenton' })).toBe('above the 99th percentile (Fenton)')
    expect(describePlaced({ p: 11, ref: 'who' })).toBe('11th percentile (WHO)')
    expect(describePlaced({ p: 1.2, ref: 'who' })).toMatch(/^1st percentile · below the typical range/)
    expect(describePlaced(null)).toBe('')
    expect(placedLabel({ p: 29.4, ref: 'fenton' })).toBe('29th pct · Fenton')
    expect(placedLabel({ p: 0.2, ref: 'fenton' })).toBe('<1st pct · Fenton')
    expect(placedLabel({ p: 64, ref: 'who' })).toBe('64th pct')
    expect(placedLabel({ p: 99.9, ref: 'who' })).toBe('>99th pct')
    expect(placedLabel(null)).toBe('')
  })
  it.runIf(withTable)('draws a line only on the chart asked for, so a curve never jumps between charts', () => {
    expect(valueOnLine('fenton', 'weight', 'female', early, at('2026-10-07'), 50)).toBeGreaterThan(1)
    expect(valueOnLine('who', 'weight', 'female', early, at('2026-10-07'), 50)).toBeNull()
    expect(valueOnLine('fenton', 'weight', 'female', early, at('2027-03-01'), 50)).toBeNull()
    expect(valueOnLine('who', 'weight', 'female', early, at('2027-03-01'), 50)).toBeGreaterThan(5)
    // The two meet at 50 weeks: the day before and the day after are within a few grams' growth of each other.
    const before = valueOnLine('fenton', 'weight', 'female', early, at('2027-02-19'), 50)!
    const after = valueOnLine('who', 'weight', 'female', early, at('2027-02-20'), 50)!
    expect(Math.abs(after - before) / before).toBeLessThan(0.02)
  })
})
