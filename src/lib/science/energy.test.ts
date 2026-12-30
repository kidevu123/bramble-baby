import { describe, expect, it } from 'vitest'
import { averageEnergyNeed } from './energy'

/** FAO/WHO/UNU 2004, table 3.2: weight (kg), daily energy requirement (kcal a day), kcal per kg a day, by month. */
const BOYS: [number, number, number][] = [[4.58, 518, 113], [5.5, 570, 104], [6.28, 596, 95], [6.94, 569, 82], [7.48, 608, 81], [7.93, 639, 81], [8.3, 653, 79], [8.62, 680, 79], [8.89, 702, 79], [9.13, 731, 80], [9.37, 752, 80], [9.62, 775, 81]]
const GIRLS: [number, number, number][] = [[4.35, 464, 107], [5.14, 517, 101], [5.82, 550, 94], [6.41, 537, 84], [6.92, 571, 83], [7.35, 599, 82], [7.71, 604, 78], [8.03, 629, 78], [8.31, 652, 78], [8.55, 676, 79], [8.78, 694, 79], [9.0, 712, 79]]

describe('averageEnergyNeed', () => {
  it('gives the whole of the FAO/WHO table back, at the middle of each month', () => {
    for (const [sex, rows] of [['male', BOYS], ['female', GIRLS]] as const) {
      rows.forEach(([kg, kcal, perKg], m) => {
        const need = averageEnergyNeed(kg, m + 0.5, 30 * m + 15, sex)!
        expect(Math.abs(need - kcal), `${sex} month ${m}`).toBeLessThan(2)
        expect(Math.abs(need / kg - perKg), `${sex} month ${m} per kg`).toBeLessThan(1)
      })
    }
  })
  it('is within a tenth of the 2021 update by Butte et al. (PMC8575726, table 2, boys at the median)', () => {
    // month, WHO median weight of boys, kcal a day
    for (const [m, kg, kcal] of [[1, 4.47, 480], [2, 5.57, 594], [3, 6.38, 609], [4, 7.0, 579], [6, 7.93, 652], [9, 8.9, 714]]) {
      expect(Math.abs(averageEnergyNeed(kg, m, m * 30, 'male')! / kcal - 1), `month ${m}`).toBeLessThan(0.1)
    }
  })
  it('never jumps from one day to the next at one weight', () => {
    for (let d = 15; d < 364; d++) {
      const [a, b] = [d, d + 1].map((x) => averageEnergyNeed(5, x / 30.4375, x, 'male')!)
      expect(Math.abs(a - b)).toBeLessThan(4)
    }
  })
  it('takes the middle of both when boy or girl is not set, and has nothing outside its ages', () => {
    const [b, g, both] = [averageEnergyNeed(5, 2, 60, 'male')!, averageEnergyNeed(5, 2, 60, 'female')!, averageEnergyNeed(5, 2, 60, null)!]
    expect(both).toBeCloseTo((b + g) / 2, 6)
    expect(averageEnergyNeed(3.5, 0.4, 13, 'male')).toBeNull()
    expect(averageEnergyNeed(10, 12, 366, 'male')).toBeNull()
    expect(averageEnergyNeed(0, 2, 60, 'male')).toBeNull()
  })
})
