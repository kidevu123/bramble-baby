import { describe, expect, it } from 'vitest'
import type { LinkedCalendar } from './api/companion'
import { linkedEvents, membersOf, occurrences, type LinkedEvent } from './calendar'
import { calendarLine, calendarsRowSummary, calendarsState } from './linked-calendars'

const members = membersOf(
  [{ id: 3, first_name: 'Ada' }],
  [
    { username: 'mom', label: 'Mom', active: true },
    { username: 'dad', label: 'Dad', active: true },
  ],
)
const event = (over: Partial<LinkedEvent>): LinkedEvent => ({ id: 'link-1', title: 'Dentist', sticker: 'doctor', start: '2027-01-05T10:10', end: '2027-01-05T10:40', allDay: false, who: ['user:mom'], notes: '', from: 'Family', place: '', ...over })

describe('linkedEvents', () => {
  it('is for the child its title names, else for whoever the calendar is for', () => {
    const who = (title: string) => linkedEvents([event({ title })], members)[0].who
    expect(who('Ada: Dr. Lee')).toEqual(['child:3'])
    expect(who('Appointment for ADA')).toEqual(['child:3'])
    expect(who('Dentist')).toEqual(['user:mom'])
    expect(who('Adam comes by')).toEqual(['user:mom']) // whole words
    expect(who('Call Dad')).toEqual(['user:mom']) // a call to Dad is not Dad's
  })
  it('stands on its own day once, and says where it came from', () => {
    const on = occurrences(linkedEvents([event({})], members), new Date(2027, 0, 1), new Date(2027, 1, 28))
    expect(on.map((o) => o.key)).toEqual(['link-1/2027-01-05'])
    expect(on[0].event.from).toBe('Family')
  })
})

describe('the rows in Settings', () => {
  const now = new Date('2026-12-28T15:00:00Z')
  const c = (over: Partial<LinkedCalendar>): LinkedCalendar => ({ id: 1, name: 'Family', host: 'calendar.example.org', who: [], readAt: '2026-12-28T14:52:00Z', problem: null, attention: false, events: 4, ...over })
  it('asks for a person only when waiting will not help', () => {
    expect([calendarsState(undefined), calendarsState([]), calendarsState([c({})]), calendarsState([c({ problem: 'It did not answer.' })]), calendarsState([c({ attention: true })])]).toEqual(['loading', 'off', 'on', 'on', 'attention'])
    expect(calendarsRowSummary([c({}), c({ name: 'Work' })])).toBe('Family and Work')
    expect(calendarsRowSummary([c({ attention: true })])).toBe('Family: copy the link again')
  })
  it('says when it was read, or what is wrong', () => {
    expect(calendarLine(c({}), now)).toBe('Read 8m ago')
    expect(calendarLine(c({ problem: 'It did not answer.' }), now)).toBe('It did not answer.')
  })
})
