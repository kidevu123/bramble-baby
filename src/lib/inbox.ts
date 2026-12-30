import { addDays, format, isSameDay } from 'date-fns'
import type { Reminder } from './api/companion'
import { formatTime, formatWhen } from './time'

/** Milk reminders of one kind within this of each other are one row (the companion sends them as one push: MILK_TOGETHER). */
const TOGETHER_MS = 10 * 60_000
/** "<heading> · <volume> (<name>)", as server/milk.py writes a bag's or a premade bottle's reminder. */
const MILK_TITLE = /^(.+?) · (.+) \(([^()]+)\)$/

export interface InboxRow {
  /** The first reminder of the row: its id keys the row, its tag names the kind, its time is when the row is due. */
  first: Reminder
  /** Every reminder the row stands for (one, or a merged row's batch): what removing the row removes. */
  all: Reminder[]
  title: string
  /** Which containers a merged row stands for; null on a row that is one reminder. */
  detail: string | null
  /** How many containers the row stands for (1 for anything but milk). */
  count: number
  /** A container of milk: when its reminders go out (the row's title is the deadline, not a reminder's own words). */
  when?: string
}

/** "2, 3, 4 and 5" */
const listed = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`)

/**
 * The rows of what was sent, in the order given, in the words the phone got: a batch of premade bottles made together has a reminder
 * each at the same minute, twice over (expiring soon, expired), and eight near-identical rows bury everything else.
 * Milk reminders of one kind that fall together become one row, "Milk expiring soon · 4 premade bottles", with the
 * bottles named under it. Everything else is a row of its own.
 */
export function groupReminders(reminders: Reminder[]): InboxRow[] {
  const rows: (InboxRow & { head: string | null; names: string[]; volumes: string[]; at0: number })[] = []
  for (const r of reminders) {
    const m = r.tag.startsWith('milk:') ? MILK_TITLE.exec(r.title) : null
    const at = new Date(r.at).getTime()
    const open = m ? rows.find((g) => g.head === m[1] && g.first.child === r.child && g.first.sent === r.sent && Math.abs(at - g.at0) <= TOGETHER_MS) : undefined
    if (open && m) {
      open.all.push(r)
      open.count += 1
      open.volumes.push(m[2])
      open.names.push(m[3])
      continue
    }
    rows.push({ first: r, all: [r], title: r.title, detail: null, count: 1, head: m ? m[1] : null, volumes: m ? [m[2]] : [], names: m ? [m[3]] : [], at0: at })
  }
  return rows.map(({ head, names, volumes, at0: _at0, ...row }) => {
    if (row.count < 2 || !head) return row
    const spots = names.map((n) => /^premade bottle (\d+)$/.exec(n)?.[1])
    const allBottles = spots.every(Boolean)
    const things = allBottles ? 'premade bottles' : spots.some(Boolean) ? 'containers' : 'bags'
    const which = allBottles ? `Bottles ${listed(spots as string[])}` : listed(names.map((n) => (n.startsWith('premade bottle ') ? n.replace('premade bottle', 'bottle') : n)))
    const same = volumes.every((v) => v === volumes[0])
    return { ...row, title: `${head} · ${row.count} ${things}`, detail: same ? `${which} · ${volumes[0]} each` : which }
  })
}

/** The heads of a container's last reminder: the moment it runs out ("Milk expired", "Formula expired", or fresh milk left on the counter). */
const RUNS_OUT = /^(?:Milk|Formula) (expired|out too long)$/

/** "today", "tomorrow", "on Apr 1, 2027": the day in the middle of a sentence. */
function dayWords(at: number, now: Date): string {
  const d = new Date(at)
  if (isSameDay(d, now)) return 'today'
  if (isSameDay(d, addDays(now, 1))) return 'tomorrow'
  return `on ${format(d, d.getFullYear() === now.getFullYear() ? 'EEE, MMM d' : 'MMM d, yyyy')}`
}

/** "Reminders 7:45 PM today and 7:45 AM tomorrow", a day said once: "Reminders 12:10 PM and 1:10 PM today". */
function reminderWords(moments: number[], now: Date): string {
  const said = moments.map((m, i) => `${formatTime(new Date(m))}${i + 1 < moments.length && dayWords(moments[i + 1], now) === dayWords(m, now) ? '' : ` ${dayWords(m, now)}`}`)
  return `Reminder${moments.length === 1 ? '' : 's'} ${listed(said)}`
}

/** "Premade bottles 3, 4 and 5" · "Batch 7ENFFH and premade bottles 1 and 2" · "Bags QQ7L8U and WXMBJM" */
function potWords(names: string[]): string {
  const pick = (re: RegExp) => names.flatMap((n) => re.exec(n)?.[1] ?? [])
  const kind = (one: string, many: string, items: string[]) => (items.length ? `${items.length === 1 ? one : many} ${listed(items)}` : '')
  const words = listed(
    [kind('batch', 'batches', pick(/^batch (.+)$/)), kind('premade bottle', 'premade bottles', pick(/^premade bottle (\d+)$/)), kind('bag', 'bags', names.filter((n) => !/^(batch|premade bottle) /.test(n)))].filter(Boolean),
  )
  return words[0].toUpperCase() + words.slice(1)
}

/** "1:30 PM today", "1:30 PM tomorrow". */
const reminderWhen = (at: Date, now: Date) => `${formatTime(at)} ${dayWords(at.getTime(), now)}`

/** Notes worded for the moment they arrive ("No wet diaper in 6 h"), said as what is planned while they wait. */
function plannedWords(r: Reminder): { title: string; detail: string | null } | null {
  if (r.tag === 'nudge:diaper') return { title: 'Wet diaper check', detail: 'Only sent if none is logged by then' }
  if (r.tag === 'nudge:feed') return { title: 'Next feed due', detail: null }
  if (r.tag === 'nudge:pump') return { title: 'Next pump due', detail: null }
  if (r.tag === 'nap:near') return { title: r.title.replace(/^Nap window soon/, 'Before the nap window'), detail: null }
  if (r.tag === 'nap:now') return { title: r.title.replace(/^Nap window now/, 'Nap window'), detail: null }
  return null
}

/**
 * The rows of what has not been sent yet. A container of milk has two reminders, one ahead of its deadline and one at
 * it, and their titles are written for the moment they arrive: listed as they are, a bag good until April reads
 * "Milk expired" in December. So a container is one row that says what is true now, "Use milk by 7:45 AM tomorrow",
 * with the reminders it will get under it; containers that share both moments share the row. The rest are as planned.
 */
export function plannedRows(reminders: Reminder[], now: Date): InboxRow[] {
  interface Pot { all: Reminder[]; name: string; volume: string; head: string; from: number; out: number | null }
  const pots = new Map<string, Pot>()
  const rows: InboxRow[] = []
  const sorted = [...reminders].sort((a, b) => a.at.localeCompare(b.at))
  for (const r of sorted) {
    const m = r.tag.startsWith('milk:') ? MILK_TITLE.exec(r.title) : null
    if (!m) {
      if (r.tag.startsWith('calendar:')) {
        // The title is the event and its own hour; what is listed is when its reminder goes out.
        rows.push({ first: r, all: [r], title: r.title, detail: null, count: 1, when: `Reminder ${reminderWhen(new Date(r.at), now)}` })
        continue
      }
      const said = plannedWords(r)
      rows.push(said ? { first: r, all: [r], ...said, count: 1, when: formatWhen(new Date(r.at), now) } : { first: r, all: [r], title: r.title, detail: null, count: 1 })
      continue
    }
    const key = `${r.child}/${r.tag}`
    const at = new Date(r.at).getTime()
    const pot = pots.get(key) ?? { all: [], name: m[3], volume: m[2], head: m[1], from: at, out: null }
    pot.all.push(r)
    if (RUNS_OUT.test(m[1])) pot.out = at
    pots.set(key, pot)
  }
  const groups: Pot[][] = []
  const close = (a: number | null, b: number | null) => a === b || (a !== null && b !== null && Math.abs(a - b) <= TOGETHER_MS)
  for (const pot of pots.values()) {
    const kind = (p: Pot) => (p.head.startsWith('Fridge') ? 'fridge' : 'use')
    const g = groups.find(([p]) => p.all[0].child === pot.all[0].child && kind(p) === kind(pot) && close(p.from, pot.from) && close(p.out, pot.out))
    if (g) g.push(pot)
    else groups.push([pot])
  }
  for (const g of groups) {
    const [p] = g
    const title = p.head.startsWith('Fridge') ? p.head : p.out !== null ? `Use milk by ${formatTime(new Date(p.out))} ${dayWords(p.out, now)}` : 'Milk to use soon'
    const same = g.every((x) => x.volume === p.volume)
    const detail = `${potWords(g.map((x) => x.name))}${same ? ` · ${p.volume}${g.length > 1 ? ' each' : ''}` : ''}`
    const all = g.flatMap((x) => x.all)
    const moments = [...new Set(p.all.map((r) => new Date(r.at).getTime()))]
    rows.push({ first: p.all[0], all, title, detail, count: g.length, when: reminderWords(moments, now) })
  }
  return rows.sort((a, b) => a.first.at.localeCompare(b.first.at))
}

/** Planned rows due within this are listed. */
export const SOON_HOURS = 24

/**
 * What is planned, in three parts: the next day, listed; anything else later (a hand-made reminder, next week's
 * What to expect), a tap away; and the milk that keeps longer, which is one line: the Stash tab already shows every
 * container's date, and forty bags of freezer milk listed here bury the three things that matter today.
 */
export function splitUpcoming(rows: InboxRow[], now: Date): { soon: InboxRow[]; later: InboxRow[]; milkNote: string } {
  const edge = now.getTime() + SOON_HOURS * 3_600_000
  const at = (r: InboxRow) => new Date(r.first.at).getTime()
  const isMilk = (r: InboxRow) => r.first.tag.startsWith('milk:')
  const milk = rows.filter((r) => at(r) > edge && isMilk(r))
  const n = milk.reduce((sum, r) => sum + (r.count), 0)
  const day = milk.length ? format(new Date(milk[0].first.at), new Date(milk[0].first.at).getFullYear() === now.getFullYear() ? 'EEE, MMM d' : 'MMM d, yyyy') : ''
  return {
    soon: rows.filter((r) => at(r) <= edge),
    later: rows.filter((r) => at(r) > edge && !isMilk(r)),
    milkNote: n ? `${n === 1 ? 'One bag or bottle keeps' : `${n} bags and bottles keep`} longer; the next milk reminder is on ${day}. Every date is on the Stash tab.` : '',
  }
}

/** What a removal names to the companion: each reminder by id, and by tag and moment in case its id has changed. */
export const skipItems = (rows: InboxRow[]) => rows.flatMap((row) => row.all.map((r) => ({ id: r.id, tag: r.tag, at: r.at })))

/** The question Clear asks before anything is dropped, naming what would not be sent. */
export function clearQuestion(rows: InboxRow[]): string {
  const n = rows.length
  const lead = n === 1 ? 'Take this one off the list? Its notification will not be sent.' : `Take these ${n} off the list? Their notifications will not be sent.`
  const milk = rows.some((r) => r.first.tag.startsWith('milk:')) ? ' The Stash tab still shows when milk runs out.' : ''
  return `${lead}${milk} New ones are planned as usual.`
}
