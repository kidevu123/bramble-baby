import { format, isToday } from 'date-fns'
import { useMemo, useState } from 'react'
import { ClockIcon } from '../../components/icons'
import { KIND_MARK } from '../../components/icons/kinds'
import { Button } from '../../components/ui/Button'
import { Sheet } from '../../components/ui/Sheet'
import { useChildren } from '../../hooks/useChildren'
import { useLink, useOutbox } from '../../hooks/useOutbox'
import { usePeople } from '../../hooks/usePeople'
import { usePrefs } from '../../hooks/usePrefs'
import { useStorageUnits } from '../../hooks/useStorageUnits'
import { caregiverName } from '../../lib/caregiver'
import type { TimelineItem } from '../../lib/events'
import { dismissProblem, flush, sendAnyway, withdrawEntry, type OutboxItem } from '../../lib/outbox'
import { asTimeline } from '../../lib/waiting-row'
import { LogSheet, type LogRequest } from '../log/LogSheet'
import './outbox.css'

/**
 * The entries that are only on this phone. Those that wait need nothing; those that need a person come first, each with
 * the question in words and its answers. A tap on any opens it like an entry on the timeline.
 */
export function OutboxSheet({ open, onClose, simple = false }: { open: boolean; onClose: () => void; /** The grandparents' screen: answer or remove, no editing. */ simple?: boolean }) {
  const items = useOutbox()
  const { child, children } = useChildren()
  const link = useLink()
  const [request, setRequest] = useState<{ forItem: string; log: LogRequest; child: number } | null>(null)
  const asking = items.filter((i) => i.problem)
  const waiting = items.filter((i) => !i.problem && !i.gone)
  const gone = items.filter((i) => i.gone && !i.problem).length
  const editChild = children.find((c) => c.id === request?.child) ?? child
  return (
    <>
      <Sheet open={open} title="On this phone" onClose={onClose}>
        <div className="stack outbox" data-testid="outbox">
          {asking.map((i) => (
            <Problem key={i.key} item={i} simple={simple} onOpen={(log) => setRequest({ forItem: i.key, log, child: i.child })} />
          ))}
          {waiting.length ? (
            <section className="stack">
              <p className="small muted">
                {link === 'up' ? 'Going out now.' : 'These go out by themselves when Bramble is open and the server can be reached.'}
              </p>
              <ul className="outbox-list card">
                {waiting.map((i) => (
                  <li key={i.key}>
                    <Row item={i} onOpen={simple ? undefined : (log) => setRequest({ forItem: i.key, log, child: i.child })} />
                  </li>
                ))}
              </ul>
              {link !== 'down' ? (
                <Button variant="secondary" block onClick={() => void flush()}>
                  Send now
                </Button>
              ) : null}
            </section>
          ) : null}
          {gone ? <p className="small muted">{gone === 1 ? 'One deleted entry is' : `${gone} deleted entries are`} still to be taken off the server.</p> : null}
          {!items.length ? <p className="muted">Everything has been sent.</p> : null}
        </div>
      </Sheet>
      {editChild ? (
        <LogSheet
          request={request?.log ?? null}
          child={editChild}
          onClose={() => setRequest(null)}
          onSaved={() => {
            // The milk of a saved bottle was put right by hand: the question is answered.
            const it = items.find((i) => i.key === request?.forItem)
            if (it?.problem?.kind === 'milk') dismissProblem(it.key)
          }}
        />
      ) : null}
    </>
  )
}

function useRow(item: OutboxItem, row?: Record<string, unknown>): TimelineItem | null {
  const storage = useStorageUnits(item.child)
  const { prefs } = usePrefs()
  return useMemo(() => (storage ? asTimeline(item.kind, row ?? item, storage, prefs.units) : null), [item, row, storage, prefs.units])
}

const when = (d: Date) => format(d, isToday(d) ? 'h:mm a' : 'EEE h:mm a')

function Row({ item, row, onOpen }: { item: OutboxItem; row?: Record<string, unknown>; onOpen?: (log: LogRequest) => void }) {
  const t = useRow(item, row)
  const Mark = t ? KIND_MARK[t.kind] : ClockIcon
  const inner = (
    <>
      <span className={`icon-circle sm tone-${t?.kind ?? 'note'}`} aria-hidden>
        <Mark />
      </span>
      <span className="grow outbox-main">
        <span className="strong">
          {t?.title ?? 'Entry'} <span className="outbox-when">{when(t?.at ?? new Date(item.queued))}</span>
        </span>
        {t?.detail ? <span className="small muted">{t.detail}</span> : null}
      </span>
    </>
  )
  return onOpen && t && t.kind !== 'contractions' ? (
    <button type="button" className="outbox-row" onClick={() => onOpen({ kind: t.kind, editing: t })}>
      {inner}
    </button>
  ) : (
    <div className="outbox-row">{inner}</div>
  )
}

function Problem({ item, simple, onOpen }: { item: OutboxItem; simple: boolean; onOpen: (log: LogRequest) => void }) {
  const { names } = usePeople()
  const problem = item.problem!
  const twinTags = problem.twin?.tags
  const twinBy = caregiverName(Array.isArray(twinTags) ? (twinTags.find((x): x is string => typeof x === 'string' && x.startsWith('caregiver:'))?.slice(10) ?? null) : null, names) ?? 'Someone else'
  const saved = problem.kind === 'milk' ? item.saved : undefined
  const mine = useRow(item, saved)
  const edit = () => mine && onOpen({ kind: mine.kind, editing: mine })
  return (
    <section className="outbox-ask card card-pad stack" data-testid={`outbox-${problem.kind}`}>
      {problem.kind === 'twin' ? (
        <>
          <h3>Is this the same one?</h3>
          <Labelled label={`${twinBy} logged`}>
            <Row item={item} row={problem.twin} />
          </Labelled>
          <Labelled label="You logged, with no connection">
            <Row item={item} />
          </Labelled>
          <div className="outbox-actions">
            <Button block onClick={() => withdrawEntry(item.localId)}>
              Same one, remove mine
            </Button>
            <Button variant="secondary" block onClick={() => sendAnyway(item.key)}>
              Both happened, send mine
            </Button>
          </div>
        </>
      ) : problem.kind === 'milk' ? (
        <>
          <h3>Saved, but the milk needs a look</h3>
          <Row item={item} row={saved} />
          <p className="small">{problem.text}</p>
          <div className="outbox-actions">
            {!simple && item.kind === 'feedings' ? (
              <Button block onClick={edit}>
                Pick the milk
              </Button>
            ) : null}
            <Button variant="secondary" block onClick={() => dismissProblem(item.key)}>
              {item.kind === 'feedings' ? 'Leave the stash as it is' : 'OK'}
            </Button>
          </div>
        </>
      ) : (
        <>
          <h3>This one could not be saved</h3>
          <Row item={item} />
          <p className="small">{problem.text}</p>
          <div className="outbox-actions">
            {!simple && mine && mine.kind !== 'contractions' ? (
              <Button block onClick={edit}>
                Fix it
              </Button>
            ) : null}
            <Button variant="secondary" block onClick={() => withdrawEntry(item.localId)}>
              Remove it
            </Button>
          </div>
        </>
      )}
    </section>
  )
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="outbox-pair">
      <span className="small muted">{label}</span>
      {children}
    </div>
  )
}
