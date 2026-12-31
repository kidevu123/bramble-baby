import { describe, expect, it } from 'vitest'
import { dayKey, dayOf } from './view-state'

describe('the day History opens on', () => {
  const night = new Date(2026, 9, 21, 0, 30)
  it('is today from midnight, as on Home', () => {
    expect(dayOf({ view: 'day', cat: 'overview', span: 7, day: null }, night)).toEqual(new Date(2026, 9, 21))
  })
  it('a day paged to is kept, today is not, so tomorrow opens on tomorrow', () => {
    expect(dayKey(new Date(2026, 9, 20), night)).toBe('2026-10-20')
    expect(dayKey(new Date(2026, 9, 21), night)).toBeNull()
  })
})
