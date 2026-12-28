import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Sheet } from '../../components/ui/Sheet'
import { BellIcon, CalendarIcon, ChartIcon, FaceIcon, MilkBagIcon, MoonIcon, ScaleIcon, TrashIcon } from '../../components/icons'
import { KIND_MARK } from '../../components/icons/kinds'
import { ck, useInvalidateCompanion } from '../../hooks/useCompanionEvents'
import { companion } from '../../lib/api/companion'
import type { Child, EventKind } from '../../lib/api/types'
import { Button } from '../../components/ui/Button'
import { clearQuestion, groupReminders, plannedRows, skipItems, splitUpcoming, type InboxRow } from '../../lib/inbox'
import { clearDeliveredNotifications, inboxClearedAt, markInboxCleared, recentlySent } from '../../lib/push'
import { formatWhen } from '../../lib/time'
import { NotificationStatus } from '../notifications/NotificationStatus'
import { useSaver } from '../log/useSaver'
import '../log/activity.css'
import './inbox.css'

/** What each computed reminder kind is called in the list (server/nudges.py kinds). */
const NUDGE_LABEL: Record<string, string> = { feed: 'Feeding due', pump: 'Pump due', diaper: 'Diaper check', summary: 'Evening summary', weight: 'Hatch weight', supply: 'Pumping down', morning: 'Morning report', guide: 'What to expect', update: 'New version' }

/** What a row is about, in the colour and drawing its tile has. */
function mark(tag: string): { Icon: (typeof KIND_MARK)[EventKind]; tone: string } {
  if (tag.startsWith('milk:')) return { Icon: MilkBagIcon, tone: 'feeding' }
  if (tag.startsWith('nap')) return { Icon: MoonIcon, tone: 'sleep' }
  const kind = tag.startsWith('nudge:') ? tag.slice(6) : tag.startsWith('reminder:') ? tag.slice(9) : ''
  if (kind === 'feed') return { Icon: KIND_MARK.bottle, tone: 'bottle' }
  if (kind === 'pump' || kind === 'supply') return { Icon: KIND_MARK.pumping, tone: 'pumping' }
  if (kind === 'summary') return { Icon: ChartIcon, tone: 'growth' }
  if (kind === 'morning') return { Icon: MoonIcon, tone: 'sleep' }
  if (kind === 'weight') return { Icon: ScaleIcon, tone: 'growth' }
  if (tag.startsWith('calendar:')) return { Icon: CalendarIcon, tone: 'default' }
  if (kind === 'guide') return { Icon: FaceIcon, tone: 'milestones' }
  if (kind in KIND_MARK) return { Icon: KIND_MARK[kind as EventKind], tone: kind }
  return { Icon: BellIcon, tone: 'note' }
}

/** The envelope icon in the header: every upcoming reminder and alert for this child, in one place. */
export function InboxSheet({ open, child, onClose }: { open: boolean; child: Child; onClose: () => void }) {
  const invalidate = useInvalidateCompanion()
  const { run, busy, error } = useSaver(child.id, () => invalidate(child.id))
  // Always read afresh, and again while the sheet is open: the planners rewrite their rows (new ids, new moments),
  // and a list a quarter of a minute old had a trash that pointed at rows no longer there.
  const reminders = useQuery({ queryKey: ck.reminders(child.id), queryFn: () => companion.reminders.list(child.id), enabled: open, staleTime: 0, refetchInterval: open ? 30_000 : false })
  const [clearedAt, setClearedAt] = useState(inboxClearedAt)
  const [showLater, setShowLater] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const now = new Date()
  // What is planned, said as what is ahead: a bag of milk is one row with the moment to use it by, never "expired" months early.
  const upcoming = plannedRows((reminders.data ?? []).filter((r) => !r.sent), now)
  const { soon, later, milkNote } = splitUpcoming(upcoming, now)
  // Remove (one row) and Clear (the rows listed): they leave the plan and are never sent. Named by id and by tag and
  // moment, so a row re-planned under a new id since the list was read is still found. A failure reads the list again.
  const remove = (rows: InboxRow[]) =>
    run(() =>
      companion.reminders.skip(child.id, skipItems(rows)).catch((err: unknown) => {
        invalidate(child.id)
        throw err
      }),
    ).then(() => setConfirming(false))
  const recent = groupReminders(recentlySent(reminders.data ?? [], clearedAt, 40)).slice(0, 10)
  // Clear: this phone's list of what was sent, and Bramble's notifications still on its lock screen. The server
  // keeps its record of what went out (it is what stops a note from being sent twice).
  const clear = () => {
    setClearedAt(markInboxCleared())
    void clearDeliveredNotifications()
  }
  const label = (r: { tag: string; title: string }) => {
    const tag = r.tag
    if (tag.startsWith('nap')) return 'Nap window'
    if (tag === 'nudge:activity') {
      // "Dad logged a bottle" → "Logged by Dad"
      const who = /^(.+?) logged\b/.exec(r.title)?.[1]
      return who ? `Logged by ${who}` : 'Caregiver ping'
    }
    if (tag.startsWith('nudge:')) return NUDGE_LABEL[tag.slice(6)] ?? 'Reminder'
    if (tag.startsWith('milk:')) return 'Milk'
    if (tag.startsWith('reminder:') && tag.length > 9) return tag.slice(9)[0].toUpperCase() + tag.slice(10)
    return 'Reminder'
  }
  const planned = (row: InboxRow) => {
    const { Icon, tone } = mark(row.first.tag)
    return (
      <li key={row.first.id} className="inbox-row">
        <span className={`icon-circle sm tone-${tone}`} aria-hidden>
          <Icon />
        </span>
        <span className="grow">
          <span className="inbox-title">{row.title}</span>
          {row.detail ? (
            <span className="inbox-line" data-testid="inbox-detail">
              {row.detail}
            </span>
          ) : null}
          <span className="inbox-line muted">{row.when ?? `${label(row.first)} · ${formatWhen(row.first.at, now)}`}</span>
        </span>
        <button type="button" className="sheet-icon-btn" aria-label={`Remove: ${row.title}`} disabled={busy} onClick={() => remove([row])}>
          <TrashIcon />
        </button>
      </li>
    )
  }
  return (
    <Sheet open={open} title="Notifications" onClose={onClose}>
      <NotificationStatus child={child.id} />
      <section className="stack" data-testid="inbox-planned">
        <div className="inbox-head">
          <h3>Next 24 hours</h3>
          {soon.length && !confirming ? (
            <button type="button" className="link-btn" data-testid="inbox-clear" disabled={busy} onClick={() => setConfirming(true)}>
              Clear
            </button>
          ) : null}
        </div>
        {confirming && soon.length ? (
          <div className="stack inbox-confirm" data-testid="inbox-confirm">
            <p className="small">{clearQuestion(soon)}</p>
            <div className="row gap">
              <Button variant="outline" onClick={() => setConfirming(false)} disabled={busy}>
                Keep them
              </Button>
              <Button onClick={() => remove(soon)} loading={busy}>
                Take them off
              </Button>
            </div>
          </div>
        ) : null}
        {error ? (
          <p className="log-error" role="alert">
            {error}
          </p>
        ) : null}
        {soon.length ? <ul className="inbox-list card">{soon.map(planned)}</ul> : <p className="small muted">{upcoming.length ? 'Nothing planned.' : 'Nothing planned. Tap the alarm on any tile to add a reminder.'}</p>}
        {later.length ? (
          <button type="button" className="link-btn" data-testid="inbox-more" aria-expanded={showLater} onClick={() => setShowLater(!showLater)}>
            {showLater ? 'Hide what is later' : `${later.length} later · Show`}
          </button>
        ) : null}
        {showLater && later.length ? <ul className="inbox-list card">{later.map(planned)}</ul> : null}
        {milkNote ? (
          <p className="small muted" data-testid="inbox-milk">
            {milkNote}
          </p>
        ) : null}
      </section>
      {recent.length ? (
        <section className="stack" data-testid="inbox-sent">
          <div className="inbox-head">
            <h3>Already sent</h3>
            <button type="button" className="link-btn" onClick={clear}>
              Clear
            </button>
          </div>
          <ul className="inbox-list card">
            {recent.map((row) => (
              <li key={row.first.id} className="inbox-row">
                <span className="grow">
                  <span className="inbox-title">{row.title}</span>
                  {row.detail ? <span className="inbox-line">{row.detail}</span> : null}
                  <span className="inbox-line muted">{formatWhen(row.first.at, now)}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Sheet>
  )
}
