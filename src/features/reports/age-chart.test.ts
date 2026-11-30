import { describe, expect, it } from 'vitest'
import { ageTicks, ageWindowEnd, fullWindow, linesAround, pretermTicks, pretermWindow } from './age-chart'

describe('the growth chart by age', () => {
  it('runs a week past a newborn and a sixth past an older baby, never beyond two years', () => {
    expect(ageWindowEnd(1)).toBeCloseTo(1 + 7 / 30.4375, 6)
    expect(ageWindowEnd(9)).toBeCloseTo(10.5, 6)
    expect(ageWindowEnd(0)).toBe(0.5)
    expect(ageWindowEnd(23)).toBe(24)
  })
  it('fits the height to the lines around the measurements, one more each side', () => {
    // Lines at 10, 20, 30, 40, 50 (flat): a baby under the lowest sees the two lowest.
    const lines = (k: number) => 10 + k * 10
    expect(linesAround([5, 6], lines, 5)).toEqual([0, 1])
    // At 25: between lines 1 and 2, plus 0 and 3.
    expect(linesAround([25], lines, 5)).toEqual([0, 1, 2, 3])
    // Above the top: the two highest.
    expect(linesAround([60], lines, 5)).toEqual([3, 4])
    expect(linesAround([], lines, 3)).toEqual([0, 1, 2])
  })
  it('opens on the whole chart, birth to 3, 6, 12 or 24 months', () => {
    expect(fullWindow(1.5)).toBe(3)
    expect(fullWindow(2.9)).toBe(6)
    expect(fullWindow(11)).toBe(12)
    expect(fullWindow(30)).toBe(24)
    expect(ageTicks(3, true).map((t) => t.label)).toEqual(['Birth', '1 mo', '2 mo', '3 mo'])
  })
  it('counts weeks for the first months and months after, at most five ticks', () => {
    expect(ageTicks(1.63).map((t) => t.label)).toEqual(['Birth', '2 wk', '4 wk', '6 wk'])
    expect(ageTicks(10.5).map((t) => t.label)).toEqual(['Birth', '3 mo', '6 mo', '9 mo'])
    expect(ageTicks(24).length).toBeLessThanOrEqual(5)
  })
})

describe('the preterm chart by weeks of pregnancy', () => {
  it('opens from the even week at the birth to 40, 44 or 50 weeks', () => {
    expect(pretermWindow(28, 28, 34, false, 23)).toEqual({ from: 28, to: 40 })
    expect(pretermWindow(25.4, 25.4, 41, false, 23)).toEqual({ from: 24, to: 44 })
    // Born late preterm: the chart still starts by 28 weeks, so there is something to read the birth against.
    expect(pretermWindow(36, 36, 47, false, 23)).toEqual({ from: 28, to: 50 })
    expect(pretermWindow(22, 22.6, 23, false, 23)).toEqual({ from: 23, to: 40 })
  })
  it('zooms to the weeks the measurements span, at least four of them, never past 50', () => {
    expect(pretermWindow(28, 28, 34, true, 23)).toEqual({ from: 28, to: 35 })
    expect(pretermWindow(28, 30.5, 31, true, 23)).toEqual({ from: 30, to: 34 })
    expect(pretermWindow(28, 44, 49.9, true, 23)).toEqual({ from: 44, to: 50 })
  })
  it('ticks whole weeks, at most six, and names 40 weeks as the due date', () => {
    expect(pretermTicks(28, 40).map((t) => t.label)).toEqual(['28 wk', '32 wk', '36 wk', '40 wk · due'])
    expect(pretermTicks(28, 35).map((t) => t.label)).toEqual(['28 wk', '30 wk', '32 wk', '34 wk'])
    expect(pretermTicks(24, 50).map((t) => t.x)).toEqual([25, 30, 35, 40, 45, 50])
    expect(pretermTicks(30, 34).map((t) => t.x)).toEqual([30, 31, 32, 33, 34])
  })
})
