import { Sheet } from '../../components/ui/Sheet'
import { dayWord, isBanner, toneFor, whenLine, whoWords, type Member, type Occurrence } from '../../lib/calendar'
import { StickerArt } from './StickerArt'

/** An event of a linked calendar: what it is, when, where, and where it is changed. */
export function LinkedSheet({ o, members, now, onClose }: { o: Occurrence | null; members: Member[]; now: Date; onClose: () => void }) {
  return (
    <Sheet open={o !== null} title="Event" tone={toneFor(o?.event.who ?? [], members)} onClose={onClose}>
      {o ? (
        <div className="cal-look" data-testid="linked-event">
          <span className="cal-disc" aria-hidden>
            <StickerArt id={o.event.sticker} />
          </span>
          <h3 className="cal-look-title">{o.event.title}</h3>
          <p className="cal-look-when">
            {dayWord(o.start, now)}
            {o.end > o.start && isBanner(o) ? ` to ${dayWord(o.end, now)}` : ''}
            {isBanner(o) ? '' : `, ${whenLine(o)}`}
          </p>
          <p className="muted">{whoWords(o.event.who, members)}</p>
          {o.event.place ? (
            <a className="btn btn-secondary btn-md cal-look-place" href={`https://maps.apple.com/?q=${encodeURIComponent(o.event.place)}`} target="_blank" rel="noreferrer">
              {o.event.place}
            </a>
          ) : null}
          {o.event.notes ? <p className="cal-look-notes">{o.event.notes}</p> : null}
          <p className="small muted">From {o.event.from}. Change it there and Bramble follows.</p>
        </div>
      ) : null}
    </Sheet>
  )
}
