import { describe, expect, it } from 'vitest'
import type { Child } from './api/types'
import { buildDoctorReport, MAX_VISIT_DAYS, PATTERN_DAYS, reportText } from './doctor-report'
import type { EventSets } from './events'
import { ageBasis } from './preterm'
import { FENTON } from './science'
import { DEFAULT_UNITS } from './units'

const now = new Date('2026-10-09T15:00:00')
const child = { id: 1, first_name: 'Ada', birth_date: '2026-09-18' } as Child
const iso = (d: string) => new Date(d).toISOString()
const empty: EventSets = { sleep: [], feedings: [], changes: [], pumping: [], tummy: [], temperature: [], medication: [], notes: [], activities: [], milestones: [], contractions: [] }
const events: EventSets = {
  ...empty,
  feedings: [
    { id: 1, child: 1, start: iso('2026-10-09T06:00:00'), end: iso('2026-10-09T06:00:00'), type: 'breast milk', method: 'bottle', amount: 2, duration: '00:00:00', notes: '', tags: [] },
    { id: 2, child: 1, start: iso('2026-10-09T09:00:00'), end: iso('2026-10-09T09:20:00'), type: 'breast milk', method: 'both breasts', amount: null, duration: '00:20:00', notes: '', tags: [] },
    { id: 3, child: 1, start: iso('2026-10-08T07:00:00'), end: iso('2026-10-08T07:00:00'), type: 'formula', method: 'bottle', amount: 3, duration: '00:00:00', notes: '', tags: [] },
    { id: 4, child: 1, start: iso('2026-10-08T12:00:00'), end: iso('2026-10-08T12:00:00'), type: 'solid food', method: 'parent fed', amount: null, duration: '00:00:00', notes: '', tags: [] },
  ] as EventSets['feedings'],
  changes: [
    { id: 1, child: 1, time: iso('2026-10-09T07:00:00'), wet: true, solid: false, color: '', amount: null, notes: '', tags: [] },
    { id: 2, child: 1, time: iso('2026-10-09T12:00:00'), wet: true, solid: true, color: 'yellow', amount: null, notes: '', tags: [] },
    { id: 3, child: 1, time: iso('2026-10-08T12:00:00'), wet: true, solid: false, color: '', amount: null, notes: '', tags: [] },
  ] as EventSets['changes'],
  sleep: [{ id: 1, child: 1, start: iso('2026-10-09T01:00:00'), end: iso('2026-10-09T04:00:00'), nap: false, duration: '03:00:00', notes: '', tags: [] }] as EventSets['sleep'],
  pumping: [{ id: 1, child: 1, start: iso('2026-10-09T08:00:00'), end: iso('2026-10-09T08:20:00'), amount: 3, duration: '00:20:00', notes: '', tags: [] }] as EventSets['pumping'],
  temperature: [{ id: 1, child: 1, temperature: 99.1, time: iso('2026-10-08T13:00:00'), notes: '', tags: [] }, { id: 2, child: 1, temperature: 101.5, time: iso('2026-09-20T13:00:00'), notes: '', tags: [] }],
  medication: [{ id: 1, child: 1, name: 'Vitamin D', dosage: 1, dosage_unit: 'drop', time: iso('2026-10-09T08:30:00'), next_dose_interval: null, next_dose_time: null, notes: '', tags: [] }] as EventSets['medication'],
}
const growth = {
  weights: [
    { id: 1, child: 1, date: '2026-10-01', weight: 5.0, notes: '9:00 AM', tags: [] },
    { id: 2, child: 1, date: '2026-10-09', weight: 5.35, notes: '9:00 AM', tags: [] },
  ],
  heights: [{ id: 3, child: 1, date: '2026-10-01', height: 18.3, notes: '', tags: [] }],
  heads: [],
} as never

describe('buildDoctorReport', () => {
  const r = buildDoctorReport(events, growth, child, DEFAULT_UNITS, 'female', 20, 7, now)
  it('heads with the child and the range', () => {
    expect(r.child).toEqual({ name: 'Ada', birthDate: 'Sep 18, 2026', age: '3 wk', sex: 'female' })
    expect(r.range.days).toBe(7)
    expect(r.days).toHaveLength(7)
    expect(r.days[6].date.getDate()).toBe(9)
  })
  it('leads with growth: value, date, percentile, change in both units, gain per day against the goal', () => {
    expect(r.growth.map((g) => g.key)).toEqual(['weight', 'height'])
    expect(r.growth[0]).toMatchObject({ value: '5 lb 5.5 oz', date: 'Oct 9, 2026', change: '+5.6 oz (159 g) since Oct 1' })
    expect(r.growth[0].percentile).toMatch(/percentile/)
    expect(r.growth[1].change).toBeNull()
    expect(r.gain).toEqual({ sinceLast: '+159 g (5.6 oz) since Oct 1', week: '+159 g (5.6 oz) over the last 8 days', sinceGoal: null, perDay: '+20 g/day (0.7 oz)', verdict: "On the doctor's 20 g/day: +20 g/day (0.7 oz) over the last 8 days.", goal: 20 })
  })
  it('counts the gain from the day the goal was given, when it is recorded', () => {
    const since = buildDoctorReport(events, growth, child, DEFAULT_UNITS, 'female', 20, 7, now, '2026-10-01')
    expect(since.gain).toMatchObject({ sinceGoal: '+159 g (5.6 oz) since the goal was given on Oct 1 (2 weighings over 8 days)', perDay: '+20 g/day (0.7 oz)' })
    expect(since.gain!.verdict).toMatch(/^On the doctor's 20 g\/day: \+20 g\/day \(0\.7 oz\) since Oct 1/)
    expect(reportText(since)).toContain('Gain: +159 g (5.6 oz) since the goal was given on Oct 1')
  })
  it('averages over the whole days that carry each kind, with the age-typical band', () => {
    // A day later, Oct 8 and Oct 9 are both whole days.
    const next = buildDoctorReport(events, growth, child, DEFAULT_UNITS, 'female', 20, 7, new Date('2026-10-10T15:00:00'))
    expect(next.range.wholeDays).toBe(6)
    const by = Object.fromEntries(next.averages.map((a) => [a.key, a]))
    expect(by.feeds).toMatchObject({ value: '1.5', loggedDays: 2 }) // Oct 9: 2 milk feeds (solids do not count); Oct 8: 1
    expect(by.feeds.typical).toMatch(/\d+–\d+/)
    expect(by.bottle).toMatchObject({ value: '2.5 oz', loggedDays: 2 })
    // A day's nursing minutes carry no band: the science's band is minutes a side per feed.
    expect(by.nursing).toMatchObject({ value: '20 min', loggedDays: 1, typical: null })
    expect(by.wet).toMatchObject({ value: '1.5', loggedDays: 2 })
    // Oct 8 had a diaper and no dirty one: a day of zero dirty, not a day left out.
    expect(by.dirty).toMatchObject({ value: '0.5', loggedDays: 2 })
    expect(by.sleep).toMatchObject({ value: '3h', loggedDays: 1 })
    expect(by.pumped).toMatchObject({ value: '3 oz', loggedDays: 1, typical: null })
    expect(by.naps).toBeUndefined()
  })
  it('leaves today, still in progress, out of the averages but keeps it in the table', () => {
    const by = Object.fromEntries(r.averages.map((a) => [a.key, a]))
    expect(r.range.wholeDays).toBe(6)
    expect(by.feeds).toMatchObject({ value: '1', loggedDays: 1 }) // Oct 8 only; Oct 9's two so far are not a day
    expect(by.wet).toMatchObject({ value: '1', loggedDays: 1 })
    expect(by.dirty).toMatchObject({ value: '0', loggedDays: 1 })
    expect(by.sleep).toBeDefined()
    expect(r.days[6]).toMatchObject({ feeds: 2, wet: 2, dirty: 1 })
    // 8 feeds a day on Oct 3–8 and 2 by 7 AM on Oct 9: 8 a day, not 7.1
    const feedings = [] as EventSets['feedings']
    let id = 1
    const feed = (d: number, h: number) => ({ id: id++, child: 1, start: iso(`2026-10-0${d}T${String(h).padStart(2, '0')}:00:00`), end: iso(`2026-10-0${d}T${String(h).padStart(2, '0')}:00:00`), type: 'breast milk', method: 'bottle', amount: 3, duration: '00:00:00', notes: '', tags: [] }) as EventSets['feedings'][number]
    for (let d = 3; d <= 8; d++) for (let k = 0; k < 8; k++) feedings.push(feed(d, 1 + k * 3))
    feedings.push(feed(9, 1), feed(9, 4))
    const morning = buildDoctorReport({ ...empty, feedings }, undefined, child, DEFAULT_UNITS, null, null, 7, new Date('2026-10-09T07:00:00'))
    expect(morning.averages.find((a) => a.key === 'feeds')).toMatchObject({ value: '8', loggedDays: 6 })
  })
  it('averages dirty diapers over every day with a diaper and naps over every day with sleep', () => {
    // Oct 3–9: six wet diapers a day, one dirty on Oct 3 only; a nap on Oct 3 only, night sleep every day.
    const changes = [] as EventSets['changes']
    const sleep = [] as EventSets['sleep']
    let id = 1
    for (let d = 3; d <= 9; d++) {
      for (let k = 0; k < 6; k++) changes.push({ id: id++, child: 1, time: iso(`2026-10-0${d}T${String(6 + k * 2).padStart(2, '0')}:00:00`), wet: true, solid: d === 3 && k === 0, color: '', amount: null, notes: '', tags: [] } as EventSets['changes'][number])
      sleep.push({ id: id++, child: 1, start: iso(`2026-10-0${d}T00:30:00`), end: iso(`2026-10-0${d}T05:30:00`), nap: false, duration: '05:00:00', notes: '', tags: [] } as EventSets['sleep'][number])
    }
    sleep.push({ id: id++, child: 1, start: iso('2026-10-03T13:00:00'), end: iso('2026-10-03T14:00:00'), nap: true, duration: '01:00:00', notes: '', tags: [] } as EventSets['sleep'][number])
    const rep = buildDoctorReport({ ...empty, changes, sleep }, undefined, child, DEFAULT_UNITS, null, null, 7, new Date('2026-10-10T08:00:00'))
    const by = Object.fromEntries(rep.averages.map((a) => [a.key, a]))
    expect(by.dirty).toMatchObject({ value: '0', loggedDays: 6 }) // Oct 4–9 (Oct 3 is outside the 6 whole days): no dirty one
    expect(by.naps).toBeUndefined() // no nap in those days
    expect(by.wet).toMatchObject({ value: '6', loggedDays: 6 })
    const rep8 = buildDoctorReport({ ...empty, changes, sleep }, undefined, child, DEFAULT_UNITS, null, null, 8, new Date('2026-10-10T08:00:00'))
    const by8 = Object.fromEntries(rep8.averages.map((a) => [a.key, a]))
    expect(by8.dirty).toMatchObject({ value: '0.1', loggedDays: 7 }) // 1 dirty over Oct 3–9
    expect(by8.naps).toMatchObject({ value: '0.1', loggedDays: 7 })
  })
  it('lists only the health entries inside the range', () => {
    expect(r.temperatures).toHaveLength(1)
    expect(r.temperatures[0]).toMatchObject({ value: '99.1°F', level: 'normal' })
    expect(r.medicines).toEqual([{ at: new Date('2026-10-09T08:30:00'), name: 'Vitamin D', dose: '1 drop' }])
  })
  it('renders as plain text for sharing', () => {
    const text = reportText(r)
    expect(text).toContain('Ada · born Sep 18, 2026 · 3 wk · girl')
    expect(text).toContain('Weight: 5 lb 5.5 oz on Oct 9, 2026')
    expect(text).toContain('Per day: +20 g/day (0.7 oz) (goal 20 g/day)')
    expect(text).toContain('Feeds a day: 1 (typical')
    expect(text).toContain('Oct 9 · 2 · 2 oz · 2/1 · 3h · 3 oz')
    expect(text).toContain('Oct 3 · 0 · – · 0/0 · – · –')
    expect(text).toContain('Vitamin D 1 drop')
  })
  it('counts the calories by bottle, per kg by the weighing that applied, against the doctor goal', () => {
    const fed = { ...events, feedings: [...events.feedings, { id: 5, child: 1, start: iso('2026-10-08T15:00:00'), end: iso('2026-10-08T15:00:00'), type: 'fortified breast milk', method: 'bottle', amount: 2, duration: '00:00:00', notes: '', tags: ['kcal:24'] }] as EventSets['feedings'] }
    const rep = buildDoctorReport(fed, growth, child, DEFAULT_UNITS, 'female', 20, 7, now, null, child.birth_date, { goal: 120, fortify: null })
    const oct8 = rep.days.find((d) => d.date.getDate() === 8)!
    // 3 oz of formula at 20 and 2 oz fortified to 24: 108 kcal, over 5 lb (2.27 kg) from Oct 1
    expect(oct8.kcal).toBeCloseTo(108, 5)
    expect(oct8.kcalPerKg).toBeCloseTo(108 / 2.268, 0)
    const avg = rep.averages.find((a) => a.key === 'kcalkg')!
    expect(avg.label).toBe('kcal per kg a day (goal 120)')
    expect(avg.value).toBe('48')
    // 2.27 kg at 20 days: 88.6 × 2.27 − 99.4 burned and 176 for growing, 122 kcal per kg
    expect(avg.typical).toBe('122 for this age and weight')
    expect(avg.band).toBeNull()
    expect(rep.averages.find((a) => a.key === 'kcal')?.value).toBe('108 kcal')
  })
  it('runs from the last visit to this one, with the gain the doctor compares and the chart against the goal', () => {
    const visit = buildDoctorReport(events, growth, child, DEFAULT_UNITS, 'female', 20, { lastVisit: new Date('2026-10-01T00:00:00'), thisVisit: new Date('2026-10-09T00:00:00') }, now)
    expect(visit.range.visit).toEqual({ last: new Date('2026-10-01T00:00:00'), this: new Date('2026-10-09T00:00:00') })
    expect(visit.range.days).toBe(9)
    // the weighing on the visit day is the one it starts from: 5.0 → 5.35 lb is +159 g over 8 days = 20 g/day
    expect(visit.visitGain).toMatchObject({ grams: 159, days: 8, perDay: 20, vsGoal: "on the doctor's 20 g/day" })
    expect(visit.visitGain?.from.value).toBe('5 lb')
    expect(visit.chart?.weights.map((w) => w.value)).toEqual([5, 5.35])
    expect(visit.chart?.goal?.gramsPerDay).toBe(20)
    expect(visit.chart?.goal?.to.value).toBeGreaterThan(5.35)
    expect(visit.chart?.curves.map((c) => c.label)).toEqual(['2nd', '50th', '98th'])
    expect(reportText(visit)).toContain('Since the visit on Oct 1')
    expect(reportText(visit)).toContain('Since the last visit: 5 lb (Oct 1) → 5 lb 5.5 oz (Oct 9), +159 g over 8 days = 20 g/day, on the doctor\'s 20 g/day')
    // a goal missed by more than a tenth says by how much
    expect(buildDoctorReport(events, growth, child, DEFAULT_UNITS, 'female', 30, { lastVisit: new Date('2026-10-01T00:00:00'), thisVisit: new Date('2026-10-09T00:00:00') }, now).visitGain?.vsGoal).toBe("10 g/day short of the doctor's 30")
    // no sex: no curves, the rest stands
    expect(buildDoctorReport(events, growth, child, DEFAULT_UNITS, null, null, { lastVisit: new Date('2026-10-01T00:00:00'), thisVisit: new Date('2026-10-09T00:00:00') }, now).chart?.curves).toEqual([])
  })

  it('never runs past today nor longer than a page holds', () => {
    const future = buildDoctorReport(events, growth, child, DEFAULT_UNITS, null, null, { lastVisit: new Date('2026-10-01T00:00:00'), thisVisit: new Date('2026-10-20T00:00:00') }, now)
    expect(future.range.to).toEqual(new Date('2026-10-09T00:00:00'))
    const older = { ...child, birth_date: '2025-12-01' } as Child
    const long = buildDoctorReport(events, growth, older, DEFAULT_UNITS, null, null, { lastVisit: new Date('2026-01-01T00:00:00'), thisVisit: new Date('2026-10-09T00:00:00') }, now)
    expect(long.range.days).toBe(MAX_VISIT_DAYS)
    expect(long.weeks.length).toBe(13)
    // no days before the birth: they were never logged because there was nobody to log
    const young = buildDoctorReport(events, growth, child, DEFAULT_UNITS, null, null, { lastVisit: new Date('2026-08-01T00:00:00'), thisVisit: now }, now)
    expect(young.range.from).toEqual(new Date('2026-09-18T00:00:00'))
  })

  it('folds a long window into weeks averaged over the days logged, with the latest weighing of each', () => {
    const r = buildDoctorReport(events, growth, child, DEFAULT_UNITS, 'female', 20, { lastVisit: new Date('2026-09-18T00:00:00'), thisVisit: new Date('2026-10-09T00:00:00') }, now)
    expect(r.weeks.map((w) => [w.from.getDate(), w.to.getDate(), w.loggedDays])).toEqual([[18, 24, 0], [25, 1, 0], [2, 8, 1]])
    const last = r.weeks[2]
    expect(last.feeds).toBe(1) // Oct 8 alone: one bottle (the solid food is not a feed); Oct 9 is today, still in progress
    expect(last.wet).toBe(1)
    expect(last.weight).toBeNull()
    expect(r.weeks[1].weight?.value).toBe('5 lb')
    expect(reportText(r)).toContain('WEEK BY WEEK')
  })

  it('carries each average as a number with its band, for drawing it against the range', () => {
    const feeds = r.averages.find((a) => a.key === 'feeds')!
    expect(feeds.num).toBeGreaterThan(0)
    expect(feeds.band![0]).toBeLessThan(feeds.band![1])
    expect(feeds.typical).toBe(`${feeds.band![0]}–${feeds.band![1]}`)
    // In the NICU nothing is compared with an age: no band to draw either.
    const held = buildDoctorReport(events, growth, child, DEFAULT_UNITS, 'female', 20, 7, now, undefined, { birth: '2026-09-18', due: null, nicu: { since: '2026-09-18', home: null } } as never)
    expect(held.averages.every((a) => a.band === null)).toBe(true)
  })

  it('draws the weight against the WHO standard and says so', () => {
    expect(r.chart!.reference).toBe('who')
    expect(r.chart!.referenceText).toBe('WHO 2nd–98th percentile, 50th')
    expect(r.chart!.curves.map((c) => [c.label, c.role])).toEqual([['2nd', 'low'], ['50th', 'mid'], ['98th', 'high']])
  })

  it.runIf(FENTON !== null)('draws a baby born early against the preterm chart until 50 weeks, and says which chart', () => {
    // Born at 30 weeks: Oct 9 is 33 weeks. 5.35 lb (2.43 kg) there is high on the preterm chart, and has a place on it.
    const early = buildDoctorReport(events, growth, child, DEFAULT_UNITS, 'female', 20, 7, now, undefined, ageBasis(child, { bornAtDays: 210, nicu: null }))
    expect(early.chart!.reference).toBe('fenton')
    expect(early.chart!.referenceText).toMatch(/^Fenton \d{4} preterm chart, 3rd–97th percentile, 50th$/)
    expect(early.chart!.curves.map((c) => c.label)).toEqual(['3rd', '50th', '97th'])
    const [low, mid, high] = early.chart!.curves.map((c) => c.points[c.points.length - 1].value)
    expect(low).toBeLessThan(mid)
    expect(mid).toBeLessThan(high)
    expect(early.growth.find((g) => g.key === 'weight')!.percentile).toMatch(/percentile \(Fenton\)$/)
    expect(reportText(early)).toMatch(/Weight: .* percentile \(Fenton\)/)
  })

  it('works out the intake per kilogram from each day\u2019s bottles and the weight that applied', () => {
    // Oct 8: one 3 oz bottle (88.7 mL) at 5.0 lb (2.268 kg) is 39 mL/kg. Nursing is logged too, so no band is claimed.
    const mlkg = r.averages.find((a) => a.key === 'mlkg')!
    expect(Math.round(mlkg.num)).toBe(39)
    expect(mlkg.value).toBe('39 mL/kg')
    expect(mlkg.band).toBeNull()
    expect(mlkg.typical).toBe('bottles only; nursing not counted')
    // Bottles only, past two weeks old: the 150–180 mL/kg range applies.
    const bottlesOnly = buildDoctorReport({ ...events, feedings: events.feedings.filter((f) => f.method === 'bottle') }, growth, child, DEFAULT_UNITS, 'female', 20, 7, now)
    expect(bottlesOnly.averages.find((a) => a.key === 'mlkg')!.band).toEqual([150, 180])
  })

  it('lists the weighings the chart plots, each with its change since the one before', () => {
    expect(r.weighings.map((w) => [w.value, w.grams, w.perDay, w.timed])).toEqual([
      ['5 lb', null, null, true],
      ['5 lb 5.5 oz', 159, 20, true],
    ])
  })

  it('starts from the first weighing of the visit day and keeps that day in order', () => {
    // The office's weight in the morning and the scale at home that evening: both on the last-visit day.
    const two = {
      weights: [
        { id: 1, child: 1, date: '2026-10-01', weight: 5.0, notes: '9:00 AM', tags: [] },
        { id: 2, child: 1, date: '2026-10-01', weight: 5.05, notes: '6:00 PM', tags: [] },
        { id: 3, child: 1, date: '2026-10-05', weight: 5.2, notes: '9:00 AM', tags: [] },
        { id: 4, child: 1, date: '2026-10-09', weight: 5.35, notes: '9:00 AM', tags: [] },
      ],
      heights: [],
      heads: [],
    } as never
    const v = buildDoctorReport(empty, two, child, DEFAULT_UNITS, 'female', 20, { lastVisit: new Date('2026-10-01T00:00:00'), thisVisit: new Date('2026-10-09T00:00:00') }, now)
    const times = v.chart!.weights.map((w) => w.at.getTime())
    expect(times).toEqual([...times].sort((a, b) => a - b))
    expect(times).toHaveLength(4)
    expect(v.weighings.every((w) => w.grams === null || w.grams > 0)).toBe(true)
    expect(v.visitGain?.from.value).toBe('5 lb')
  })

  it('places a late feed inside its row on the day the clocks change', () => {
    // 11:30 PM on Nov 1, 2026: where clocks go back that day, 24.5 hours after its midnight.
    const feedings = [{ id: 1, child: 1, start: iso('2026-11-01T23:30:00'), end: iso('2026-11-01T23:30:00'), type: 'breast milk', method: 'bottle', amount: 2, duration: '00:00:00', notes: '', tags: [] }] as EventSets['feedings']
    const rep = buildDoctorReport({ ...empty, feedings }, undefined, child, DEFAULT_UNITS, null, null, 3, new Date('2026-11-02T10:00:00'))
    expect(rep.pattern[1].feeds).toEqual([23.5])
  })

  it('lays the latest days out hour by hour for the daily pattern', () => {
    expect(r.pattern).toHaveLength(7)
    const today = r.pattern[6]
    expect(today.sleep).toEqual([[1, 4]])
    expect(today.feeds).toEqual([6, 9]) // the bottle and the nursing; solids are not a feed here
    expect(today.wet).toEqual([7])
    expect(today.dirty).toEqual([12]) // wet and dirty counts as dirty: one mark a change
    expect(r.pattern[5].feeds).toEqual([7])
    expect(r.pattern[0]).toMatchObject({ sleep: [], feeds: [], wet: [], dirty: [] })
    // A sleep across midnight is cut at the day's edge, on both days.
    const over = buildDoctorReport({ ...empty, sleep: [{ id: 9, child: 1, start: iso('2026-10-08T22:30:00'), end: iso('2026-10-09T05:00:00'), nap: false, duration: '06:30:00', notes: '', tags: [] }] as EventSets['sleep'] }, growth, child, DEFAULT_UNITS, null, null, 7, now)
    expect(over.pattern[5].sleep).toEqual([[22.5, 24]])
    expect(over.pattern[6].sleep).toEqual([[0, 5]])
    // A long window keeps the latest four weeks, so a row stays readable on one page.
    const long = buildDoctorReport(empty, growth, { ...child, birth_date: '2026-07-01' } as Child, DEFAULT_UNITS, null, null, { lastVisit: new Date('2026-08-01T00:00:00'), thisVisit: now }, now)
    expect(long.pattern).toHaveLength(PATTERN_DAYS)
    expect(long.pattern[PATTERN_DAYS - 1].date.getDate()).toBe(9)
  })

  it('copes with no growth and an expecting child', () => {
    const bare = buildDoctorReport(empty, undefined, child, DEFAULT_UNITS, null, null, 14, now)
    expect(bare.growth).toEqual([])
    expect(bare.gain).toBeNull()
    expect(bare.averages.map((a) => a.key)).toEqual(['feeds', 'wet', 'dirty', 'sleep'])
    expect(buildDoctorReport(empty, undefined, { ...child, birth_date: '2026-12-01' } as Child, DEFAULT_UNITS, null, null, 7, now).averages).toEqual([])
  })
})
