import { describe, expect, it } from 'vitest'
import cases from '../../server/testdata/calendar-days.json'
import { applied, birthdays, countdown, softWords, dayKey, daysOf, detach, fresh, fromLocal, inverse, landing, layoutDay, membersOf, moved, occurrences, onDay, retime, STICKERS, tick, timeRange, toneFor, whoWords, type CalendarEvent } from './calendar'

const event = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({ id: 'event-0001', rev: 1, title: 'Doctor', sticker: 'doctor', start: '2026-12-29T14:30', end: '2026-12-29T15:30', allDay: false, who: [], repeat: null, until: null, skips: [], todo: false, done: [], remind: null, notes: '', ...over })
const d = fromLocal

describe('the days an event falls on (the same cases the companion answers)', () => {
  for (const c of cases as { why: string; event: { start: string; repeat: CalendarEvent['repeat']; until?: string; skips?: string[] }; from: string; to: string; days: string[] }[]) {
    it(c.why, () => expect(daysOf(c.event, d(c.from), d(c.to)).map(dayKey)).toEqual(c.days))
  }
})

describe('occurrences', () => {
  it('puts all-day events first and the rest by the clock', () => {
    const list = occurrences([event({ id: 'b', start: '2026-12-29T16:00', end: '2026-12-29T17:00' }), event({ id: 'a' }), event({ id: 'c', allDay: true, start: '2026-12-29T00:00', end: '2026-12-29T00:00' })], d('2026-12-29'), d('2026-12-29'))
    expect(list.map((o) => o.event.id)).toEqual(['c', 'a', 'b'])
  })
  it('finds a trip that began before the first day, on each of its days', () => {
    const [o] = occurrences([event({ allDay: true, start: '2026-12-26T00:00', end: '2026-12-29T00:00' })], d('2026-12-28'), d('2027-01-03'))
    expect([d('2026-12-28'), d('2026-12-29'), d('2026-12-30')].map((x) => onDay(o, x))).toEqual([true, true, false])
  })
  it('an event that ends at midnight is not on the next day', () => {
    const [o] = occurrences([event({ start: '2026-12-29T22:00', end: '2026-12-30T00:00' })], d('2026-12-29'), d('2026-12-30'))
    expect([onDay(o, d('2026-12-29')), onDay(o, d('2026-12-30'))]).toEqual([true, false])
  })
})

describe('blocks that overlap share the column', () => {
  const at = (id: string, from: string, to: string) => event({ id, start: `2026-12-29T${from}`, end: `2026-12-29T${to}` })
  const lay = (...e: CalendarEvent[]) => layoutDay(occurrences(e, d('2026-12-29'), d('2026-12-29')), d('2026-12-29')).map((b) => [b.o.event.id, b.lane, b.lanes])
  it('two at once stand side by side, one after them has the width', () => expect(lay(at('a', '09:00', '10:00'), at('b', '09:30', '10:30'), at('c', '11:00', '12:00'))).toEqual([['a', 0, 2], ['b', 1, 2], ['c', 0, 1]]))
  it('a freed lane is used again', () => expect(lay(at('a', '09:00', '12:00'), at('b', '09:00', '10:00'), at('c', '10:00', '11:00'))).toEqual([['a', 0, 2], ['b', 1, 2], ['c', 1, 2]]))
  it('touching ends do not overlap', () => expect(lay(at('a', '09:00', '10:00'), at('b', '10:00', '11:00'))).toEqual([['a', 0, 1], ['b', 0, 1]]))
  it('five minutes is still tall enough to touch, and to push its neighbour aside', () => expect(lay(at('a', '09:00', '09:05'), at('b', '09:15', '10:00'))).toEqual([['a', 0, 2], ['b', 1, 2]]))
})

describe('a drop', () => {
  const [o] = occurrences([event()], d('2026-12-29'), d('2026-12-29'))
  it('on a time keeps the length', () => {
    const to = landing(o, { day: d('2026-12-31'), minutes: 9 * 60 + 15 }, false)
    expect(moved(o, to).put[0]).toMatchObject({ start: '2026-12-31T09:15', end: '2026-12-31T10:15', allDay: false })
  })
  it('on a day of the month keeps the hour; on the all-day row it becomes all-day', () => {
    expect(moved(o, landing(o, { day: d('2027-01-02'), minutes: null }, true)).put[0]).toMatchObject({ start: '2027-01-02T14:30', end: '2027-01-02T15:30', allDay: false })
    expect(moved(o, landing(o, { day: d('2027-01-02'), minutes: null }, false)).put[0]).toMatchObject({ start: '2027-01-02T00:00', end: '2027-01-02T00:00', allDay: true })
  })
  it('an all-day event given a time is an hour long', () => {
    const [a] = occurrences([event({ allDay: true, start: '2026-12-29T00:00', end: '2026-12-29T00:00' })], d('2026-12-29'), d('2026-12-29'))
    expect(moved(a, landing(a, { day: d('2026-12-29'), minutes: 600 }, false)).put[0]).toMatchObject({ start: '2026-12-29T10:00', end: '2026-12-29T11:00', allDay: false })
  })
  it('across the change of the clocks keeps the hour', () => {
    const [a] = occurrences([event({ start: '2027-03-13T01:30', end: '2027-03-13T03:30' })], d('2027-03-13'), d('2027-03-13'))
    expect(moved(a, landing(a, { day: d('2027-03-20'), minutes: null }, true)).put[0]).toMatchObject({ start: '2027-03-20T01:30', end: '2027-03-20T03:30' })
  })
})

describe('one day of a repeat', () => {
  const weekly = event({ repeat: 'week', start: '2026-12-01T19:00', end: '2026-12-01T20:00', todo: true, done: ['2026-12-22', '2026-12-29'], skips: ['2026-12-08'] })
  const o = occurrences([weekly], d('2026-12-29'), d('2026-12-29'))[0]
  const to = landing(o, { day: d('2026-12-30'), minutes: 18 * 60 }, false)
  it('moves alone: a new event there, and the repeat leaves that day out', () => {
    const c = moved(o, to)
    expect(c.put[0]).toMatchObject({ start: '2026-12-30T18:00', end: '2026-12-30T19:00', repeat: null, done: ['2026-12-30'], skips: [] })
    expect(c.put[0].id).not.toBe(weekly.id)
    expect(c.put[0].rev).toBeUndefined()
    expect(c.put[1]).toMatchObject({ id: weekly.id, rev: 1, skips: ['2026-12-08', '2026-12-29'], done: ['2026-12-22'] })
  })
  it('or all of them move, with what was skipped and ticked', () => {
    expect(moved(o, to, true).put).toEqual([{ ...weekly, start: '2026-12-02T18:00', end: '2026-12-02T19:00', skips: ['2026-12-09'], done: ['2026-12-23', '2026-12-30'] }])
  })
  it('a weekday repeat only changes its hour', () => {
    const w = event({ repeat: 'weekday', start: '2026-12-01T09:00', end: '2026-12-01T17:00' })
    expect(retime(w, '2026-12-29', { start: d('2027-01-02T10:00'), end: d('2027-01-02T18:00'), allDay: false })).toMatchObject({ start: '2026-12-01T10:00', end: '2026-12-01T18:00' })
  })
  it('undo puts everything back', () => {
    const before = [weekly]
    const c = moved(o, to)
    expect(applied(applied(before, c), inverse(before, c))).toEqual(before)
    const gone = { put: [], remove: [weekly] }
    expect(applied(applied(before, gone), inverse(before, gone, false))).toEqual(before)
    const [again] = inverse(before, gone).put // the server has forgotten the old id
    expect({ ...again, id: weekly.id, rev: weekly.rev }).toEqual(weekly)
    expect([again.id === weekly.id, again.rev]).toEqual([false, undefined])
  })
  it('detach carries edits', () => expect(detach(weekly, '2026-12-29', { title: 'Class, long' }).put[0]).toMatchObject({ title: 'Class, long', start: '2026-12-29T19:00', end: '2026-12-29T20:00' }))
  it('a tick is for that day alone', () => {
    expect(tick(o).done).toEqual(['2026-12-22'])
    expect(tick({ ...o, day: '2027-01-05', done: false }).done).toEqual(['2026-12-22', '2026-12-29', '2027-01-05'])
  })
})

describe('words', () => {
  it('says AM or PM once', () => {
    expect(timeRange(d('2026-12-29T14:30'), d('2026-12-29T15:30'))).toBe('2:30 – 3:30 PM')
    expect(timeRange(d('2026-12-29T11:00'), d('2026-12-29T13:00'))).toBe('11 AM – 1 PM')
  })
  it('breaks a long word near its middle', () => {
    expect(['Visitors', 'Groceries', 'Pharmacy', 'Birthday', 'Doctor'].map((w) => softWords(w).replace(/\u00AD/g, '-'))).toEqual(['Visi-tors', 'Groce-ries', 'Phar-macy', 'Birth-day', 'Doctor'])
  })
  it('counts down', () => {
    const [o] = occurrences([event()], d('2026-12-29'), d('2026-12-29'))
    expect(['2026-12-29T14:05', '2026-12-29T09:00', '2026-12-29T14:45', '2026-12-28T20:00', '2026-12-24T09:00'].map((n) => countdown(o, d(n)))).toEqual(['in 25 min', 'in 6 hours', 'now', 'tomorrow', 'in 5 days'])
  })
})

describe('who', () => {
  const members = membersOf([{ id: 3, first_name: 'Ada' }], [{ username: 'mom', label: 'Mom', active: true }, { username: 'dad', label: 'Dad', active: true }, { username: 'old', label: 'Nanny', active: false }])
  it('everyone, the child, then the adults, each in a colour of their own', () => {
    expect(members.map((m) => m.name)).toEqual(['Everyone', 'Ada', 'Dad', 'Mom'])
    expect(new Set(members.map((m) => m.tone)).size).toBe(4)
  })
  it('an event wears its first person', () => {
    expect(toneFor([], members)).toBe(members[0].tone)
    expect(toneFor(['user:mom'], members)).toBe(members[3].tone)
    expect(toneFor(['user:gone'], members)).toBe(members[0].tone)
    expect(whoWords(['user:mom', 'child:3'], members)).toBe('Ada and Mom')
  })
})

it('a dropped sticker takes its usual time', () => {
  expect(fresh({ day: d('2026-12-29'), minutes: 600 }, { title: 'Shots', minutes: 30 })).toMatchObject({ start: '2026-12-29T10:00', end: '2026-12-29T10:30', allDay: false })
  expect(fresh({ day: d('2026-12-29'), minutes: 600 }, { title: 'Birthday', minutes: null })).toMatchObject({ start: '2026-12-29T00:00', allDay: true })
  expect(new Set(STICKERS.map((s) => s.id)).size).toBe(STICKERS.length)
})

it('knows the days a child turns a month or a year older', () => {
  const ada = [{ id: 3, first_name: 'Ada', birth_date: '2026-09-22' }]
  expect(birthdays(ada, d('2026-09-01'), d('2026-12-31')).map((b) => `${b.day} ${b.text}`)).toEqual(['2026-10-22 Ada is 1 month', '2026-11-22 Ada is 2 months', '2026-12-22 Ada is 3 months'])
  expect(birthdays(ada, d('2027-09-01'), d('2027-10-31')).map((b) => b.text)).toEqual(['Ada is 1 year', 'Ada is 13 months'])
  expect(birthdays(ada, d('2029-01-01'), d('2029-12-31')).map((b) => b.text)).toEqual(['Ada is 3 years'])
})

describe('a monthly event moved as a whole', () => {
  it('lands on the day it was dropped on, also from a short month', () => {
    const monthly = event({ start: '2027-01-31T10:00', end: '2027-01-31T11:00', repeat: 'month', skips: ['2027-03-31'] })
    const next = retime(monthly, '2027-02-28', { start: d('2027-02-26T10:00'), end: d('2027-02-26T11:00'), allDay: false })
    expect(next).toMatchObject({ start: '2027-01-26T10:00', skips: ['2027-03-26'] })
    expect(daysOf(next, d('2027-02-01'), d('2027-02-28')).map(dayKey)).toEqual(['2027-02-26'])
  })
})
