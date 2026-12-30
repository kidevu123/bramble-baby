import { useQueries, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { subDays, startOfDay, endOfDay } from 'date-fns'
import { useMemo } from 'react'
import * as ep from '../lib/api/endpoints'
import { qk } from '../lib/api/keys'
import type { Feeding, Id, Pumping } from '../lib/api/types'
import { useCompanionEvents } from './useCompanionEvents'
import { usePrefs } from './usePrefs'
import { useStorageUnits } from './useStorageUnits'
import { listToDisplay } from '../lib/storage-units'
import { pumpOf } from '../lib/pumps'
import { parseDate } from '../lib/time'
import { lastSessionSeconds } from '../lib/quick-log'
import { rangeSpan } from '../lib/saved-data'
import type { EntryKind } from '../lib/outbox'
import { withWaiting } from '../lib/waiting'
import { useOutbox } from './useOutbox'

export function rangeDays(days: number, now: Date = new Date()): ep.Range {
  return { from: startOfDay(subDays(now, days - 1)), to: endOfDay(now) }
}

/** The lists, in the order useChildEvents asks for them. */
const KINDS = ['sleep', 'feedings', 'changes', 'pumping', 'tummy', 'temperature', 'medication', 'notes']

const rangeKey = (r: ep.Range) => `${r.from.toISOString()}|${r.to.toISOString()}`

/** A year of entries (an export) does not stay in memory for the day; what the screens show does. */
const keepFor = (r: ep.Range) => (r.to.getTime() - r.from.getTime() > 33 * 86_400_000 ? { gcTime: 5 * 60_000 } : {})
/**
 * What the other phone logs shows on a screen left open (Home, the grandparents' screen, the wall): without this the last
 * feed's "2 h ago" went on counting over a feed given since. Only while it is looked at, and only for the days that move.
 */
const LIVE_MS = 60_000
const liveFor = (r: ep.Range) => (r.to.getTime() > Date.now() && r.to.getTime() - r.from.getTime() < 16 * 86_400_000 ? { refetchInterval: LIVE_MS } : {})

/**
 * The latest read that reaches back as far as `range`, for a range that has not been read itself: the ranges end with
 * "today", so on a new day without a connection yesterday's read is what there is to show.
 */
function readBefore<T extends { start?: string; time?: string }>(qc: QueryClient, child: Id, kind: string, range: ep.Range): T[] | undefined {
  const from = range.from.getTime()
  const covering = qc
    .getQueryCache()
    .findAll({ queryKey: ['events', child, kind] })
    .filter((q) => q.state.data !== undefined && (rangeSpan(String(q.queryKey[3]))?.from ?? Infinity) <= from)
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)[0]
  return (covering?.state.data as T[] | undefined)?.filter((r) => Date.parse(String(r.start ?? r.time)) >= from)
}

/** All day-to-day event types for one child over a range, fetched in parallel, with the entries still on this phone. */
export function useChildEvents(child: Id | null, range: ep.Range) {
  const key = rangeKey(range)
  const enabled = child !== null
  const id = child ?? 0
  const keep = { ...keepFor(range), ...liveFor(range) }
  const qc = useQueryClient()
  const waiting = useOutbox()
  const results = useQueries({
    queries: [
      { queryKey: qk.events(id, 'sleep', key), queryFn: () => ep.sleep.list(id, range), enabled, ...keep },
      { queryKey: qk.events(id, 'feedings', key), queryFn: () => ep.feedings.list(id, range), enabled, ...keep },
      { queryKey: qk.events(id, 'changes', key), queryFn: () => ep.changes.list(id, range), enabled, ...keep },
      { queryKey: qk.events(id, 'pumping', key), queryFn: () => ep.pumping.list(id, range), enabled, ...keep },
      { queryKey: qk.events(id, 'tummy', key), queryFn: () => ep.tummyTimes.list(id, range), enabled, ...keep },
      { queryKey: qk.events(id, 'temperature', key), queryFn: () => ep.temperature.list(id, range), enabled, ...keep },
      { queryKey: qk.events(id, 'medication', key), queryFn: () => ep.medication.list(id, range), enabled, ...keep },
      { queryKey: qk.events(id, 'notes', key), queryFn: () => ep.notes.list(id, range), enabled, ...keep },
    ],
  })
  const [sleep, feedings, changes, pumping, tummy, temperature, medication, notes] = results
  const extra = useCompanionEvents(child, range.from.toISOString())
  // Rows are cached exactly as Baby Buddy stores them and converted to this phone's units here, so a
  // unit change in Settings re-renders everything converted without a refetch or a rewrite.
  const storage = useStorageUnits(child)
  const display = usePrefs().prefs.units
  const unitsReady = storage !== null
  const missing = results.map((r) => r.data === undefined).join()
  const before = useMemo(
    () => (enabled ? KINDS.map((k, i) => (results[i].data === undefined ? readBefore<never>(qc, id, k, range) : undefined)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qc, id, key, missing, enabled],
  )
  const has = (i: number) => results[i].data !== undefined || before[i] !== undefined
  const isLoading = results.some((r, i) => r.isLoading && !has(i)) || (enabled && !unitsReady && !results.some((r) => r.isError))
  // An error only where there is nothing to show: a read that failed over older data is what the connection line says.
  const isError = results.some((r, i) => r.isError && !has(i))
  const error = results.find((r, i) => r.error && !has(i))?.error
  // Depend on the data arrays, not the result objects: useQueries hands out fresh result objects every
  // render, which made every consumer (timeline, insights, norms) recompute on each 30 s tick.
  return useMemo(() => {
    const rows = <T extends { id: Id }>(i: number, kind: EntryKind, data: T[] | undefined): T[] => withWaiting(data ?? (before[i] as T[] | undefined) ?? [], waiting, id, kind, range)
    return {
      activities: extra.activities,
      milestones: extra.milestones,
      contractions: extra.contractions,
      sleep: rows(0, 'sleep', sleep.data),
      feedings: storage ? listToDisplay('feeding', rows(1, 'feedings', feedings.data), storage, display) : [],
      changes: rows(2, 'changes', changes.data),
      pumping: storage ? listToDisplay('pumping', rows(3, 'pumping', pumping.data), storage, display) : [],
      tummy: rows(4, 'tummy-times', tummy.data),
      temperature: storage ? listToDisplay('temperature', rows(5, 'temperature', temperature.data), storage, display) : [],
      medication: rows(6, 'medication', medication.data),
      notes: rows(7, 'notes', notes.data),
      isLoading,
      isError,
      error,
    }
  },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sleep.data, feedings.data, changes.data, pumping.data, tummy.data, temperature.data, medication.data, notes.data, extra.activities, extra.milestones, extra.contractions, isLoading, isError, error, storage, display, before, waiting, key],
  )
}

/** Whether every list of this very range has been read by now (an export is never older data or half of it). */
export function rangeRead(qc: QueryClient, child: Id, range: ep.Range): boolean {
  return KINDS.every((k) => qc.getQueryState(qk.events(child, k, rangeKey(range)))?.status === 'success') && qc.getQueryState(qk.growth(child))?.status === 'success'
}

export function useGrowth(child: Id | null) {
  const id = child ?? 0
  const query = useQuery({
    queryKey: qk.growth(id),
    enabled: child !== null,
    queryFn: async () => {
      const [weights, heights, heads] = await Promise.all([ep.weight.list(id), ep.height.list(id), ep.headCircumference.list(id)])
      return { weights, heights, heads }
    },
  })
  const storage = useStorageUnits(child)
  const display = usePrefs().prefs.units
  const raw = query.data
  const waiting = useOutbox()
  const data = useMemo(() => {
    if (!raw || !storage) return undefined
    return {
      weights: listToDisplay('weight', withWaiting(raw.weights, waiting, id, 'weight'), storage, display),
      heights: listToDisplay('height', withWaiting(raw.heights, waiting, id, 'height'), storage, display),
      heads: listToDisplay('head', withWaiting(raw.heads, waiting, id, 'head-circumference'), storage, display),
    }
  }, [raw, storage, display, waiting, id])
  return { ...query, isError: query.isError && !raw, data, isLoading: query.isLoading || (child !== null && storage === null) }
}

/** The running timers, without those an entry still on this phone has ended. */
export function useTimers() {
  const query = useQuery({ queryKey: qk.timers, queryFn: ep.timers.list, refetchInterval: 15_000, staleTime: 5_000 })
  const waiting = useOutbox()
  const all = query.data
  const data = useMemo(() => {
    const ended = new Set(waiting.map((i) => i.timer).filter(Boolean))
    return ended.size ? all?.filter((t) => !ended.has(t.id)) : all
  }, [all, waiting])
  return { ...query, data }
}

/**
 * How long the child's most recent pumping session lasted (seconds), to prefill the next one; null until
 * known or when there is none. Reads the same 14-day query Home keeps warm, so it is usually instant.
 */
export function useLastPumpingSeconds(child: Id | null): number | null {
  return useLastPumping(child).seconds
}

/** The last session's length and the pump it named (`pump:<name>` tag), so the next sheet opens like it. */
export function useLastPumping(child: Id | null): { seconds: number | null; pump: string | null; ready: boolean } {
  const id = child ?? 0
  const range = useMemo(() => rangeDays(14), [])
  const query = useQuery({ queryKey: qk.events(id, 'pumping', rangeKey(range)), queryFn: () => ep.pumping.list(id, range), enabled: child !== null })
  const qc = useQueryClient()
  const waiting = useOutbox()
  return useMemo(() => {
    const read = query.data ?? (child !== null ? readBefore<Pumping>(qc, id, 'pumping', range) : undefined)
    if (!read) return { seconds: null, pump: null, ready: false }
    const sessions = withWaiting(read, waiting, id, 'pumping', range)
    const latest = [...sessions].sort((a, b) => parseDate(b.start).getTime() - parseDate(a.start).getTime())[0]
    return { seconds: lastSessionSeconds(sessions), pump: latest ? pumpOf(latest.tags) : null, ready: true }
  }, [query.data, waiting, qc, child, id, range])
}

/** Every bottle of the last two weeks was formula (and there was one): what a new bottle is likely to be. Home's own read, no extra request. */
export function useOnlyFormula(child: Id | null): boolean {
  const id = child ?? 0
  const range = useMemo(() => rangeDays(14), [])
  const query = useQuery({ queryKey: qk.events(id, 'feedings', rangeKey(range)), queryFn: () => ep.feedings.list(id, range), enabled: child !== null })
  const qc = useQueryClient()
  const waiting = useOutbox()
  return useMemo(() => {
    const read = query.data ?? (child !== null ? readBefore<Feeding>(qc, id, 'feedings', range) : undefined)
    const bottles = withWaiting(read ?? [], waiting, id, 'feedings', range).filter((f) => f.method === 'bottle' && f.type !== 'solid food')
    return bottles.length > 0 && bottles.every((f) => f.type === 'formula')
  }, [query.data, waiting, qc, child, id, range])
}

/** Start time of a running "sleep" timer for this child, or null. Shares the timers query with ActiveTimers. */
export function useRunningSleep(child: Id | null): Date | null {
  const timers = useTimers()
  const t = child === null ? undefined : timers.data?.find((x) => x.child === child && x.name === 'sleep')
  return useMemo(() => (t ? new Date(t.start) : null), [t?.start]) // eslint-disable-line react-hooks/exhaustive-deps
}

export function useInvalidateChild() {
  const qc = useQueryClient()
  return (child: Id) => {
    void qc.invalidateQueries({ queryKey: qk.eventsForChild(child) })
    void qc.invalidateQueries({ queryKey: qk.growth(child) })
    void qc.invalidateQueries({ queryKey: qk.timers })
  }
}
