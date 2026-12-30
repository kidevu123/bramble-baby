/** Entries that are only on this phone so far, laid over what the server last said, so every screen shows both. */
import { format, isSameDay } from 'date-fns'
import type { MilkBag, MilkUse, MilkWindows } from './api/companion'
import type { Id } from './api/types'
import type { Link } from './connection'
import { expectedExpiry } from './milk'
import { localRow, type EntryKind, type OutboxItem } from './outbox'

/** Shown among the others: not one taken back, and not one that needs a person first (those are asked about on their own). */
const shown = (i: OutboxItem) => !i.gone && !i.problem

const momentOf = (row: Record<string, unknown>): number => Date.parse(String(row.start ?? row.time ?? `${String(row.date)}T12:00:00`))

/**
 * The server's own row of an entry this phone sent and got no answer about (a slow reply): the same moment and amount. Only
 * one of the two is shown, else a feed stood there twice, and deleting "the double" deleted it for good.
 */
function sameEntry(row: Record<string, unknown>, i: OutboxItem): boolean {
  if (!i.tried || i.saved) return false
  const mine = localRow(i) as unknown as Record<string, unknown>
  return Math.abs(momentOf(row) - momentOf(mine)) < 1000 && Number(row.amount ?? 0) === Number(mine.amount ?? 0)
}

/** `rows` as the server gave them, with the waiting entries of the same kind that fall in the range. */
export function withWaiting<T extends { id: Id }>(rows: T[], items: OutboxItem[], child: Id, kind: EntryKind, range?: { from: Date; to: Date }): T[] {
  const mine = items.filter((i) => i.kind === kind && i.child === child && shown(i))
  if (!mine.length) return rows
  // One that was saved and changed here since: the waiting copy is the newer one.
  const saved = new Set(mine.map((i) => i.saved?.id).filter((id) => id !== undefined))
  const extra = mine
    .map((i) => localRow(i))
    .filter((r) => {
      const at = momentOf(r)
      return !range || (at >= range.from.getTime() && at <= range.to.getTime())
    })
  return [...rows.filter((r) => !saved.has(r.id) && !mine.some((i) => sameEntry(r as unknown as Record<string, unknown>, i))), ...(extra as unknown as T[])]
}

/** A list with an entry the server has just saved in it: replaced where it was, else added when it falls in the range. */
export function landed<T extends { id: Id }>(rows: T[] | undefined, entry: { id: Id }, range?: { from: Date; to: Date }): T[] | undefined {
  if (!rows) return rows
  if (rows.some((r) => r.id === entry.id)) return rows.map((r) => (r.id === entry.id ? (entry as T) : r))
  const at = momentOf(entry as unknown as Record<string, unknown>)
  return range && !(at >= range.from.getTime() && at <= range.to.getTime()) ? rows : [...rows, entry as T]
}

/** The bag a waiting pumping session fills, under the session's own id until the server makes the real one. */
function waitingBag(i: OutboxItem, windows: MilkWindows): MilkBag {
  const b = i.bag!
  return {
    id: i.localId,
    child: i.child,
    code: b.travel_code ?? 'not sent yet',
    pumped_at: b.pumped_at,
    volume_ml: b.volume_ml,
    remaining_ml: b.volume_ml,
    location: b.location,
    thawed: false,
    expires_at: expectedExpiry({ pumpedAt: new Date(b.pumped_at), location: b.location }, b.windows ?? windows).toISOString(),
    status: 'stored',
    pumping_id: i.saved?.id ?? i.localId,
    feeding_id: null,
    notes: b.notes ?? '',
    created: i.queued,
    created_by: null,
    used_at: null,
    used_by: null,
    uses: [],
  }
}

/** The stash after the waiting pumping sessions filled their bags and the waiting bottles took their milk. */
export function stashWithWaiting(bags: MilkBag[], items: OutboxItem[], child: Id, windows: MilkWindows): MilkBag[] {
  const mine = items.filter((i) => i.child === child && shown(i))
  const pumped = mine.filter((i) => i.kind === 'pumping' && i.bag && !i.bag.id && !bags.some((b) => (i.saved ? b.pumping_id === i.saved.id : i.tried && b.volume_ml === i.bag!.volume_ml && Date.parse(b.pumped_at) === Date.parse(i.bag!.pumped_at))))
  const feeds = mine.filter((i) => i.kind === 'feedings' && i.takes?.length)
  if (!pumped.length && !feeds.length) return bags
  const all = [...bags, ...pumped.map((i) => waitingBag(i, windows))]
  return all.map((bag) => {
    let left = bag
    for (const f of feeds) {
      const take = f.takes!.find((t) => t.bag === bag.id)
      if (!take) continue
      // Sent once and changed since: what the server took for it is replaced by what it takes now.
      // Sent with no answer heard: a take of that size recorded since it was queued is this one.
      const heard = f.tried && !f.saved ? left.uses.find((u) => u.feeding_id !== null && u.feeding_id > 0 && Math.abs(u.amount_ml - take.amount_ml) < 0.05 && Date.parse(u.at) >= Date.parse(f.queued) - 120_000) : undefined
      const mine = (u: MilkUse) => (f.saved ? u.feeding_id === f.saved.id : u === heard)
      const before = left.uses.filter(mine).reduce((s, u) => s + u.amount_ml, 0)
      const remaining = Math.max(0, Math.round((left.remaining_ml + before - take.amount_ml) * 100) / 100)
      const at = String(f.body.start)
      left = {
        ...left,
        remaining_ml: remaining,
        status: remaining < 1 ? 'used' : 'stored',
        used_at: remaining < 1 ? at : null,
        feeding_id: f.localId,
        uses: [...left.uses.filter((u) => !mine(u)), { id: f.localId, bag: bag.id, feeding_id: f.localId, amount_ml: take.amount_ml, kind: 'bottle', at, by_user: null }],
      }
    }
    return left
  })
}

/** What a waiting bottle takes from the stash, as `companion.milk.forFeeding` says it for a saved one. */
export function takesOfWaiting(item: OutboxItem | undefined, bags: MilkBag[]) {
  const takes = (item?.takes ?? []).flatMap((t) => {
    const bag = bags.find((b) => b.id === t.bag)
    const use = bag?.uses.find((u) => u.feeding_id === item!.localId)
    return bag && use ? [{ bag, use }] : []
  })
  const last = takes[takes.length - 1]
  return { takes, total_ml: takes.reduce((s, t) => s + t.use.amount_ml, 0), bag: last?.bag ?? null, use: last?.use ?? null }
}

/** The line under the page's name: null when what is on screen is live and nothing waits. */
export function waitingWords({ link, items, readAt, now }: { link: Link; items: OutboxItem[]; readAt: Date | null; now: Date }): { text: string; tone: 'attention' | 'quiet' } | null {
  const asking = items.filter((i) => i.problem).length
  if (asking) return { text: asking === 1 ? '1 entry needs you' : `${asking} entries need you`, tone: 'attention' }
  const n = items.length
  if (link === 'up') return n ? { text: `${n} waiting to send`, tone: 'quiet' } : null
  const as = readAt ? `as of ${format(readAt, isSameDay(readAt, now) ? 'h:mm a' : 'EEE h:mm a')}` : null
  return { text: [link === 'down' ? 'Offline' : 'Connecting', as, n ? `${n} waiting` : null].filter(Boolean).join(' · '), tone: 'quiet' }
}
