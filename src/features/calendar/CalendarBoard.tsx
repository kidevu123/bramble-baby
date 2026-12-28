import { addDays, differenceInCalendarDays, format, isSameDay, isSameMonth, startOfDay, startOfMonth, startOfWeek } from 'date-fns'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { CheckIcon, PlusIcon, TrashIcon } from '../../components/icons'
import { useCalendar, useLinkedEvents } from '../../hooks/useCalendar'
import { useChildren } from '../../hooks/useChildren'
import { useChildSettings } from '../../hooks/useChildSettings'
import { usePeople } from '../../hooks/usePeople'
import {
  applied, birthdays, countdown, dayKey, dayWord, fresh, fromLocal, inverse, isBanner, landing, layoutDay, linkedEvents, membersOf, moved, nextHour, occurrences, onDay, onThe, retime, skipDay, softWords, stickerOf, STICKERS, tick, timeRange, toneFor, whenLine, whoWords,
  type Block, type CalendarEvent, type Changes, type Member, type Occurrence, type Spot,
} from '../../lib/calendar'
import { hhmmToHours } from '../../lib/time'
import { EventSheet } from './EventSheet'
import { LinkedSheet } from './LinkedSheet'
import { hasSticker, StickerArt } from './StickerArt'
import { useCalendarDrag, type Drag } from './useCalendarDrag'
import { turned, type View } from './views'
import './calendar.css'

interface Note {
  text: string
  /** Something went wrong: it stays until it is read. */
  bad?: boolean
  actions: { label: string; go: () => void }[]
}

/**
 * The calendar itself, on the phone's tab and on a tablet on the wall alike: the days, the tray of stickers under them,
 * the sheet an event opens, and one line that says what just changed with its Undo.
 */
export function CalendarBoard({ view, date, onDate, now, wide = false, side = null, bar = null }: { /** On the wall: what stands beside the calendar, over today's list, and what stands above it. */ side?: ReactNode; bar?: ReactNode; view: View; date: Date; onDate: (d: Date, view?: View) => void; now: Date; /** Room for words where a phone has a sticker. */ wide?: boolean }) {
  const { child, children } = useChildren()
  const { people } = usePeople()
  const { settings } = useChildSettings(child?.id ?? null)
  const members = useMemo(() => membersOf(children, people), [children, people])
  const { events, error, change, refetch } = useCalendar(child?.id ?? null)
  const linked = useLinkedEvents()
  /** Bramble's own events, which can be changed, and those of the linked calendars, which can only be looked at. */
  const shown = useMemo(() => [...events, ...linkedEvents(linked, members)], [events, linked, members])

  const days = useMemo(() => {
    if (view === 'day') return [startOfDay(date)]
    const first = startOfWeek(view === 'week' ? date : startOfMonth(date))
    return Array.from({ length: view === 'week' ? 7 : 42 }, (_, i) => addDays(first, i))
  }, [view, date])
  const strip = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(date), i)), [date])
  const occs = useMemo(() => occurrences(shown, days[0], days[days.length - 1]), [shown, days])
  const born = useMemo(() => birthdays(children, days[0], days[days.length - 1]), [children, days])
  const todayKey = dayKey(now)
  /** The wall's list: the rest of today, and what comes after it this fortnight. */
  const soon = useMemo(() => {
    if (!wide) return null
    const today = fromLocal(todayKey)
    const all = occurrences(shown, today, addDays(today, 14))
    return { today: all.filter((o) => onDay(o, today)), later: all.filter((o) => o.start >= addDays(today, 1) && !(o.event.repeat && ['day', 'weekday'].includes(o.event.repeat))).filter((o, i, list) => list.findIndex((x) => x.event.id === o.event.id) === i).slice(0, 4), born: birthdays(children, today, today) }
  }, [wide, shown, children, todayKey])

  // ---- who the next sticker is for: one tap goes round the family, and the tray takes that person's colour
  const [painter, setPainter] = useState('')
  const at = Math.max(0, members.findIndex((m) => m.id === painter))
  const me = members[at]
  const next = members[(at + 1) % members.length]

  const [open, setOpen] = useState<{ event: CalendarEvent; day: string; isNew: boolean } | null>(null)
  const [looking, setLooking] = useState<Occurrence | null>(null)
  const [note, setNote] = useState<Note | null>(null)
  const [landed, setLanded] = useState<string | null>(null)
  useEffect(() => {
    if (!note || note.bad) return
    const t = window.setTimeout(() => setNote(null), 8000)
    return () => window.clearTimeout(t)
  }, [note])
  useEffect(() => {
    if (!landed) return
    const t = window.setTimeout(() => setLanded(null), 700)
    return () => window.clearTimeout(t)
  }, [landed])

  /** Make a change, say it, and offer to take it back. */
  const make = useCallback(
    async (changes: Changes, text: string, extra: Note['actions'] = []) => {
      const before = events
      const undo = () => {
        setNote(null)
        void change(inverse(before, changes)).then((why) => why && setNote({ text: why, bad: true, actions: [] }))
      }
      setNote({ text, actions: [...extra, { label: 'Undo', go: undo }] })
      const why = await change(changes)
      if (why) setNote({ text: `Not saved. ${why}`, bad: true, actions: [] })
      return why
    },
    [events, change],
  )

  const said = (d: { start: Date; end: Date; allDay: boolean }) => (d.allDay ? dayWord(d.start, now) : `${dayWord(d.start, now)}, ${format(d.start, 'h:mm a')}`)
  const openNew = (spot: Spot, stickerId: string | null = null) => {
    const st = stickerOf(stickerId)
    const event = fresh(spot, { who: painter ? [painter] : [], ...(st ? { title: st.label, sticker: st.id, minutes: st.minutes, todo: st.todo ?? false } : {}) })
    setOpen({ event, day: event.start.slice(0, 10), isNew: true })
  }
  const occurrenceOf = (key: string): Occurrence | null => {
    const [id, day] = key.split('/')
    const event = events.find((e) => e.id === id)
    return event ? (occurrences([event], fromLocal(day), fromLocal(day)).find((o) => o.day === day) ?? null) : null
  }
  const takeOff = (o: Occurrence) =>
    void make(o.event.repeat ? { put: [skipDay(o.event, o.day)], remove: [] } : { put: [], remove: [o.event] }, o.event.repeat ? `${o.event.title} is off for ${onThe(o.start, now)}` : `${o.event.title} deleted`)

  function onDrop(d: Drag) {
    if (d.kind === 'sticker') {
      const st = stickerOf(d.id)
      if (!d.spot) return
      if (!st) return openNew(d.spot.minutes === null ? nextHour(d.spot.day, now) : d.spot)
      // A day as a whole has no time to give: a sticker that needs one asks for it.
      if (d.keep && st.minutes !== null) return openNew(nextHour(d.spot.day, now), st.id)
      const event = fresh(d.spot, { title: st.label, sticker: st.id, minutes: st.minutes, todo: st.todo ?? false, who: painter ? [painter] : [] })
      setLanded(`${event.id}/${event.start.slice(0, 10)}`)
      void make({ put: [event], remove: [] }, `${event.title} · ${said({ start: fromLocal(event.start), end: fromLocal(event.end), allDay: event.allDay })}`, [{ label: 'Edit', go: () => { setNote(null); setOpen({ event, day: event.start.slice(0, 10), isNew: false }) } }])
      return
    }
    const o = occurrenceOf(d.id)
    if (!o) return
    if (d.bin) return takeOff(o)
    if (!d.spot) return
    const to = d.kind === 'grip' ? stretched(o, d.spot) : landing(o, d.spot, d.keep)
    if (to.allDay === o.event.allDay && to.start.getTime() === o.start.getTime() && to.end.getTime() === o.end.getTime()) return
    const changes = moved(o, to)
    const [first] = changes.put
    setLanded(`${first.id}/${first.start.slice(0, 10)}`)
    const text = d.kind === 'grip' ? `${o.event.title} · ${timeRange(to.start, to.end)}` : `${o.event.title} · ${said(to)}`
    if (!o.event.repeat) return void make(changes, text)
    // One day of a repeat moved alone, which is what a hand on one day means. All of them is one tap away.
    const before = events
    void make(changes, `${text}, this one only`, [
      {
        label: 'All of them',
        go: () => {
          const every: Changes = { put: [retime(o.event, o.day, to)], remove: [first] }
          setNote({ text: `Every ${o.event.title} moved`, actions: [{ label: 'Undo', go: () => { setNote(null); void change({ put: before.filter((e) => e.id === o.event.id), remove: [] }) } }] })
          void change(every).then((why) => why && setNote({ text: `Not saved. ${why}`, bad: true, actions: [] }))
        },
      },
    ])
  }

  const root = useRef<HTMLDivElement>(null)
  /** Where the day is scrolled to: kept when the page is turned, also in the middle of a drag. */
  const scrollAt = useRef<number | null>(null)
  const { drag, carried } = useCalendarDrag(root, { onDrop, onTurn: (dir) => onDate(turned(view, date, dir)) })
  const dragged = drag && drag.kind !== 'sticker' ? occurrenceOf(drag.id) : null
  const sticker = drag?.kind === 'sticker' ? stickerOf(drag.id) : null

  /** What the drop would make, drawn where it would stand. */
  const ghost = useMemo(() => {
    if (!drag?.spot || drag.spot.minutes === null) return null
    if (dragged) {
      const to = drag.kind === 'grip' ? stretched(dragged, drag.spot) : landing(dragged, drag.spot, drag.keep)
      return { ...to, title: dragged.event.title, sticker: dragged.event.sticker, tone: toneFor(dragged.event.who, members) }
    }
    const e = fresh(drag.spot, { minutes: sticker ? sticker.minutes : 60 })
    return { start: fromLocal(e.start), end: fromLocal(e.end), allDay: e.allDay, title: sticker?.label ?? 'New', sticker: sticker?.id ?? null, tone: me.tone }
  }, [drag, dragged, sticker, members, me.tone])
  /** The day lit up under what is carried, when it is the day as a whole that takes it. */
  const target = drag?.spot && (drag.spot.minutes === null || ghost?.allDay) ? dayKey(drag.spot.day) : null

  const openOcc = (o: Occurrence) => (o.event.from ? setLooking(o) : setOpen({ event: o.event, day: o.day, isNew: false }))
  const doTick = (o: Occurrence) => void change({ put: [tick(o)], remove: [] }).then((why) => why && setNote({ text: `Not saved. ${why}`, bad: true, actions: [] }))
  const shared = { members, now, wide, landed, lifted: dragged && drag?.kind === 'occ' ? dragged.key : null, onOpen: openOcc, onTick: doTick }

  return (
    <div ref={root} className={['cal', wide ? 'cal-wide' : '', drag ? 'is-dragging' : ''].filter(Boolean).join(' ')} data-view={view} data-testid="calendar">
      {error ? (
        <p className="log-error" role="alert">
          The calendar could not be read.{' '}
          <button type="button" className="link-btn" onClick={() => void refetch()}>
            Try again
          </button>
        </p>
      ) : null}

      {soon ? (
        <aside className="wall-side">
          {side}
          <Agenda day={now} occs={soon.today} born={soon.born} empty="Nothing planned. Drag a sticker onto the week." {...shared} />
          {soon.later.length ? <Agenda day={now} title="Coming up" dated occs={soon.later} born={[]} {...shared} /> : null}
        </aside>
      ) : null}
      {bar}

      <div className="cal-board" key={`${view}-${dayKey(days[0])}`}>
        {view === 'month' ? (
          <MonthGrid days={days} date={date} occs={occs} born={born} target={target} onDate={onDate} {...shared} />
        ) : (
          <TimeGrid days={days} strip={view === 'day' ? strip : days} date={date} occs={occs} born={born} target={target} ghost={ghost} stretching={drag?.kind === 'grip' ? drag.id : null} dayHours={[hhmmToHours(settings.dayStart, 7), hhmmToHours(settings.dayEnd, 19)]} onDate={onDate} onSlot={(spot) => openNew(spot)} scrollAt={scrollAt} {...shared} />
        )}
        {view === 'month' && !wide ? <Agenda day={date} occs={occs.filter((o) => onDay(o, date))} born={born.filter((b) => b.day === dayKey(date))} {...shared} /> : null}
      </div>

      <div className="cal-foot">
      {note && !drag ? (
        <div className={note.bad ? 'cal-note is-bad' : 'cal-note'} role={note.bad ? 'alert' : 'status'} data-testid="calendar-note">
          <button type="button" className="cal-note-text" onClick={() => setNote(null)} aria-label={`${note.text}. Tap to close`}>
            {note.text}
          </button>
          {note.actions.map((a) => (
            <button key={a.label} type="button" onClick={a.go}>
              {a.label}
            </button>
          ))}
          {note.bad ? (
            <button type="button" onClick={() => setNote(null)}>
              OK
            </button>
          ) : null}
        </div>
      ) : null}

      {/* While an event is carried, the tray is where it is thrown away. */}
      {dragged && drag?.kind === 'occ' ? (
        <div className={drag.bin ? 'cal-bin is-over' : 'cal-bin'} data-bin>
          <TrashIcon aria-hidden />
          {dragged.event.repeat ? 'Drop here to take this one off' : 'Drop here to delete'}
        </div>
      ) : (
        <div className="cal-tray" data-tone={me.tone} data-testid="sticker-tray">
          <button type="button" className="cal-painter" onClick={() => setPainter(next.id)} aria-label={`Stickers are for ${me.name}. Tap for ${next.name}`}>
            <span className="cal-painter-disc" aria-hidden>
              {me.id ? me.name.slice(0, 1) : 'All'}
            </span>
            <span className="cal-sticker-label">{me.id ? me.name : 'Everyone'}</span>
          </button>
          <div className="cal-stickers">
            <button type="button" className="cal-sticker" data-sticker="new" onClick={() => openNew(nextHour(view === 'week' && !days.some((d) => isSameDay(d, date)) ? days[0] : date, now))} aria-label="Add an event">
              <span className="cal-disc is-plus" aria-hidden>
                <PlusIcon />
              </span>
              <span className="cal-sticker-label">Add</span>
            </button>
            {STICKERS.map((s) => (
              <button key={s.id} type="button" className="cal-sticker" data-sticker={s.id} onClick={() => openNew(nextHour(date, now), s.id)} aria-label={`Add ${s.label}`}>
                <span className="cal-disc" aria-hidden>
                  <StickerArt id={s.id} />
                </span>
                <span className="cal-sticker-label">{s.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      </div>

      {/* On the page itself, over the tab bar: inside the board its place would count from the board. */}
      {drag && drag.kind !== 'grip' ? createPortal(
        <div ref={carried} className={ghost && !ghost.allDay ? 'cal-carried is-quiet' : 'cal-carried'} data-tone={dragged ? toneFor(dragged.event.who, members) : me.tone} aria-hidden>
          <span className="cal-disc">{dragged || sticker ? <StickerArt id={dragged ? dragged.event.sticker : sticker!.id} /> : <PlusIcon />}</span>
        </div>,
        document.body,
      ) : null}

      <EventSheet
        open={open}
        members={members}
        now={now}
        onClose={() => setOpen(null)}
        onChange={async (changes, text) => {
          const why = await change(changes)
          if (why) return why
          const before = events
          setNote({ text, actions: [{ label: 'Undo', go: () => { setNote(null); void change(inverse(before, changes)).then((w) => w && setNote({ text: w, bad: true, actions: [] })) } }] })
          const now = applied(before, changes).find((e) => e.id === changes.put[0]?.id)
          if (now) setLanded(`${now.id}/${now.start.slice(0, 10)}`)
          return null
        }}
      />
      <LinkedSheet o={looking} members={members} now={now} onClose={() => setLooking(null)} />
    </div>
  )
}

/** An event with its lower edge pulled: a quarter of an hour at least, midnight at most. */
function stretched(o: Occurrence, spot: Spot): { start: Date; end: Date; allDay: boolean } {
  const from = o.start.getHours() * 60 + o.start.getMinutes()
  const to = Math.max(from + 15, spot.minutes ?? 0)
  const day = startOfDay(o.start)
  return { start: o.start, end: new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, to), allDay: false }
}

interface Shared {
  members: Member[]
  now: Date
  wide: boolean
  landed: string | null
  lifted: string | null
  onOpen: (o: Occurrence) => void
  onTick: (o: Occurrence) => void
}

/** What can be picked up: an event of a linked calendar stays where that calendar has it. */
const held = (o: Occurrence) => (o.event.from ? undefined : o.key)

const label = (o: Occurrence, members: Member[]) => `${o.event.title}, ${format(o.start, 'EEEE, MMMM d')}, ${whenLine(o)}, ${whoWords(o.event.who, members)}${o.event.from ? `, from ${o.event.from}` : ''}${o.event.todo ? (o.done ? ', done' : ', to do') : ''}`

function TickBox({ o, onTick }: { o: Occurrence; onTick: (o: Occurrence) => void }) {
  return (
    <button type="button" className={o.done ? 'cal-tick is-done' : 'cal-tick'} role="checkbox" aria-checked={o.done} aria-label={`${o.event.title} done`} data-press onClick={() => onTick(o)}>
      <span aria-hidden>{o.done ? <CheckIcon /> : null}</span>
    </button>
  )
}

/** An event as one line: the all-day row, a wide month. */
function Chip({ o, members, landed, lifted, onOpen, wide }: { o: Occurrence } & Shared) {
  return (
    <button type="button" className={['cal-chip', o.key === landed ? 'is-landed' : '', o.key === lifted ? 'is-lifted' : '', o.done ? 'is-done' : '', o.event.from ? 'is-linked' : ''].filter(Boolean).join(' ')} data-occ={held(o)} data-tone={toneFor(o.event.who, members)} onClick={() => onOpen(o)} aria-label={label(o, members)}>
      <StickerArt id={o.event.sticker} />
      <span className="truncate">{o.event.title}</span>
      {wide && !o.event.allDay ? <span className="cal-chip-time">{format(o.start, o.start.getMinutes() ? 'h:mm' : 'h a')}</span> : null}
    </button>
  )
}

function Born({ text, tone }: { text: string; tone: string }) {
  return (
    <span className="cal-chip is-born" data-tone={tone} title={text}>
      <StickerArt id="cake" />
      <span className="truncate">{text}</span>
    </span>
  )
}

type Ghost = { start: Date; end: Date; allDay: boolean; title: string; sticker: string | null; tone: string } | null

function TimeGrid({ days, strip, date, occs, born, target, ghost, stretching, dayHours, onDate, onSlot, scrollAt, ...shared }: { scrollAt: RefObject<number | null>; days: Date[]; strip: Date[]; date: Date; occs: Occurrence[]; born: ReturnType<typeof birthdays>; target: string | null; ghost: Ghost; stretching: string | null; dayHours: [number, number]; onDate: (d: Date, view?: View) => void; onSlot: (s: Spot) => void } & Shared) {
  const { members, now, wide } = shared
  const single = days.length === 1
  const scroller = useRef<HTMLDivElement>(null)
  const [hour, setHour] = useState(56)
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    // On the wall the waking day fits; on a phone an hour stays large enough to hold.
    const px = wide ? Math.min(84, Math.max(48, el.clientHeight / 13)) : 56
    setHour(px)
    const first = occs.filter((o) => !isBanner(o)).map((o) => o.start.getHours())
    const from = days.some((d) => isSameDay(d, now)) ? now.getHours() - (wide ? 3 : 1.5) : Math.min(...first, 9) - 0.5
    el.scrollTop = scrollAt.current ?? Math.max(0, from * px)
    // Only when the page of days is turned: later renders leave the scroll where the finger put it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wide])
  const banners = occs.filter(isBanner)
  const style = { '--days': days.length, '--hour': `${hour}px` } as CSSProperties
  return (
    <div className="cal-time" style={style}>
      <div className={single ? 'cal-strip' : 'cal-heads'} data-swipe>
        {strip.map((d) => (
          <button key={dayKey(d)} type="button" className={['cal-head', isSameDay(d, now) ? 'is-today' : '', single && isSameDay(d, date) ? 'is-chosen' : '', target === dayKey(d) ? 'is-target' : ''].filter(Boolean).join(' ')} data-day={dayKey(d)} data-keep onClick={() => onDate(d, 'day')} aria-label={format(d, 'EEEE, MMMM d')} aria-current={isSameDay(d, now) ? 'date' : undefined}>
            <span className="cal-head-name">{format(d, wide ? 'EEE' : 'EEEEE')}</span>
            <span className="cal-head-num">{format(d, 'd')}</span>
          </button>
        ))}
      </div>
      <div className="cal-banners">
        <span className="cal-gutter">all day</span>
        {days.map((d) => (
          <div key={dayKey(d)} className={target === dayKey(d) ? 'cal-banner is-target' : 'cal-banner'} data-day={dayKey(d)}>
            {born.filter((b) => b.day === dayKey(d)).map((b) => (
              <Born key={b.who} text={b.text} tone={toneFor([b.who], members)} />
            ))}
            {banners.filter((o) => onDay(o, d)).map((o) => (
              <Chip key={o.key} o={o} {...shared} />
            ))}
          </div>
        ))}
      </div>
      <div ref={scroller} className="cal-scroll" data-scroll data-swipe onScroll={(e) => { scrollAt.current = e.currentTarget.scrollTop }}>
        <div className="cal-hours">
          <div className="cal-gutter-col" aria-hidden>
            {Array.from({ length: 23 }, (_, i) => (
              <span key={i} className="cal-hour-label" style={{ top: `calc(var(--hour) * ${i + 1})` }}>
                {format(new Date(2000, 0, 1, i + 1), 'h a')}
              </span>
            ))}
          </div>
          {days.map((d) => {
            const today = isSameDay(d, now)
            const minutes = now.getHours() * 60 + now.getMinutes()
            return (
              <div
                key={dayKey(d)}
                className={today ? 'cal-col is-today' : 'cal-col'}
                data-col={dayKey(d)}
                style={{ '--from': dayHours[0], '--to': dayHours[1] } as CSSProperties}
                onClick={(e) => {
                  if (e.target !== e.currentTarget) return
                  const box = e.currentTarget.getBoundingClientRect()
                  onSlot({ day: d, minutes: Math.min(23 * 60 + 30, Math.max(0, Math.floor((((e.clientY - box.top) / box.height) * 1440) / 30) * 30)) })
                }}
              >
                {layoutDay(occs, d, Math.ceil((26 / hour) * 60)).map((b) => (
                  <EventBlock key={b.o.key} b={b} single={single} hour={hour} stretching={stretching === b.o.key} {...shared} />
                ))}
                {ghost && !ghost.allDay && isSameDay(ghost.start, d) ? (
                  <div className="cal-block is-ghost" data-tone={ghost.tone} style={spanStyle(ghost.start.getHours() * 60 + ghost.start.getMinutes(), Math.max(30, (ghost.end.getTime() - ghost.start.getTime()) / 60_000))} data-testid="landing">
                    <span className="cal-landing-time">{format(stretching ? ghost.end : ghost.start, 'h:mm a')}</span>
                    <span className="cal-block-main">
                      <span className="cal-block-in">
                      {(ghost.end.getTime() - ghost.start.getTime()) / 3_600_000 * hour >= 40 ? <StickerArt id={ghost.sticker} className="cal-block-art" /> : null}
                      <span className="cal-block-title">{single || wide ? ghost.title : softWords(ghost.title)}</span>
                      {/* A long one can start above what is on screen, and its time with it. */}
                      {wide || single ? <span className="cal-block-sub">{timeRange(ghost.start, ghost.end)}</span> : null}
                      </span>
                    </span>
                  </div>
                ) : null}
                {today ? <span className="cal-now" style={{ top: `calc(var(--hour) * ${minutes / 60})` }} aria-hidden /> : null}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

const spanStyle = (top: number, minutes: number): CSSProperties => ({ top: `calc(var(--hour) * ${top / 60})`, height: `calc(var(--hour) * ${Math.min(minutes, 1440 - top) / 60} - 2px)` })

function EventBlock({ b, single, hour, stretching, members, wide, landed, lifted, onOpen, onTick }: { b: Block; single: boolean; hour: number; stretching: boolean } & Shared) {
  const { o } = b
  const px = ((b.bottom - b.top) / 60) * hour
  // Beside another event a column of the wall is as narrow as a phone's, and is laid out like one.
  const roomy = single || (wide && b.lanes === 1)
  const cls = ['cal-block', roomy ? 'is-roomy' : '', roomy && !single ? 'is-week' : '', px < 44 ? 'is-low' : '', o.key === landed ? 'is-landed' : '', o.key === lifted || stretching ? 'is-lifted' : '', o.done ? 'is-done' : '', o.event.from ? 'is-linked' : ''].filter(Boolean).join(' ')
  return (
    <div className={cls} data-occ={held(o)} data-tone={toneFor(o.event.who, members)} style={{ ...spanStyle(b.top, b.bottom - b.top), left: `calc(${(b.lane / b.lanes) * 100}% + 1px)`, width: `calc(${100 / b.lanes}% - 3px)` }}>
      <button type="button" className="cal-block-main" onClick={() => onOpen(o)} aria-label={label(o, members)}>
        <span className="cal-block-in">
        {hasSticker(o.event.sticker) && (roomy || px >= 40) && !(o.event.todo && roomy && !single) ? <StickerArt id={o.event.sticker} className="cal-block-art" /> : null}
        <span className="cal-block-text">
          <span className="cal-block-title">{roomy ? o.event.title : softWords(o.event.title)}</span>
          {roomy && px >= 40 ? (
            <span className="cal-block-sub">
              {single ? whenLine(o) : format(o.start, 'h:mm a')}
              {single ? ` · ${whoWords(o.event.who, members)}` : ''}
            </span>
          ) : null}
          {single && o.event.notes && px >= 72 ? <span className="cal-block-sub cal-block-notes">{o.event.notes}</span> : null}
        </span>
        </span>
      </button>
      {o.event.todo && roomy && b.lanes < (single ? 3 : 2) ? <TickBox o={o} onTick={onTick} /> : null}
      {o.event.from ? null : <span className="cal-grip" data-grip={o.key} aria-hidden />}
    </div>
  )
}

function MonthGrid({ days, date, occs, born, target, onDate, ...shared }: { days: Date[]; date: Date; occs: Occurrence[]; born: ReturnType<typeof birthdays>; target: string | null; onDate: (d: Date, view?: View) => void } & Shared) {
  const { members, now, wide } = shared
  // Five rows are enough in most months, and a row that is all next month's days says nothing.
  const shown = isSameMonth(days[35], date) ? days : days.slice(0, 35)
  const room = wide ? 3 : 2
  return (
    <div className="cal-month" data-swipe style={{ '--weeks': shown.length / 7 } as CSSProperties}>
      <div className="cal-month-names" aria-hidden>
        {shown.slice(0, 7).map((d) => (
          <span key={dayKey(d)}>{format(d, wide ? 'EEE' : 'EEEEE')}</span>
        ))}
      </div>
      <div className="cal-month-grid">
        {shown.map((d) => {
          const key = dayKey(d)
          const list = occs.filter((o) => onDay(o, d))
          const bd = born.filter((b) => b.day === key)
          const fits = Math.max(0, room - bd.length)
          const some = list.length > fits ? list.slice(0, fits - (wide ? 0 : 1)) : list
          const cls = ['cal-cell', isSameMonth(d, date) ? '' : 'is-other', isSameDay(d, now) ? 'is-today' : '', !wide && isSameDay(d, date) ? 'is-chosen' : '', target === key ? 'is-target' : ''].filter(Boolean).join(' ')
          return (
            <div key={key} className={cls} data-day={key} data-keep onClick={(e) => (wide && e.target instanceof Element && e.target.closest('.cal-chip') ? undefined : onDate(d, wide ? 'day' : 'month'))}>
              <button type="button" className="cal-cell-num" aria-label={`${format(d, 'EEEE, MMMM d')}, ${list.length} event${list.length === 1 ? '' : 's'}`} aria-current={isSameDay(d, now) ? 'date' : undefined}>
                {format(d, 'd')}
              </button>
              <span className="cal-cell-list">
                {bd.map((b) => (wide ? <Born key={b.who} text={b.text} tone={toneFor([b.who], members)} /> : <span key={b.who} className="cal-dot is-born" data-tone={toneFor([b.who], members)} title={b.text}><StickerArt id="cake" /></span>))}
                {some.map((o) =>
                  wide ? (
                    <Chip key={o.key} o={o} {...shared} />
                  ) : (
                    <span key={o.key} className={['cal-dot', o.key === shared.lifted ? 'is-lifted' : '', o.event.from ? 'is-linked' : ''].filter(Boolean).join(' ')} data-occ={held(o)} data-tone={toneFor(o.event.who, members)}>
                      <StickerArt id={o.event.sticker} />
                    </span>
                  ),
                )}
                {list.length > some.length ? <span className="cal-more">+{list.length - some.length}</span> : null}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Close enough to be called by its weekday alone. */
const isWithin = (d: Date, now: Date) => differenceInCalendarDays(d, now) < 7

/** One day as a list: under the phone's month, and beside the calendar on the wall. */
function Agenda({ day, occs, born, members, now, onOpen, onTick, lifted, title, dated = false, empty = 'Nothing yet. Drag a sticker onto the day.' }: { day: Date; /** Each row says its day too. */ dated?: boolean; occs: Occurrence[]; born: ReturnType<typeof birthdays>; title?: ReactNode; empty?: string } & Pick<Shared, 'members' | 'now' | 'onOpen' | 'onTick' | 'lifted'>) {
  return (
    <section className="cal-agenda" data-testid="agenda">
      <h2 className="cal-agenda-title">{title ?? dayWord(day, now)}</h2>
      {born.map((b) => (
        <p key={b.who} className="cal-agenda-born" data-tone={toneFor([b.who], members)}>
          <StickerArt id="cake" /> {b.text}
        </p>
      ))}
      {occs.length === 0 && born.length === 0 ? <p className="small muted">{empty}</p> : null}
      <ul>
        {occs.map((o) => (
          <li key={o.key} className={['cal-row', o.key === lifted ? 'is-lifted' : '', o.done ? 'is-done' : '', o.event.from ? 'is-linked' : ''].filter(Boolean).join(' ')} data-occ={held(o)} data-tone={toneFor(o.event.who, members)}>
            <button type="button" className="cal-row-main" onClick={() => onOpen(o)} aria-label={label(o, members)}>
              <span className="cal-disc" aria-hidden>
                <StickerArt id={o.event.sticker} />
              </span>
              <span className="cal-row-text">
                <span className="cal-row-title truncate">{o.event.title}</span>
                <span className="small muted truncate">
                  {dated ? `${format(o.start, isWithin(o.start, now) ? 'EEEE' : 'EEE, MMM d')}${o.event.allDay ? '' : ` ${format(o.start, 'h:mm a')}`}` : whenLine(o)} · {whoWords(o.event.who, members)}
                </span>
              </span>
              {dated ? <span className="cal-row-soon">{countdown(o, now)}</span> : null}
            </button>
            {o.event.todo ? <TickBox o={o} onTick={onTick} /> : null}
          </li>
        ))}
      </ul>
    </section>
  )
}

