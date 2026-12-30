/**
 * Every new entry is written on this phone first and sent to the server second, so a dropped connection never loses
 * one. The companion saves it once, together with the milk it came from, the bag it filled and the timer it ended
 * (`PUT /entries/<key>`, server/entries.py): sent again after a lost reply, the same key is the same entry.
 *
 * With a connection nothing is different from before: the entry is sent while the sheet is open and a refusal is
 * said there. Without one it waits here, shows on every screen like the others (src/lib/waiting.ts), can be corrected
 * or deleted like the others, and goes out by itself when the server is there again.
 *
 * A waiting entry has a negative id. Each entry is one localStorage key, so two open tabs never overwrite each other.
 */
import { api, ApiError } from './api/client'
import type { MilkBag, MilkLocation, MilkWindows } from './api/companion'
import type { Id } from './api/types'
import { currentLink, ping, whenUp } from './connection'

export type EntryKind = 'sleep' | 'feedings' | 'changes' | 'pumping' | 'tummy-times' | 'temperature' | 'medication' | 'notes' | 'weight' | 'height' | 'head-circumference' | 'activities' | 'milestones' | 'contractions'

export interface Take {
  bag: Id
  amount_ml: number
}

/** The bag a pumping session fills (what `companion.milk.create` takes, without the session's id). */
export interface BagDraft {
  /** The bag its label sheet had already made before the session was saved: this session's from now on. */
  id?: Id
  pumped_at: string
  volume_ml: number
  location: MilkLocation
  notes?: string
  windows?: MilkWindows
  travel_code?: string
  /** Shared by the pumping sheet and its label sheet, so one session's milk is one bag whichever is heard first. */
  client_key?: string
}

export interface EntryExtra {
  /** The milk a bottle came from, and when the feed happened (milk is judged at that moment). */
  takes?: Take[]
  at?: string
  bag?: BagDraft
  /** The running timer this entry ends. */
  timer?: Id
}

/** Why an entry needs a person. */
export interface OutboxProblem {
  /** 'refused': the server will not take it as it is; 'twin': somebody else logged one close by; 'milk': it is saved, but the stash could not follow. */
  kind: 'refused' | 'twin' | 'milk'
  text: string
  twin?: Record<string, unknown>
}

export interface OutboxItem extends EntryExtra {
  v: 1
  key: string
  /** Negative: this entry's id on this phone until the server gives it one. */
  localId: number
  /** Whose entry it is: only sent while this person is signed in. */
  user: string
  kind: EntryKind
  child: Id
  body: Record<string, unknown>
  queued: string
  /** Counts the changes made here, so one made while the entry was being sent is not taken for sent. */
  rev: number
  /** It may have reached the server (a reply was lost): it is not simply dropped, the server is told. */
  tried?: boolean
  /** Taken back here after it may have reached the server. */
  gone?: boolean
  /** A person said it is not the same feed as somebody else's. */
  force?: boolean
  problem?: OutboxProblem
  /** The entry as the server saved it, while something about it still waits (a change, or a problem with its milk). */
  saved?: { id: Id } & Record<string, unknown>
}

interface Answer {
  entry: ({ id: Id } & Record<string, unknown>) | null
  bag: MilkBag | null
  note: string | null
}

const PREFIX = 'bramble.outbox.'
/** While the sheet waits; after that the entry stays on the phone and goes out behind the scenes. */
const FIRST_TRY_MS = 8_000
const LATER_TRY_MS = 20_000
const RETRY_MS = 20_000

let user = ''
let items: OutboxItem[] = []
const listeners = new Set<() => void>()
const sentListeners = new Set<(item: OutboxItem, answer: Answer, late: boolean) => void>()
/** What became of entries sent since the app opened: a sheet opened on a waiting entry still finds it. */
const sentAs = new Map<number, Id | null>()
const inFlight = new Set<string>()
/** Being sent for the first time while their sheet is still open: not on the screens yet, as before. */
const firstTry = new Set<string>()

function load() {
  const found: OutboxItem[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k?.startsWith(PREFIX)) continue
      try {
        const it = JSON.parse(localStorage.getItem(k) ?? '') as OutboxItem
        if (it?.v === 1 && it.key && it.localId < 0) found.push(it)
      } catch {
        /* not ours to read */
      }
    }
  } catch {
    return // no storage: what this visit knows is in memory
  }
  items = found.sort((a, b) => b.localId - a.localId) // the oldest first: ids count down
}

function emit() {
  for (const l of listeners) l()
}

function put(item: OutboxItem): boolean {
  items = [...items.filter((i) => i.key !== item.key), item].sort((a, b) => b.localId - a.localId)
  let kept = true
  try {
    localStorage.setItem(PREFIX + item.key, JSON.stringify(item))
  } catch {
    kept = false
  }
  emit()
  return kept
}

function drop(key: string) {
  items = items.filter((i) => i.key !== key)
  try {
    localStorage.removeItem(PREFIX + key)
  } catch {
    /* ignore */
  }
  emit()
}

const find = (key: string) => items.find((i) => i.key === key)
const byLocal = (id: number) => items.find((i) => i.localId === id && !i.gone)

/** Everything waiting on this phone for the signed-in person, oldest first. A stable list between changes. */
let view: { from: OutboxItem[]; user: string; list: OutboxItem[] } = { from: items, user, list: [] }
export function outbox(): OutboxItem[] {
  if (view.from !== items || view.user !== user) view = { from: items, user, list: items.filter((i) => i.user === user && !firstTry.has(i.key)) }
  return view.list
}

function hide(key: string, hidden: boolean) {
  if (hidden) firstTry.add(key)
  else firstTry.delete(key)
  items = [...items]
  emit()
}

export function subscribeOutbox(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Told after an entry reached the server, with what the server made of it; `late` when no sheet was waiting for it. */
export function onSent(fn: (item: OutboxItem, answer: Answer, late: boolean) => void): () => void {
  sentListeners.add(fn)
  return () => sentListeners.delete(fn)
}

/** The profile is known: entries are this person's from here on, and theirs that waited may go. */
export function setOutboxUser(username: string) {
  const next = username.trim().toLowerCase()
  if (next === user) return
  user = next
  emit()
  void flush()
}

let lastId = 0
function newLocalId(): number {
  lastId = Math.max(lastId + 1, Date.now())
  return -lastId
}

function newKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
}

type Outcome = 'waiting' | 'signin' | 'twin' | 'gone' | 'refused'

/** What a failed send means for the entry. Anything that is not a clear answer keeps it waiting. */
function outcomeOf(err: unknown): Outcome {
  // Only the companion's own words (an object) are an answer: a hotel's sign-in page or a proxy's error page is not.
  if (!(err instanceof ApiError) || !err.body || typeof err.body !== 'object') return 'waiting'
  if (err.status === 409) return 'twin'
  if (err.status === 410) return 'gone'
  if (err.status === 401) return 'signin'
  // 404/405: a companion older than this app (a deploy half way). 408/429/5xx: nobody answered properly.
  if (err.status === 404 || err.status === 405 || err.status === 408 || err.status === 429 || err.status >= 500) return 'waiting'
  return 'refused'
}

async function send(item: OutboxItem, late: boolean): Promise<Answer> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), late ? LATER_TRY_MS : FIRST_TRY_MS)
  inFlight.add(item.key)
  try {
    const { kind, body, takes, at, bag, timer, force } = item
    return await api<Answer>(`/bramble/entries/${item.key}`, { method: 'PUT', signal: ctl.signal, body: JSON.stringify({ kind, body, takes, at, bag, timer, windows: bag?.windows, late: late || undefined, force }) })
  } finally {
    clearTimeout(t)
    inFlight.delete(item.key)
  }
}

/** Entries that take milk from a bag which only now has an id: they name the real bag from here on. */
function rename(localBag: number, real: Id | null) {
  for (const it of items) {
    if (!it.takes?.some((t) => t.bag === localBag)) continue
    put({ ...it, takes: real === null ? it.takes.filter((t) => t.bag !== localBag) : it.takes.map((t) => (t.bag === localBag ? { ...t, bag: real } : t)) })
  }
}

function settle(sent: OutboxItem, answer: Answer, late: boolean) {
  sentAs.set(sent.localId, answer.entry?.id ?? null)
  if (sent.kind === 'pumping') rename(sent.localId, answer.bag?.id ?? null)
  const now = find(sent.key)
  if (now && now.rev !== sent.rev) {
    // Changed here while it was on its way: it stays, and the change goes out under the same key.
    put({ ...now, tried: true, saved: answer.entry ?? undefined })
    return
  }
  for (const l of sentListeners) l(sent, answer, late)
  if (answer.note && answer.entry) put({ ...sent, saved: answer.entry, problem: { kind: 'milk', text: answer.note } })
  else drop(sent.key)
}

/**
 * Save a new entry: on this phone, then at once on the server when it is there. `waiting` says it is only on this
 * phone so far. Throws only what the server refused, or when it could be kept nowhere.
 */
export async function submitEntry<T>(kind: EntryKind, body: Record<string, unknown>, extra: EntryExtra = {}): Promise<{ entry: T; bag: MilkBag | null; waiting: boolean }> {
  const item: OutboxItem = { v: 1, key: newKey(), localId: newLocalId(), user, kind, child: Number(body.child), body, queued: new Date().toISOString(), rev: 1, ...extra }
  // Milk pumped a moment ago that is itself still waiting: the two go in order.
  const now = currentLink() !== 'down' && !item.takes?.some((t) => t.bag < 0)
  if (now) firstTry.add(item.key)
  const kept = put(item)
  if (!now && !kept) {
    drop(item.key)
    throw new Error(NO_ROOM)
  }
  if (now) {
    try {
      const answer = await send(item, false)
      settle(item, answer, false)
      return { entry: (answer.entry ?? localRow(item)) as T, bag: answer.bag, waiting: false }
    } catch (err) {
      const what = outcomeOf(err)
      if (!kept || (what !== 'waiting' && what !== 'signin')) {
        drop(item.key)
        throw err
      }
      put({ ...item, tried: true })
      void ping()
      retryLater()
    } finally {
      hide(item.key, false)
    }
  } else void flush()
  return { entry: localRow(item) as T, bag: null, waiting: true }
}

/** The entry as every screen reads one. */
export function localRow(item: OutboxItem): Record<string, unknown> & { id: number } {
  const { body } = item
  const row: Record<string, unknown> & { id: number } = { notes: '', tags: [], ...body, id: item.localId }
  if (typeof body.start === 'string' && typeof body.end === 'string') {
    const s = Math.max(0, Math.round((Date.parse(body.end) - Date.parse(body.start)) / 1000))
    const two = (n: number) => String(n).padStart(2, '0')
    row.duration = `${two(Math.floor(s / 3600))}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`
  }
  return row
}

const NO_ROOM = 'This phone has no room left to keep this until there is a connection.'
const LOST = 'This entry has just been sent. Close this and open it again.'

/** The server's id of an entry that waited here, for a sheet that was opened before it was sent. */
function sentId(localId: number): Id {
  const id = sentAs.get(localId)
  if (id === undefined || id === null) throw new Error(LOST)
  return id
}

function amend(localId: number, change: (item: OutboxItem) => Partial<OutboxItem>): OutboxItem | null {
  const item = byLocal(localId)
  if (!item || item.problem?.kind === 'milk') return null
  const next = { ...item, ...change(item), rev: item.rev + 1, problem: undefined }
  if (!put(next)) throw new Error(NO_ROOM)
  void flush()
  return next
}

/** Correct an entry by its id on this phone. Returns the row when it is still waiting, else the id it has now. */
export function amendEntry(localId: number, patch: Record<string, unknown>): { row: Record<string, unknown> } | { id: Id } {
  const item = amend(localId, (it) => ({ body: { ...it.body, ...patch }, at: it.at && typeof patch.start === 'string' ? patch.start : it.at }))
  return item ? { row: localRow(item) } : { id: sentId(localId) }
}

/** The milk a waiting bottle came from ([]: none of it from the stash). Null when that is kept here, else the id it has now. */
export function amendTakes(localId: number, takes: Take[], at?: string): Id | null {
  if (!byLocal(localId) && !sentAs.has(localId)) return null // deleted a moment ago, its milk with it
  return amend(localId, (it) => ({ takes, at: at ?? it.at })) ? null : sentId(localId)
}

/** The bag a waiting pumping session fills: what is written on it, or null for no bag. Null when kept here, else the id it has now. */
export function amendBag(localId: number, change: Partial<BagDraft> | null): Id | null {
  const item = amend(localId, (it) => ({ bag: change === null || !it.bag ? undefined : { ...it.bag, ...change } }))
  if (item && !item.bag) rename(localId, null)
  return item ? null : sentId(localId)
}

/** Delete an entry by its id on this phone. Null when that is done (or will be), else the id it has on the server. */
export function withdrawEntry(localId: number): Id | null {
  const item = byLocal(localId)
  if (!item || item.problem?.kind === 'milk') return sentId(localId)
  rename(localId, null)
  if (!item.tried && !inFlight.has(item.key)) drop(item.key)
  else {
    put({ ...item, gone: true, rev: item.rev + 1, problem: undefined })
    void flush()
  }
  return null
}

/** "Both happened": the entry goes out although somebody else logged one close by. */
export function sendAnyway(key: string) {
  const item = find(key)
  if (item) put({ ...item, force: true, problem: undefined, rev: item.rev + 1 })
  void flush()
}

/** A note about milk that was read and settled by hand. */
export const dismissProblem = (key: string) => drop(key)

let retry: ReturnType<typeof setTimeout> | null = null
function retryLater() {
  retry ??= setTimeout(() => {
    retry = null
    void flush()
  }, RETRY_MS)
}

let flushing: Promise<void> | null = null
/** Send what waits, the oldest first. One round at a time, also across tabs. */
export function flush(): Promise<void> {
  if (flushing) return flushing
  if (!outbox().some(sendable) || currentLink() === 'down') return Promise.resolve()
  const round = async () => {
    load()
    emit()
    const done = new Map<string, number>()
    let left = false
    for (;;) {
      const item = outbox().find((i) => sendable(i) && done.get(i.key) !== i.rev)
      if (!item) return left ? retryLater() : undefined
      done.set(item.key, item.rev)
      const went = await sendOne(item)
      if (went === 'stop') return retryLater()
      if (went === 'later') left = true
    }
  }
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  flushing = (locks ? locks.request('bramble-outbox', round).then(() => undefined) : round()).finally(() => {
    flushing = null
  })
  return flushing
}

const sendable = (i: OutboxItem) => !i.problem && !inFlight.has(i.key) && !i.takes?.some((t) => t.bag < 0)

/**
 * 'stop' when there is no point in going on (nobody there, or signed out); 'later' when the companion itself answered that
 * this one could not be saved just now: the entries behind it still go out (one bad entry used to hold up every later feed).
 */
async function sendOne(item: OutboxItem): Promise<'done' | 'later' | 'stop'> {
  try {
    if (item.gone) {
      await api<void>(`/bramble/entries/${item.key}`, { method: 'DELETE' })
      drop(item.key)
      for (const l of sentListeners) l(item, { entry: null, bag: null, note: null }, true)
      return 'done'
    }
    settle(item, await send(item, true), true)
    return 'done'
  } catch (err) {
    const what = outcomeOf(err)
    const now = find(item.key)
    if (what === 'waiting' || what === 'signin') {
      if (now && !now.tried) put({ ...now, tried: true })
      if (!(err instanceof ApiError)) void ping()
      return what === 'waiting' && err instanceof ApiError && err.body && typeof err.body === 'object' ? 'later' : 'stop'
    }
    if (what === 'gone' || !now) drop(item.key)
    else if (now.rev === item.rev) {
      const { describe, twin } = problemOf(err as ApiError)
      put({ ...now, gone: undefined, problem: { kind: what === 'twin' ? 'twin' : 'refused', text: describe, twin } })
    }
    return 'done'
  }
}

function problemOf(err: ApiError): { describe: string; twin?: Record<string, unknown> } {
  const twin = err.status === 409 && err.body && typeof err.body === 'object' ? (err.body as { twin?: Record<string, unknown> }).twin : undefined
  return { describe: describeRefusal(err), twin }
}

let describeRefusal: (err: unknown) => string = (err) => (err instanceof Error ? err.message : String(err))

/** Started once by main.tsx: what waited from last time, other tabs, and the moments to send. */
export function startOutbox(describe: (err: unknown) => string): void {
  describeRefusal = describe
  load()
  window.addEventListener('storage', (e) => {
    if (e.key !== null && !e.key.startsWith(PREFIX)) return
    load()
    emit()
  })
  whenUp(() => void flush())
}

/** Test support: a fresh phone (`keep` leaves what is stored, as when the app is opened again). */
export function resetOutbox(opts: { keep?: boolean; user?: string } = {}) {
  if (!opts.keep) for (const i of items) drop(i.key)
  items = []
  sentAs.clear()
  inFlight.clear()
  firstTry.clear()
  if (retry) clearTimeout(retry)
  retry = null
  flushing = null
  user = opts.user ?? ''
  if (opts.keep) load()
}
