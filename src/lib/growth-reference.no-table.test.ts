/**
 * A copy of the app without the preterm chart's table (the public copy: the chart's authors give the numbers out on
 * request, so they are not in it). A baby born early is then read as before the chart was added: no percentile
 * before the due date, the WHO standard by corrected age from it.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('./science/fenton-data', () => ({ FENTON: null }))

const { percentileAt, referenceAt, valueOnLine } = await import('./growth-reference')
const { ageBasis } = await import('./preterm')
const { growthPercentile, growthPercentileLabel } = await import('./reports')
const { FENTON, fentonCovers, fentonPercentile, fentonValueAtPercentile } = await import('./science')
const { DEFAULT_UNITS } = await import('./units')

const at = (s: string) => new Date(`${s}T12:00:00`)
// Born Sep 18 at 28 weeks: due Dec 11.
const early = ageBasis({ birth_date: '2026-09-18' }, { bornAtDays: 196, nicu: null })

describe('without the preterm chart’s table', () => {
  it('has no table and answers nothing from it', () => {
    expect(FENTON).toBeNull()
    expect(fentonCovers('weight', 200)).toBe(false)
    expect(fentonPercentile('weight', 'female', 200, 1)).toBeNaN()
    expect(fentonValueAtPercentile('weight', 'female', 200, 50)).toBeNaN()
  })
  it('gives a baby born early no chart before the due date and the WHO standard from it', () => {
    expect(referenceAt(early, at('2026-10-07'))).toBeNull()
    expect(percentileAt('weight', 'female', early, at('2026-10-07'), 1.5)).toBeNull()
    expect(valueOnLine('fenton', 'weight', 'female', early, at('2026-10-07'), 50)).toBeNull()
    // A month after the due date (44 weeks): the WHO standard, counted from the due date.
    expect(referenceAt(early, at('2027-01-11'))).toEqual({ ref: 'who', months: 31 / 30.4375 })
    expect(percentileAt('weight', 'female', early, at('2027-01-11'), 4)?.ref).toBe('who')
  })
  it('labels a growth entry as it did before the chart was added', () => {
    const w = { id: 1, child: 1, date: '2026-10-07', weight: 3.3, notes: null, tags: [] }
    expect(growthPercentile(w, early, 'male', DEFAULT_UNITS)).toBeNaN()
    expect(growthPercentileLabel(w, early, 'male', DEFAULT_UNITS)).toBe('')
    const after = { ...w, date: '2027-01-11', weight: 9 }
    expect(growthPercentile(after, early, 'male', DEFAULT_UNITS)).toBe(growthPercentile(after, '2026-12-11', 'male', DEFAULT_UNITS))
    expect(growthPercentileLabel(after, early, 'male', DEFAULT_UNITS)).toMatch(/^(\d+(st|nd|rd|th)|<1st|>99th) pct$/)
  })
})
