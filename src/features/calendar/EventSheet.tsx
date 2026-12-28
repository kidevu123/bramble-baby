import { addDays, differenceInCalendarDays, format, startOfDay } from 'date-fns'
import { useState } from 'react'
import { FieldGroup, PillChoice, TextField, TimeField } from '../../components/ui/Field'
import { Segmented } from '../../components/ui/Segmented'
import { Sheet } from '../../components/ui/Sheet'
import { Toggle } from '../../components/ui/Toggle'
import { NoteField } from '../log/LogFields'
import { SheetFooter } from '../log/SheetFooter'
import { dayKey, detach, fromLocal, occurrences, onThe, REPEAT_LABEL, retime, skipDay, stickerOf, STICKERS, tick, toLocal, toneFor, type CalendarEvent, type Changes, type Member, type Repeat } from '../../lib/calendar'
import { StickerArt } from './StickerArt'

const REMIND: { value: string; label: string }[] = [
  { value: '', label: 'None' },
  { value: '0', label: 'At the time' },
  { value: '10', label: '10 min' },
  { value: '60', label: '1 hour' },
  { value: '1440', label: '1 day' },
]
const REMIND_ALL_DAY = [
  { value: '', label: 'None' },
  { value: '0', label: '9 AM that day' },
  { value: '1440', label: '9 AM the day before' },
]
const REPEATS = [{ value: '', label: 'Never' }, ...(Object.keys(REPEAT_LABEL) as Repeat[]).map((r) => ({ value: r as string, label: REPEAT_LABEL[r] }))]

interface Opened {
  event: CalendarEvent
  day: string
  isNew: boolean
}

/** One event: what, when, for whom. In the colour of whom it is for. */
export function EventSheet({ open, members, now, onClose, onChange }: { open: Opened | null; members: Member[]; now: Date; onClose: () => void; onChange: (c: Changes, text: string) => Promise<string | null> }) {
  const [who, setWho] = useState<{ of: Opened; who: string[] } | null>(null)
  const mine = open ? (who?.of === open ? who.who : open.event.who) : []
  return (
    <Sheet open={open !== null} title={open?.isNew ? 'New event' : 'Event'} tone={toneFor(mine, members)} onClose={onClose}>
      {open ? <Form key={`${open.event.id}/${open.day}`} opened={open} who={mine} setWho={(w) => setWho({ of: open, who: w })} members={members} now={now} onClose={onClose} onChange={onChange} /> : null}
    </Sheet>
  )
}

function Form({ opened, who, setWho, members, now, onClose, onChange }: { opened: Opened; who: string[]; setWho: (w: string[]) => void; members: Member[]; now: Date; onClose: () => void; onChange: (c: Changes, text: string) => Promise<string | null> }) {
  const { event, day, isNew } = opened
  // The day that was tapped, not the first day of a repeat.
  const here = occurrences([event], fromLocal(day), fromLocal(day)).find((o) => o.day === day) ?? null
  const first = here ?? { start: fromLocal(event.start), end: fromLocal(event.end) }
  const repeats = Boolean(event.repeat)
  const [scope, setScope] = useState<'one' | 'all'>('one')
  const one = repeats && scope === 'one'

  const [title, setTitle] = useState(event.title)
  const [sticker, setSticker] = useState(event.sticker)
  const [allDay, setAllDay] = useState(event.allDay)
  const [start, setStart] = useState(first.start)
  const [end, setEnd] = useState(first.end)
  const [repeat, setRepeat] = useState<Repeat | null>(event.repeat)
  const [until, setUntil] = useState(event.until ?? '')
  const [remind, setRemind] = useState(event.remind)
  const [todo, setTodo] = useState(event.todo)
  const [notes, setNotes] = useState(event.notes)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  /** The end goes along with the start, so the length stays. */
  const moveStart = (d: Date) => {
    setEnd(new Date(d.getTime() + (end.getTime() - start.getTime())))
    setStart(d)
  }
  const toggleAllDay = (on: boolean) => {
    setAllDay(on)
    if (on) {
      setStart(startOfDay(start))
      setEnd(startOfDay(end))
    } else {
      const s = new Date(startOfDay(start).getTime())
      s.setHours(9)
      setStart(s)
      setEnd(new Date(s.getTime() + 3_600_000))
    }
    setRemind(null)
  }
  const wrong = allDay ? (end < start ? 'The last day is before the first.' : null) : end <= start ? 'The end has to be after the start.' : null

  async function go(changes: Changes, text: string) {
    if (busy) return
    setBusy(true)
    setError(null)
    const why = await onChange(changes, text)
    setBusy(false)
    if (why) setError(why)
    else onClose()
  }
  function save() {
    const name = title.trim()
    const edits = { title: name, sticker, who, remind, todo, notes: notes.trim() }
    const when = { start: toLocal(start), end: toLocal(end), allDay }
    if (isNew) return void go({ put: [{ ...event, ...edits, ...when, repeat, until: repeat && until ? until : null }], remove: [] }, `${name} is on the calendar`)
    if (one) return void go(detach(event, day, { ...edits, ...when }), `${name} changed for ${onThe(start, now)}`)
    const moved = retime(event, day, { start, end, allDay })
    // A repeat that starts being one, or stops, stands on the day it was opened on.
    const base = repeat === event.repeat ? moved : { ...moved, ...when, skips: [], done: event.done.includes(day) ? [dayKey(start)] : [] }
    void go({ put: [{ ...base, ...edits, repeat, until: repeat && until ? until : null }], remove: [] }, `${name} changed`)
  }
  const remove = () => void go(one ? { put: [skipDay(event, day)], remove: [] } : { put: [], remove: [event] }, one ? `${event.title} is off for ${onThe(first.start, now)}` : `${event.title} deleted`)

  return (
    <>
      {repeats ? (
        <Segmented label="Which days this changes" value={scope} onChange={setScope} options={[{ value: 'one', label: `Only ${format(first.start, 'EEE, MMM d')}` }, { value: 'all', label: 'Every one' }]} />
      ) : null}

      <TextField label="What" hideLabel placeholder="What is happening?" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} {...(isNew && !event.sticker ? { 'data-autofocus': true } : {})} className="text-input cal-title-input" />
      <div className="cal-stickers cal-picker" role="radiogroup" aria-label="Sticker">
        {STICKERS.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={sticker === s.id}
            className={sticker === s.id ? 'cal-sticker is-on' : 'cal-sticker'}
            onClick={() => {
              // A name nobody typed follows the sticker.
              if (!title.trim() || title === stickerOf(sticker)?.label) setTitle(s.label)
              setSticker(sticker === s.id ? null : s.id)
            }}
          >
            <span className="cal-disc" aria-hidden>
              <StickerArt id={s.id} />
            </span>
            <span className="cal-sticker-label">{s.label}</span>
          </button>
        ))}
      </div>

      {here && event.todo && !isNew ? (
        <button type="button" className={here.done ? 'cal-done-btn is-done' : 'cal-done-btn'} onClick={() => void go({ put: [tick(here)], remove: [] }, here.done ? `${event.title} is not done after all` : `${event.title} done`)}>
          {here.done ? 'Done. Tap if it is not' : 'Mark as done'}
        </button>
      ) : null}

      <FieldGroup title="For">
        <div className="pill-choice" role="group" aria-label="Who it is for">
          {members.map((m) => {
            const on = m.id ? who.includes(m.id) : who.length === 0
            return (
              <button key={m.id || 'all'} type="button" aria-pressed={on} data-tone={m.tone} className={on ? 'pill-opt active' : 'pill-opt'} onClick={() => setWho(!m.id ? [] : on ? who.filter((w) => w !== m.id) : [...who, m.id])}>
                {m.name}
              </button>
            )
          })}
        </div>
      </FieldGroup>

      <FieldGroup title="When">
        <div className="cal-switch">
          <span>All day</span>
          <Toggle checked={allDay} onChange={toggleAllDay} label="All day" />
        </div>
        {allDay ? (
          <div className="cal-dates">
            <TextField label="First day" type="date" value={dayKey(start)} onChange={(e) => e.target.value && (setEnd(addDays(fromLocal(e.target.value), Math.max(0, differenceInCalendarDays(end, start)))), setStart(fromLocal(e.target.value)))} />
            <TextField label="Last day" type="date" min={dayKey(start)} value={dayKey(end)} onChange={(e) => e.target.value && setEnd(fromLocal(e.target.value))} />
          </div>
        ) : (
          <>
            <TimeField label="Starts" value={start} onChange={moveStart} future />
            <TimeField label="Ends" value={end} onChange={setEnd} future />
          </>
        )}
        {wrong ? (
          <p className="log-error" role="alert">
            {wrong}
          </p>
        ) : null}
      </FieldGroup>

      {one ? null : (
        <FieldGroup title="Repeat">
          <PillChoice value={repeat ?? ''} onChange={(v) => setRepeat((v || null) as Repeat | null)} options={REPEATS} />
          {repeat ? <TextField label="Until (optional)" type="date" min={dayKey(start)} value={until} onChange={(e) => setUntil(e.target.value)} /> : null}
        </FieldGroup>
      )}

      <FieldGroup title={allDay ? 'Remind' : 'Remind before'}>
        <PillChoice value={remind === null ? '' : String(remind)} onChange={(v) => setRemind(v === '' ? null : Number(v))} options={allDay ? REMIND_ALL_DAY : REMIND} />
      </FieldGroup>

      <div className="cal-switch">
        <span>
          Something to tick off
          <span className="xs muted">A chore: it gets a box, and is crossed out when done.</span>
        </span>
        <Toggle checked={todo} onChange={setTodo} label="Something to tick off" />
      </div>
      <NoteField value={notes} onChange={setNotes} />

      <SheetFooter busy={busy} error={error} disabled={!title.trim() || Boolean(wrong)} onSave={save} onDelete={isNew ? undefined : remove} />
    </>
  )
}
