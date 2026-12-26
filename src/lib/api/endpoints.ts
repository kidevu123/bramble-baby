import { withCaregiverTag } from '../caregiver'
import { amendEntry, submitEntry, withdrawEntry, type EntryExtra, type EntryKind } from '../outbox'
import { api } from './client'
import type {
  Child,
  DiaperChange,
  Feeding,
  HeadCircumference,
  Height,
  Id,
  Medication,
  Note,
  Page,
  Pumping,
  Sleep,
  Temperature,
  Timer,
  TummyTime,
  Weight,
} from './types'

const PAGE_LIMIT = 500

async function listAll<T>(path: string, query: Record<string, string | number | undefined>): Promise<T[]> {
  const first = await api<Page<T>>(path, { query: { ...query, limit: PAGE_LIMIT } })
  const results = [...first.results]
  let next = first.next
  let guard = 0
  // 40 pages × 500 = 20k rows per type: a year of a heavy logger fits with room to spare.
  while (next && guard < 40) {
    const page = await api<Page<T>>(new URL(next, location.origin).pathname + new URL(next, location.origin).search)
    results.push(...page.results)
    next = page.next
    guard++
  }
  return results
}

export interface Range {
  from: Date
  to: Date
}

const startEndQuery = (child: Id, range?: Range) => ({
  child,
  start_min: range?.from.toISOString(),
  start_max: range?.to.toISOString(),
})
const timeQuery = (child: Id, range?: Range) => ({
  child,
  date_min: range?.from.toISOString(),
  date_max: range?.to.toISOString(),
})

export const children = {
  list: () => listAll<Child>('/api/children/', {}),
  create: (body: Partial<Child>) => api<Child>('/api/children/', { method: 'POST', body: JSON.stringify(body) }),
  update: (slug: string, body: Partial<Child>) =>
    api<Child>(`/api/children/${slug}/`, { method: 'PATCH', body: JSON.stringify(body) }),
  remove: (slug: string) => api<void>(`/api/children/${slug}/`, { method: 'DELETE' }),
}

/**
 * One kind of entry. New ones go through the outbox (src/lib/outbox.ts), which is the only way an entry is made: with
 * a connection it is saved at once, without one it waits on this phone under an id below zero. Correcting or deleting
 * by such an id changes what waits here; by a real id it goes to the server as always.
 */
export function entryApi<T extends { id: Id }>(kind: EntryKind, path: (id: Id) => string, tagged = (body: Record<string, unknown>) => body) {
  return {
    /** Save a new entry with what belongs to it (its milk, its bag, the timer it ends) as one step. */
    save: (body: Record<string, unknown>, extra?: EntryExtra) => submitEntry<T>(kind, tagged(body), extra),
    create: async (body: Record<string, unknown>) => (await submitEntry<T>(kind, tagged(body))).entry,
    update: async (id: Id, body: Record<string, unknown>): Promise<T> => {
      if (id < 0) {
        const kept = amendEntry(id, body)
        if ('row' in kept) return kept.row as unknown as T
        id = kept.id
      }
      return api<T>(path(id), { method: 'PATCH', body: JSON.stringify(body) })
    },
    remove: async (id: Id): Promise<void> => {
      const real = id < 0 ? withdrawEntry(id) : id
      if (real !== null) await api<void>(path(real), { method: 'DELETE' })
    },
  }
}

const crud = <T extends { id: Id }>(kind: EntryKind) => entryApi<T>(kind, (id) => `/api/${kind}/${id}/`, withCaregiverTag)

export const sleep = {
  list: (child: Id, range?: Range) => listAll<Sleep>('/api/sleep/', startEndQuery(child, range)),
  ...crud<Sleep>('sleep'),
}
export const feedings = {
  list: (child: Id, range?: Range) => listAll<Feeding>('/api/feedings/', startEndQuery(child, range)),
  ...crud<Feeding>('feedings'),
}
export const changes = {
  list: (child: Id, range?: Range) => listAll<DiaperChange>('/api/changes/', timeQuery(child, range)),
  ...crud<DiaperChange>('changes'),
}
export const pumping = {
  list: (child: Id, range?: Range) => listAll<Pumping>('/api/pumping/', startEndQuery(child, range)),
  ...crud<Pumping>('pumping'),
}
export const tummyTimes = {
  list: (child: Id, range?: Range) => listAll<TummyTime>('/api/tummy-times/', startEndQuery(child, range)),
  ...crud<TummyTime>('tummy-times'),
}
export const temperature = {
  list: (child: Id, range?: Range) => listAll<Temperature>('/api/temperature/', timeQuery(child, range)),
  ...crud<Temperature>('temperature'),
}
export const medication = {
  list: (child: Id, range?: Range) => listAll<Medication>('/api/medication/', timeQuery(child, range)),
  ...crud<Medication>('medication'),
}
export const notes = {
  list: (child: Id, range?: Range) => listAll<Note>('/api/notes/', timeQuery(child, range)),
  ...crud<Note>('notes'),
}
export const weight = { list: (child: Id) => listAll<Weight>('/api/weight/', { child }), ...crud<Weight>('weight') }
export const height = { list: (child: Id) => listAll<Height>('/api/height/', { child }), ...crud<Height>('height') }
export const headCircumference = {
  list: (child: Id) => listAll<HeadCircumference>('/api/head-circumference/', { child }),
  ...crud<HeadCircumference>('head-circumference'),
}

export const timers = {
  list: () => listAll<Timer>('/api/timers/', {}),
  create: (body: { child: Id; name: string; start?: string }) =>
    api<Timer>('/api/timers/', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: Id, body: Partial<Pick<Timer, 'name' | 'start'>>) =>
    api<Timer>(`/api/timers/${id}/`, { method: 'PATCH', body: JSON.stringify(body) }),
  remove: (id: Id) => api<void>(`/api/timers/${id}/`, { method: 'DELETE' }),
}
