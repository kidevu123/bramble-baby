import { useEffect, useState } from 'react'
import { OutboxSheet } from '../../features/outbox/OutboxSheet'
import { useChildren } from '../../hooks/useChildren'
import { useLink, useOutbox, useReadAt } from '../../hooks/useOutbox'
import { waitingWords } from '../../lib/waiting'
import { ChevronRightIcon } from '../icons'
import './connection.css'

/** The first question to the server is given this long before the page says it is showing older data. */
const PATIENCE_MS = 1_500

/**
 * One quiet line under the page's name, only when there is something to say: that this is not live (and as of when it
 * was), what is still on this phone, or in orange that an entry needs a person. With a connection and nothing
 * waiting it is not there.
 */
export function ConnectionLine() {
  const { child } = useChildren()
  const link = useLink()
  const items = useOutbox()
  const readAt = useReadAt(child?.id ?? null)
  const [open, setOpen] = useState(false)
  const [patient, setPatient] = useState(true)
  useEffect(() => {
    if (link !== 'checking') return
    const t = setTimeout(() => setPatient(false), PATIENCE_MS)
    return () => clearTimeout(t)
  }, [link])
  const line = waitingWords({ link: link === 'checking' && patient ? 'up' : link, items, readAt, now: new Date() })
  if (!line && !open) return null
  const text = line ? (
    <>
      <span className="conn-dot" aria-hidden />
      <span className="grow">{line.text}</span>
    </>
  ) : null
  return (
    <>
      {line ? (
        <div className={`conn-line is-${line.tone}`} role="status" data-testid="connection-line">
          {items.length ? (
            <button type="button" className="conn-line-in" onClick={() => setOpen(true)}>
              {text}
              <ChevronRightIcon className="conn-chev" aria-hidden />
            </button>
          ) : (
            <span className="conn-line-in">{text}</span>
          )}
        </div>
      ) : null}
      <OutboxSheet open={open} onClose={() => setOpen(false)} />
    </>
  )
}
