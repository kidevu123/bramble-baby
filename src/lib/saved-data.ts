/**
 * What this phone last read from the server, kept across launches (IndexedDB), so Bramble opened without a connection
 * shows the family's day as of then instead of an error. Belongs to one sign-in: signing out deletes it, and a copy
 * written under another token is never read.
 */
import { dehydrate, hydrate, type DehydratedState, type Query, type QueryClient } from '@tanstack/react-query'
import { tokenStore } from './api/client'

const DB = 'bramble'
const STORE = 'saved'
const KEY = 'queries'
const FORMAT = 1
const WRITE_EVERY_MS = 3_000
/** The app opens without the copy rather than waiting for a phone whose storage does not answer. */
const READ_WITHIN_MS = 1_000
/** A year of entries for an export is read again when it is wanted; Home's and History's ranges are kept. */
const LONGEST_RANGE_DAYS = 32

interface Saved {
  format: number
  owner: string
  at: number
  state: DehydratedState
}

/** Which sign-in a copy belongs to, without writing the token a second time. */
function owner(token: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < token.length; i++) h = Math.imul(h ^ token.charCodeAt(i), 0x01000193) >>> 0
  return `${token.length}-${h.toString(36)}`
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no storage'))
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function withStore<T>(mode: IDBTransactionMode, go: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = go(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

const KEPT = new Set(['profile', 'children', 'people', 'child-settings', 'timers', 'events', 'growth', 'milk', 'companion', 'calendar'])

/** The days a range key ("from|to", or a bare "since") spans; 0 for a key with none. */
export function rangeSpan(key: string): { from: number; to: number; days: number } | null {
  const [a, b] = key.split('|')
  const from = Date.parse(a)
  const to = b ? Date.parse(b) : NaN
  if (Number.isNaN(from) || Number.isNaN(to)) return null
  return { from, to, days: Math.round((to - from) / 86_400_000) }
}

/** The queries worth keeping: of each list only its newest read (yesterday's "last 14 days" is replaced by today's). */
export function worthKeeping(queries: Query[]): Set<string> {
  const newest = new Map<string, Query>()
  for (const q of queries) {
    const [root, child, kind, range] = q.queryKey as [string, unknown, string, string]
    if (!KEPT.has(root) || q.state.data === undefined) continue
    let slot = q.queryHash
    if (root === 'events') {
      const span = rangeSpan(range)
      if (!span || span.days > LONGEST_RANGE_DAYS) continue
      slot = `events|${String(child)}|${kind}|${span.days}`
    } else if (root === 'companion' && typeof range === 'string') {
      if (Date.now() - Date.parse(range) > (LONGEST_RANGE_DAYS + 1) * 86_400_000) continue
      slot = `companion|${String(child)}|${kind}|${Math.round((q.state.dataUpdatedAt - Date.parse(range)) / 86_400_000)}`
    }
    const have = newest.get(slot)
    if (!have || have.state.dataUpdatedAt < q.state.dataUpdatedAt) newest.set(slot, q)
  }
  return new Set([...newest.values()].map((q) => q.queryHash))
}

async function write(qc: QueryClient): Promise<void> {
  const token = tokenStore.get()
  if (!token) return
  const keep = worthKeeping(qc.getQueryCache().getAll())
  // A read that has just failed still has the last good answer: that is what is kept.
  const state = dehydrate(qc, { shouldDehydrateQuery: (q) => keep.has(q.queryHash), shouldDehydrateMutation: () => false })
  const saved: Saved = { format: FORMAT, owner: owner(token), at: Date.now(), state: JSON.parse(JSON.stringify(state)) as DehydratedState }
  if (tokenStore.get() !== token) return
  await withStore('readwrite', (s) => s.put(saved, KEY))
}

/** Signed out: nothing of the family's stays on the phone (entries not yet sent do, in the outbox). */
export async function forgetSavedData(): Promise<void> {
  await withStore('readwrite', (s) => s.delete(KEY)).catch(() => undefined)
}

/** Before the first screen: what was kept goes into the cache as old data, so everything is read again when it can be. */
export async function restoreSavedData(qc: QueryClient): Promise<void> {
  const token = tokenStore.get()
  if (!token) return
  const read = withStore<Saved | undefined>('readonly', (s) => s.get(KEY)).catch(() => undefined)
  const saved = await Promise.race([read, new Promise<undefined>((r) => setTimeout(r, READ_WITHIN_MS))])
  if (!saved || saved.format !== FORMAT || saved.owner !== owner(token)) return
  try {
    for (const q of saved.state.queries) {
      // Invalidated whatever its age: opening the app always asks again, also a minute after it was closed.
      q.state = { ...q.state, status: 'success', fetchStatus: 'idle', error: null, fetchFailureCount: 0, fetchFailureReason: null, isInvalidated: true }
    }
    hydrate(qc, saved.state)
  } catch {
    qc.clear() // a copy this build cannot read
  }
}

/** Keep the copy in step with what is read, at most every few seconds and when the app goes to the back. */
export function keepSavedData(qc: QueryClient): void {
  let due: ReturnType<typeof setTimeout> | null = null
  const now = () => {
    if (due) clearTimeout(due)
    due = null
    void write(qc).catch(() => undefined)
  }
  qc.getQueryCache().subscribe((e) => {
    if (e.type !== 'updated' || e.action.type !== 'success' || !KEPT.has(String(e.query.queryKey[0]))) return
    due ??= setTimeout(now, WRITE_EVERY_MS)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && due) now()
  })
}
