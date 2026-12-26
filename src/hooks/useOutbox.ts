import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useSyncExternalStore } from 'react'
import type { Id } from '../lib/api/types'
import { currentLink, subscribeLink, type Link } from '../lib/connection'
import { outbox, subscribeOutbox, type OutboxItem } from '../lib/outbox'

/** The signed-in person's entries that are only on this phone so far, oldest first. */
export const useOutbox = (): OutboxItem[] => useSyncExternalStore(subscribeOutbox, outbox)

export const useLink = (): Link => useSyncExternalStore(subscribeLink, currentLink)

/** When this phone last read the child's day from the server; null before the first time. */
export function useReadAt(child: Id | null): Date | null {
  const qc = useQueryClient()
  const cache = qc.getQueryCache()
  const at = useSyncExternalStore(
    (fn) => cache.subscribe(fn),
    () => Math.max(0, ...cache.findAll({ queryKey: ['events', child] }).map((q) => q.state.dataUpdatedAt)),
  )
  return useMemo(() => (at ? new Date(at) : null), [at])
}
