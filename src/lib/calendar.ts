/**
 * The family calendar: events as the companion keeps them (server/family_calendar.py), the days a repeat falls on, how
 * blocks that overlap share a column, and what a drop changes. Times are wall clocks with no zone: 2:30 is 2:30 at home.
 */
import { addDays, addMinutes, differenceInCalendarDays, format, getDay, getDaysInMonth, isSameDay, startOfDay } from 'date-fns'
import type { Child } from './api/types'
import type { Person } from './api/companion'
import type { Tone } from './tone'

export type Repeat = 'day' | 'weekday' | 'week' | '2week' | 'month' | 'year'

export interface CalendarEvent {
  /** Made by the phone, so a change sent twice is made once. */
  id: string
  /** The copy this is, as the server counts them; missing on an event the server has not seen. */
  rev?: number
  title: string
  sticker: string | null
  /** "2026-12-29T14:30"; an all-day event stands at midnight, and its end is its last day. */
  start: string
  end: string
  allDay: boolean
  /** "child:3", "user:mom"; empty is everyone. */
  who: string[]
  repeat: Repeat | null
  until: string | null
  /** Days of a repeat that are left out (moved elsewhere, or taken off). */
  skips: string[]
  /** Something to tick off, and the days it was. */
  todo: boolean
  done: string[]
  /** Minutes before; for an all-day event, before 9 AM of its day. */
  remind: number | null
  notes: string
  /** The calendar it was read from (Settings › Integrations › Calendars): shown here, changed there. */
  from?: string
  place?: string
}

/** An event of a linked calendar as the companion hands it out: one day of a repeat each, in the household's clock. */
export type LinkedEvent = Pick<CalendarEvent, 'id' | 'title' | 'sticker' | 'start' | 'end' | 'allDay' | 'who' | 'notes'> & { from: string; place: string }

/** One day of an event as it stands on the calendar. */
export interface Occurrence {
  key: string
  event: CalendarEvent
  /** The day it starts on, which names it within a repeat. */
  day: string
  start: Date
  end: Date
  done: boolean
}

export interface Changes {
  put: CalendarEvent[]
  remove: CalendarEvent[]
}

const LOCAL = "yyyy-MM-dd'T'HH:mm"
export const dayKey = (d: Date) => format(d, 'yyyy-MM-dd')
export const toLocal = (d: Date) => format(d, LOCAL)
/** A wall clock as a Date on this phone (never UTC, which `new Date("2026-12-29")` would be). */
export const fromLocal = (s: string) => {
  const [y, mo, d, h = 0, mi = 0] = s.split(/[-T:]/).map(Number)
  return new Date(y, mo - 1, d, h, mi)
}
export const newEventId = () => (typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`)

/** The days an event starts on between two days, both included: the companion's `days_of`, held to the same cases. */
export function daysOf(event: Pick<CalendarEvent, 'start' | 'repeat'> & Partial<Pick<CalendarEvent, 'until' | 'skips'>>, from: Date, to: Date): Date[] {
  const start = startOfDay(fromLocal(event.start))
  const first = startOfDay(from)
  let last = startOfDay(to)
  if (!event.repeat) return start >= first && start <= last ? [start] : []
  if (event.until) {
    const until = fromLocal(event.until)
    if (until < last) last = until
  }
  const skips = new Set(event.skips ?? [])
  const out: Date[] = []
  if (event.repeat === 'month' || event.repeat === 'year') {
    const step = event.repeat === 'month' ? 1 : 12
    for (let n = Math.max(0, Math.floor(((first.getFullYear() - start.getFullYear()) * 12 + first.getMonth() - start.getMonth()) / step)); ; n++) {
      const month = new Date(start.getFullYear(), start.getMonth() + n * step, 1)
      const day = new Date(month.getFullYear(), month.getMonth(), Math.min(start.getDate(), getDaysInMonth(month)))
      if (day > last) return out
      if (day >= first && !skips.has(dayKey(day))) out.push(day)
    }
  }
  const step = { day: 1, weekday: 1, week: 7, '2week': 14 }[event.repeat]
  let day = first > start ? addDays(start, Math.ceil(differenceInCalendarDays(first, start) / step) * step) : start
  for (; day <= last; day = addDays(day, step)) {
    if (!skips.has(dayKey(day)) && (event.repeat !== 'weekday' || (getDay(day) !== 0 && getDay(day) !== 6))) out.push(day)
  }
  return out
}

const spanDays = (e: CalendarEvent) => differenceInCalendarDays(fromLocal(e.end), fromLocal(e.start))
const lengthMinutes = (e: CalendarEvent) => {
  const a = fromLocal(e.start)
  const b = fromLocal(e.end)
  // By the wall clock: an hour stays an hour across the night the clocks change.
  return differenceInCalendarDays(b, a) * 1440 + b.getHours() * 60 + b.getMinutes() - a.getHours() * 60 - a.getMinutes()
}
/** That many minutes on by the wall clock. */
const clockPlus = (at: Date, minutes: number) => new Date(at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes() + minutes)

/** Everything on the calendar between two days, both included, in the order of the clock (all-day first). */
export function occurrences(events: CalendarEvent[], from: Date, to: Date): Occurrence[] {
  const out: Occurrence[] = []
  for (const event of events) {
    const at = fromLocal(event.start)
    for (const day of daysOf(event, addDays(from, -spanDays(event)), to)) {
      const start = clockPlus(day, at.getHours() * 60 + at.getMinutes())
      const key = dayKey(day)
      out.push({ key: `${event.id}/${key}`, event, day: key, start, end: event.allDay ? addDays(day, spanDays(event)) : clockPlus(start, lengthMinutes(event)), done: event.done.includes(key) })
    }
  }
  return out.sort((a, b) => Number(b.event.allDay) - Number(a.event.allDay) || a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime() || a.event.title.localeCompare(b.event.title))
}

/** Whether an occurrence touches a day. An event that ends at midnight does not touch the day that begins there. */
export function onDay(o: Occurrence, day: Date): boolean {
  const from = startOfDay(day)
  const to = addDays(from, 1)
  return o.event.allDay ? o.start < to && o.end >= from : o.start < to && o.end > from
}

/** An event that runs past a whole day (a trip) belongs with the all-day ones, not as a block down every column. */
export const isBanner = (o: Occurrence) => o.event.allDay || lengthMinutes(o.event) >= 1440

export interface Block {
  o: Occurrence
  /** Minutes from midnight of the column's day. */
  top: number
  bottom: number
  lane: number
  lanes: number
}

/** The blocks of one day's column: what overlaps shares the width, and a run of overlaps shares it evenly. */
export function layoutDay(all: Occurrence[], day: Date, least = 30): Block[] {
  const from = startOfDay(day)
  const minute = (d: Date) => (isSameDay(d, day) ? d.getHours() * 60 + d.getMinutes() : d < from ? 0 : 1440)
  const blocks = all
    .filter((o) => !isBanner(o) && onDay(o, day))
    .map((o) => {
      const top = minute(o.start)
      return { o, top, bottom: Math.min(1440, Math.max(minute(o.end), top + least)), lane: 0, lanes: 1 }
    })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom)
  let run: Block[] = []
  let until = -1
  const close = () => {
    const lanes = Math.max(0, ...run.map((b) => b.lane)) + 1
    for (const b of run) b.lanes = lanes
    run = []
  }
  for (const b of blocks) {
    if (b.top >= until) close()
    const taken = new Set(run.filter((r) => r.bottom > b.top).map((r) => r.lane))
    while (taken.has(b.lane)) b.lane++
    run.push(b)
    until = Math.max(until, b.bottom)
  }
  close()
  return blocks
}

export const SNAP = 15
export const snap = (minutes: number, to = SNAP) => Math.round(minutes / to) * to

/** Where something is dropped: a time on a day, or a day as a whole. */
export interface Spot {
  day: Date
  /** Minutes from midnight; null is the day as a whole (the all-day row, a day of the month). */
  minutes: number | null
}

/** The start and end an occurrence gets when it lands on a spot. On the month a timed event keeps its hour. */
export function landing(o: Pick<Occurrence, 'start' | 'end'> & { event: Pick<CalendarEvent, 'allDay'> }, spot: Spot, month: boolean): { start: Date; end: Date; allDay: boolean } {
  const day = startOfDay(spot.day)
  if (spot.minutes === null) {
    if (!o.event.allDay && month) {
      const start = clockPlus(day, o.start.getHours() * 60 + o.start.getMinutes())
      return { start, end: addMinutes(start, (o.end.getTime() - o.start.getTime()) / 60_000), allDay: false }
    }
    return { start: day, end: o.event.allDay ? addDays(day, differenceInCalendarDays(o.end, o.start)) : day, allDay: true }
  }
  const length = o.event.allDay ? 60 : (o.end.getTime() - o.start.getTime()) / 60_000
  const start = clockPlus(day, spot.minutes)
  return { start, end: clockPlus(start, length), allDay: false }
}

const shift = (days: string[], by: number) => (by ? days.map((d) => dayKey(addDays(fromLocal(d), by))) : days)

/** An event given another time, as a whole: a repeat moves with every one of its days, skipped and ticked ones too. */
export function retime(event: CalendarEvent, day: string, to: { start: Date; end: Date; allDay: boolean }): CalendarEvent {
  // A weekday repeat has no other days to go to: only its hour moves.
  const by = event.repeat === 'weekday' ? 0 : differenceInCalendarDays(to.start, fromLocal(day))
  // A month has no 31st to move from: the day a monthly event was dropped on is its day in every month (moved from Feb 28
  // to 26, one that starts on Jan 31 went to Jan 29 and stayed on Feb 28).
  const months = (to.start.getFullYear() - fromLocal(day).getFullYear()) * 12 + to.start.getMonth() - fromLocal(day).getMonth()
  const inMonth = (d: Date) => {
    const month = new Date(d.getFullYear(), d.getMonth() + months, 1)
    return new Date(month.getFullYear(), month.getMonth(), Math.min(to.start.getDate(), getDaysInMonth(month)))
  }
  const monthly = event.repeat === 'month' && by !== 0
  const move = (days: string[]) => (monthly ? days.map((d) => dayKey(inMonth(fromLocal(d)))) : shift(days, by))
  const base = monthly ? inMonth(fromLocal(event.start)) : event.repeat ? addDays(fromLocal(event.start), by) : to.start
  const start = clockPlus(startOfDay(base), to.start.getHours() * 60 + to.start.getMinutes())
  const span = differenceInCalendarDays(to.end, to.start)
  const end = clockPlus(addDays(startOfDay(start), span), to.end.getHours() * 60 + to.end.getMinutes())
  return { ...event, start: toLocal(start), end: toLocal(end), allDay: to.allDay, skips: move(event.skips), done: move(event.done), until: event.until ? shift([event.until], by)[0] : null }
}

/** One day of a repeat lifted out as an event of its own; the repeat leaves that day out. */
export function detach(event: CalendarEvent, day: string, edits: Partial<CalendarEvent>, id = newEventId()): Changes {
  const { rev: _rev, ...rest } = event
  const at = fromLocal(day)
  const length = lengthMinutes(event)
  const from = fromLocal(event.start)
  const start = clockPlus(at, from.getHours() * 60 + from.getMinutes())
  const one: CalendarEvent = { ...rest, id, start: toLocal(start), end: toLocal(event.allDay ? addDays(at, spanDays(event)) : clockPlus(start, length)), ...edits, repeat: null, until: null, skips: [] }
  one.done = event.done.includes(day) ? [one.start.slice(0, 10)] : []
  return { put: [one, skipDay(event, day)], remove: [] }
}

export const skipDay = (event: CalendarEvent, day: string): CalendarEvent => ({ ...event, skips: [...new Set([...event.skips, day])].sort(), done: event.done.filter((d) => d !== day) })

/** Ticked off, or not after all. */
export const tick = (o: Occurrence): CalendarEvent => ({ ...o.event, done: o.done ? o.event.done.filter((d) => d !== o.day) : [...o.event.done, o.day].sort() })

/** What a drop changes: one day of a repeat moves alone unless `every` is asked for. */
export function moved(o: Occurrence, to: { start: Date; end: Date; allDay: boolean }, every = false): Changes {
  if (!o.event.repeat || every) return { put: [retime(o.event, o.day, to)], remove: [] }
  return detach(o.event, o.day, { start: toLocal(to.start), end: toLocal(to.end), allDay: to.allDay })
}

/**
 * The change that takes another one back: what stood before is put again, and what was made is removed. An event that was
 * removed comes back as a new one (`again`), since the server has forgotten the old id; off the screen alone it keeps it.
 */
export function inverse(before: CalendarEvent[], changes: Changes, again = true): Changes {
  const was = new Map(before.map((e) => [e.id, e]))
  const back: Changes = { put: [], remove: [] }
  for (const e of changes.put) {
    const old = was.get(e.id)
    if (old) back.put.push(old)
    else back.remove.push(e)
  }
  for (const e of changes.remove) {
    const old = was.get(e.id)
    if (old) back.put.push(again ? { ...old, id: newEventId(), rev: undefined } : old)
  }
  return back
}

/** The calendar with a change laid over it. */
export function applied(events: CalendarEvent[], changes: Changes): CalendarEvent[] {
  const put = new Map(changes.put.map((e) => [e.id, e]))
  const gone = new Set(changes.remove.map((e) => e.id))
  const kept = events.filter((e) => !gone.has(e.id)).map((e) => put.get(e.id) ?? e)
  const have = new Set(kept.map((e) => e.id))
  return [...kept, ...changes.put.filter((e) => !have.has(e.id) && !gone.has(e.id))]
}

// ---- words

const clock = (d: Date) => format(d, d.getMinutes() ? 'h:mm' : 'h')
/** "2:30 – 3:30 PM", "11 AM – 1 PM". */
export function timeRange(start: Date, end: Date): string {
  const same = format(start, 'a') === format(end, 'a')
  return `${clock(start)}${same ? '' : ` ${format(start, 'a')}`} – ${clock(end)} ${format(end, 'a')}`
}
/** "Today", "Tomorrow", "Tue, Dec 29". */
export function dayWord(d: Date, now: Date): string {
  const n = differenceInCalendarDays(d, now)
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  if (n === -1) return 'Yesterday'
  return format(d, d.getFullYear() === now.getFullYear() ? 'EEE, MMM d' : 'EEE, MMM d, yyyy')
}
/** The day inside a sentence: "today", "Tue, Dec 29". */
export const onThe = (d: Date, now: Date) => dayWord(d, now).replace(/^(To|Yes)/, (w) => w.toLowerCase())
export const whenLine = (o: Pick<Occurrence, 'start' | 'end'> & { event: Pick<CalendarEvent, 'allDay'> }) => (o.event.allDay ? 'All day' : timeRange(o.start, o.end))
/** How far off, for the wall: "in 25 min", "in 3 hours", "tomorrow", "in 5 days"; "now" while it runs. */
export function countdown(o: Occurrence, now: Date): string {
  const days = differenceInCalendarDays(o.start, now)
  if (o.event.allDay) return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
  if (o.start <= now) return 'now'
  const min = Math.ceil((o.start.getTime() - now.getTime()) / 60_000)
  if (min < 60) return `in ${min} min`
  if (days === 0) {
    const h = Math.round(min / 60)
    return `in ${h} hour${h === 1 ? '' : 's'}`
  }
  return days === 1 ? 'tomorrow' : `in ${days} days`
}
/** A long word with a soft hyphen near its middle, for a column a few letters wide: "Visi\u00ADtors", not "Visitor/s". */
export function softWords(title: string): string {
  return title.replace(/[A-Za-z]{8,}/g, (word) => {
    const vowel = (i: number) => /[aeiou]/i.test(word[i])
    let best = 0
    for (let i = 3; i <= word.length - 3; i++) {
      if (vowel(i) || /^([tscpg]h|ck)$/i.test(word.slice(i - 1, i + 1))) continue
      if (Math.abs(i - word.length / 2) <= Math.abs(best - word.length / 2)) best = i
    }
    return best ? `${word.slice(0, best)}\u00AD${word.slice(best)}` : word
  })
}
export const REPEAT_LABEL: Record<Repeat, string> = { day: 'Every day', weekday: 'Weekdays', week: 'Every week', '2week': 'Every 2 weeks', month: 'Every month', year: 'Every year' }

// ---- who it is for

export interface Member {
  /** "child:3", "user:mom"; "" is everyone. */
  id: string
  name: string
  /** On the calendar a colour says who, not what is logged. */
  tone: Tone
}

const CHILD_TONES: Tone[] = ['feed', 'diaper', 'milestones']
const ADULT_TONES: Tone[] = ['solids', 'sleep', 'growth', 'milestones', 'diaper', 'activity']

/** Everyone, then the children, then the adults in the order they were given; each keeps one colour everywhere. */
export function membersOf(children: Pick<Child, 'id' | 'first_name'>[], people: Pick<Person, 'username' | 'label' | 'active'>[] | undefined): Member[] {
  const adults = [...(people ?? [])].filter((p) => p.active).sort((a, b) => a.username.toLowerCase().localeCompare(b.username.toLowerCase()))
  return [
    { id: '', name: 'Everyone', tone: 'pumping' },
    ...[...children].sort((a, b) => a.id - b.id).map((c, i) => ({ id: `child:${c.id}`, name: c.first_name, tone: CHILD_TONES[i % CHILD_TONES.length] })),
    ...adults.map((p, i) => ({ id: `user:${p.username.toLowerCase()}`, name: p.label, tone: ADULT_TONES[i % ADULT_TONES.length] })),
  ]
}

/** The children a title names ("Ada: Dr. Lee"), as whole words. Not the adults: "Call Mom" is not Mom's. */
export function childrenIn(title: string, members: Member[]): string[] {
  const words = title.toLowerCase().split(/[^\p{L}\p{N}]+/u)
  return members.filter((m) => m.id.startsWith('child:') && words.includes(m.name.toLowerCase())).map((m) => m.id)
}

/** A linked calendar's events as the board shows them: for the child its title names, else for whoever the calendar is for. */
export const linkedEvents = (events: LinkedEvent[], members: Member[]): CalendarEvent[] =>
  events.map((e) => {
    const named = childrenIn(e.title, members)
    return { ...e, who: named.length ? named : e.who, repeat: null, until: null, skips: [], todo: false, done: [], remind: null }
  })

/** The colour an event wears: its first person's, or everyone's. */
export const toneFor = (who: string[], members: Member[]): Tone => (who.length ? members.find((m) => who.includes(m.id))?.tone : undefined) ?? members[0].tone
/** "Mom and Ada"; "Everyone". */
export function whoWords(who: string[], members: Member[]): string {
  const names = members.filter((m) => m.id && who.includes(m.id)).map((m) => m.name)
  return names.length ? (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]) : 'Everyone'
}

// ---- stickers: press one and drag it onto the calendar

export interface Sticker {
  id: string
  label: string
  /** How long it usually takes; null is a whole day. */
  minutes: number | null
  todo?: boolean
}

export const STICKERS: Sticker[] = [
  { id: 'doctor', label: 'Doctor', minutes: 60 },
  { id: 'shots', label: 'Shots', minutes: 30 },
  { id: 'visit', label: 'Visitors', minutes: 120 },
  { id: 'work', label: 'Work', minutes: 240 },
  { id: 'dinner', label: 'Dinner', minutes: 60 },
  { id: 'walk', label: 'Walk', minutes: 45 },
  { id: 'bath', label: 'Bath', minutes: 30 },
  { id: 'play', label: 'Playdate', minutes: 90 },
  { id: 'shop', label: 'Groceries', minutes: 60, todo: true },
  { id: 'laundry', label: 'Laundry', minutes: 30, todo: true },
  { id: 'clean', label: 'Chores', minutes: 30, todo: true },
  { id: 'pharmacy', label: 'Pharmacy', minutes: 30, todo: true },
  { id: 'call', label: 'Call', minutes: 30 },
  { id: 'car', label: 'Trip', minutes: 120 },
  { id: 'cake', label: 'Birthday', minutes: null },
  { id: 'date', label: 'Date night', minutes: 150 },
  { id: 'gym', label: 'Workout', minutes: 45 },
  { id: 'rest', label: 'Rest', minutes: 60 },
]
export const stickerOf = (id: string | null) => STICKERS.find((s) => s.id === id) ?? null

/** A new event where something was dropped or tapped. */
export function fresh(at: Spot, over: Partial<CalendarEvent> & { minutes?: number | null } = {}): CalendarEvent {
  const { minutes = 60, ...rest } = over
  const day = startOfDay(at.day)
  const allDay = at.minutes === null || minutes === null
  const start = allDay ? day : clockPlus(day, at.minutes ?? 0)
  return { id: newEventId(), title: '', sticker: null, start: toLocal(start), end: toLocal(allDay ? start : clockPlus(start, minutes ?? 60)), allDay, who: [], repeat: null, until: null, skips: [], todo: false, done: [], remind: null, notes: '', ...rest }
}

/** The next whole hour, for an event added without pointing at a time; a later day starts at 9. */
export function nextHour(day: Date, now: Date): Spot {
  return { day, minutes: isSameDay(day, now) ? Math.min(23, now.getHours() + 1) * 60 : 9 * 60 }
}

/** The days a child turns a month (until two years) or a year older, which the calendar knows without being told. */
export function birthdays(children: Pick<Child, 'id' | 'first_name' | 'birth_date'>[], from: Date, to: Date): { day: string; text: string; who: string }[] {
  return children.flatMap((c) => {
    const born = fromLocal(c.birth_date)
    return daysOf({ start: c.birth_date, repeat: 'month' }, from, to).flatMap((d) => {
      const months = (d.getFullYear() - born.getFullYear()) * 12 + d.getMonth() - born.getMonth()
      if (months < 1 || (months > 23 && months % 12)) return []
      const age = months % 12 === 0 ? `${months / 12} year${months === 12 ? '' : 's'}` : `${months} month${months === 1 ? '' : 's'}`
      return [{ day: dayKey(d), text: `${c.first_name} is ${age}`, who: `child:${c.id}` }]
    })
  })
}
