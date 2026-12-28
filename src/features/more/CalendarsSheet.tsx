import { useState } from 'react'
import { CalendarIcon } from '../../components/icons'
import { About } from '../../components/ui/About'
import { Button } from '../../components/ui/Button'
import { FieldGroup, TextField } from '../../components/ui/Field'
import { Segmented } from '../../components/ui/Segmented'
import { Sheet } from '../../components/ui/Sheet'
import { useChildren } from '../../hooks/useChildren'
import { useLinkedCalendars } from '../../hooks/useLinkedCalendars'
import { useNow } from '../../hooks/useNow'
import { usePeople } from '../../hooks/usePeople'
import { describeApiError } from '../../lib/api/client'
import type { LinkedCalendar } from '../../lib/api/companion'
import { membersOf, whoWords, type Member } from '../../lib/calendar'
import { calendarLine } from '../../lib/linked-calendars'
import './connection.css'
import './widget.css'
import './calendars.css'

type Links = ReturnType<typeof useLinkedCalendars>
type Kind = 'google' | 'iphone' | 'other'

/**
 * Settings › Integrations › Calendars: the calendars the family already keeps, read into Bramble's by their private link
 * (server/linked_calendars.py). One link covers whatever lands on that calendar, a doctor's app's visits too.
 */
export function CalendarsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} title="Calendar" onClose={onClose}>
      {open ? <Body /> : null}
    </Sheet>
  )
}

function Body() {
  const links = useLinkedCalendars(true)
  const { children } = useChildren()
  const { people } = usePeople()
  const members = membersOf(children, people)
  const now = useNow(30_000)
  const { calendars } = links
  const [adding, setAdding] = useState(false)
  const failed = links.sync.error ?? links.change.error ?? links.remove.error
  if (!calendars) return <p className="small muted">{links.error ? describeApiError(links.error) : 'Checking…'}</p>
  return (
    <div className="stack conn-sheet">
      {calendars.length ? (
        <>
          <ul className="card linked-list" aria-label="Linked calendars">
            {calendars.map((c) => (
              <Row key={c.id} calendar={c} members={members} links={links} now={now} />
            ))}
          </ul>
          <p className="small">They show in the Calendar tab, outlined. Bramble looks every 10 minutes and never changes them.</p>
          <div className="row">
            <Button variant="secondary" onClick={() => links.sync.mutate()} loading={links.sync.isPending}>
              Read now
            </Button>
            {adding ? null : (
              <Button variant="secondary" onClick={() => setAdding(true)}>
                Add another
              </Button>
            )}
          </div>
          {failed ? (
            <p className="small conn-error" role="alert">
              {describeApiError(failed)}
            </p>
          ) : null}
        </>
      ) : (
        <div className="conn-band idle">
          <span className="conn-band-icon">
            <CalendarIcon />
          </span>
          <span className="grow">
            <span className="conn-band-title">See your own calendar here</span>
            <span className="small conn-band-line">Whatever lands on it shows up for the whole family.</span>
          </span>
        </div>
      )}
      {adding || !calendars.length ? <Add members={members} links={links} onDone={() => setAdding(false)} /> : null}
      <About label="About linked calendars">
        <p>A doctor’s app with an “Add to calendar” button (Kaiser Permanente, MyChart) can put a visit on this calendar. Pick the one you linked when it asks which. One tap when you book, and everyone sees it in Bramble. If the visit is moved, add it again: most of these apps do not update what they added.</p>
        <p>A title with your child’s name in it takes your child’s colour.</p>
        <p>Everyone who uses this Bramble sees what is on a linked calendar. Private events show as “Busy”. A calendar kept for the family is a better one to link than a work calendar.</p>
        <p>The link lets anyone who has it read that calendar, so Bramble keeps it on your server and never shows it again.</p>
        <p>A change can take a while to get here: that depends on the calendar, and Google’s link may lag by hours. Reminders come from the calendar itself, not from Bramble.</p>
      </About>
    </div>
  )
}

function Row({ calendar: c, members, links, now }: { calendar: LinkedCalendar; members: Member[]; links: Links; now: Date }) {
  const [open, setOpen] = useState(false)
  return (
    <li>
      <button type="button" className="linked-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <CalendarIcon aria-hidden />
        <span className="grow">
          <span className="linked-name">{c.name}</span>
          <span className={c.problem ? 'small linked-line is-bad' : 'small muted linked-line'}>
            {whoWords(c.who, members)} · {calendarLine(c, now)}
          </span>
        </span>
      </button>
      {open ? (
        <div className="linked-more">
          <Who members={members} who={c.who} onChange={(who) => links.change.mutate({ id: c.id, who })} />
          <Button variant="danger" onClick={() => links.remove.mutate(c.id)} loading={links.remove.isPending}>
            Stop reading it
          </Button>
        </div>
      ) : null}
    </li>
  )
}

function Who({ members, who, onChange }: { members: Member[]; who: string[]; onChange: (who: string[]) => void }) {
  return (
    <div className="pill-choice" role="group" aria-label="Whose calendar it is">
      {members.map((m) => {
        const on = m.id ? who.includes(m.id) : who.length === 0
        return (
          <button key={m.id || 'all'} type="button" aria-pressed={on} data-tone={m.tone} className={on ? 'pill-opt active' : 'pill-opt'} onClick={() => onChange(!m.id ? [] : on ? who.filter((w) => w !== m.id) : [...who, m.id])}>
            {m.name}
          </button>
        )
      })}
    </div>
  )
}

const HOW: Record<Kind, string[]> = {
  google: ['On a computer open calendar.google.com. The phone app does not show the link.', 'Point at the calendar on the left, click ⋮, then Settings and sharing.', 'Under Integrate calendar copy “Secret address in iCal format”.'],
  iphone: ['In the iPhone’s Calendar app tap Calendars, then ⓘ beside an iCloud calendar.', 'Switch on Public Calendar.', 'Tap Share Link, then Copy.'],
  other: ['Look in that calendar’s settings for “publish”, “subscribe” or “ICS”.', 'Copy the link. It starts with https:// or webcal://.'],
}

function Add({ members, links, onDone }: { members: Member[]; links: Links; onDone: () => void }) {
  const [kind, setKind] = useState<Kind>('google')
  const [url, setUrl] = useState('')
  const [who, setWho] = useState<string[]>([])
  const { add } = links
  return (
    <form
      className="stack conn-form"
      onSubmit={(e) => {
        e.preventDefault()
        add.mutate({ url: url.trim(), who }, { onSuccess: onDone })
      }}
    >
      <Segmented
        label="Which calendar"
        value={kind}
        onChange={setKind}
        options={[
          { value: 'google', label: 'Google' },
          { value: 'iphone', label: 'iPhone' },
          { value: 'other', label: 'Other' },
        ]}
      />
      <ol className="widget-steps linked-steps">
        {HOW[kind].map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {kind === 'iphone' ? <p className="small">“Public” means anyone with the link can read it. Link a calendar you keep for the family, not a private one.</p> : null}
      <TextField label="Paste the link" type="url" inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
      <FieldGroup title="Whose is it?">
        <Who members={members} who={who} onChange={setWho} />
      </FieldGroup>
      {add.error ? (
        <p className="small conn-error" role="alert">
          {describeApiError(add.error)}
        </p>
      ) : null}
      <Button type="submit" size="lg" block disabled={!url.trim()} loading={add.isPending}>
        Link this calendar
      </Button>
    </form>
  )
}
