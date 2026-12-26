import { useQueries, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { companion, type Activity, type Contraction, type Milestone } from '../lib/api/companion'
import type { Id } from '../lib/api/types'
import { withWaiting } from '../lib/waiting'
import { useOutbox } from './useOutbox'

export const ck = {
  contractions: (child: Id) => ['companion', child, 'contractions'] as const,
  activities: (child: Id) => ['companion', child, 'activities'] as const,
  milestones: (child: Id) => ['companion', child, 'milestones'] as const,
  reminders: (child: Id) => ['companion', child, 'reminders'] as const,
  all: (child: Id) => ['companion', child] as const,
}

const asList = <T,>(rows: T[]): T[] => (Array.isArray(rows) ? rows : [])

/** The latest "since …" read of a list that reaches back as far as the one wanted, while that one has not answered. */
function readBefore<T extends { start: string }>(qc: QueryClient, key: readonly unknown[], sinceIso?: string): T[] | undefined {
  const from = sinceIso ? Date.parse(sinceIso) : -Infinity
  const q = qc
    .getQueryCache()
    .findAll({ queryKey: key })
    .filter((x) => x.state.data !== undefined && (x.queryKey[3] === undefined || Date.parse(String(x.queryKey[3])) <= from))
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)[0]
  return (q?.state.data as T[] | undefined)?.filter((r) => Date.parse(r.start) >= from)
}

/**
 * Companion-service data (things Baby Buddy has no model for), with the entries still on this phone. A read that
 * fails keeps what was read before; a list never read is empty.
 */
export function useCompanionEvents(child: Id | null, sinceIso?: string) {
  const id = child ?? 0
  const enabled = child !== null
  const qc = useQueryClient()
  const waiting = useOutbox()
  const [c, a, m] = useQueries({
    queries: [
      { queryKey: [...ck.contractions(id), sinceIso], queryFn: async () => asList<Contraction>(await companion.contractions.list(id, sinceIso)), enabled },
      { queryKey: [...ck.activities(id), sinceIso], queryFn: async () => asList<Activity>(await companion.activities.list(id, sinceIso)), enabled },
      { queryKey: ck.milestones(id), queryFn: async () => asList<Milestone>(await companion.milestones.list(id)), enabled },
    ],
  })
  return useMemo(() => {
    const range = sinceIso ? { from: new Date(sinceIso), to: new Date(8.64e15) } : undefined
    return {
      contractions: withWaiting(c.data ?? readBefore<Contraction>(qc, ck.contractions(id), sinceIso) ?? [], waiting, id, 'contractions', range),
      activities: withWaiting(a.data ?? readBefore<Activity>(qc, ck.activities(id), sinceIso) ?? [], waiting, id, 'activities', range),
      milestones: withWaiting(m.data ?? [], waiting, id, 'milestones'),
      isLoading: c.isLoading || a.isLoading || m.isLoading,
    }
  }, [c.data, a.data, m.data, c.isLoading, a.isLoading, m.isLoading, qc, waiting, id, sinceIso])
}

/** Every milestone logged for the child (the same cache the event sets read). */
export function useLoggedMilestones(child: Id | null): Milestone[] {
  const id = child ?? 0
  const waiting = useOutbox()
  const q = useQuery({ queryKey: ck.milestones(id), queryFn: async () => asList<Milestone>(await companion.milestones.list(id)), enabled: child !== null })
  return useMemo(() => withWaiting(q.data ?? EMPTY_MILESTONES, waiting, id, 'milestones'), [q.data, waiting, id])
}
const EMPTY_MILESTONES: Milestone[] = []

export function useInvalidateCompanion() {
  const qc = useQueryClient()
  return (child: Id) => void qc.invalidateQueries({ queryKey: ck.all(child) })
}
