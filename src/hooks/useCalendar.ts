import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { applied, inverse, type CalendarEvent, type Changes, type LinkedEvent } from '../lib/calendar'
import { companion } from '../lib/api/companion'
import { describeApiError } from '../lib/api/client'
import type { Id } from '../lib/api/types'

export const CALENDAR_KEY = ['calendar'] as const
const NONE: CalendarEvent[] = []

/**
 * The copy each of this phone's own changes led to ("<id>@<rev>" to the next rev): a second change made before the first
 * is back names the copy it will find, while one made over the other parent's change is still refused.
 */
const next = new Map<string, number>()
const known = (e: CalendarEvent): CalendarEvent => {
  let rev = e.rev
  for (let to = next.get(`${e.id}@${rev}`); to !== undefined && to !== rev; to = next.get(`${e.id}@${rev}`)) rev = to
  return { ...e, rev }
}

/**
 * The household's calendar. A change shows at once and goes out behind it, one at a time; one the companion refuses is
 * taken back off the screen, and `change` answers with the reason (null when it went in).
 */
export function useCalendar(child: Id | null) {
  const qc = useQueryClient()
  const query = useQuery({
    queryKey: CALENDAR_KEY,
    queryFn: async () => (await companion.calendar.list()).events,
    staleTime: 10_000,
    // The other phone's changes, and a tablet on the wall that nobody touches. Not while a change of this one is on its way.
    refetchInterval: () => (qc.isMutating({ mutationKey: CALENDAR_KEY }) ? false : 20_000),
  })
  const save = useMutation({
    mutationKey: CALENDAR_KEY,
    scope: { id: 'calendar' },
    retry: 1,
    retryDelay: 800,
    networkMode: 'always',
    mutationFn: async (changes: Changes) => {
      const put = changes.put.map(known)
      const answer = await companion.calendar.change({ child, put, remove: changes.remove.map(known).map((e) => ({ id: e.id, rev: e.rev })) })
      for (const [i, e] of put.entries()) {
        const rev = answer.events[i]?.rev
        if (rev !== undefined && rev !== e.rev) next.set(`${e.id}@${e.rev}`, rev)
      }
    },
    onSettled: () => {
      if (qc.isMutating({ mutationKey: CALENDAR_KEY }) <= 1) void qc.invalidateQueries({ queryKey: CALENDAR_KEY })
    },
  })
  const { mutateAsync } = save
  const change = useCallback(
    async (changes: Changes): Promise<string | null> => {
      await qc.cancelQueries({ queryKey: CALENDAR_KEY })
      const before = qc.getQueryData<CalendarEvent[]>(CALENDAR_KEY) ?? NONE
      qc.setQueryData<CalendarEvent[]>(CALENDAR_KEY, applied(before, changes))
      try {
        await mutateAsync(changes)
        return null
      } catch (err) {
        const back = inverse(before, changes, false)
        qc.setQueryData<CalendarEvent[]>(CALENDAR_KEY, (now) => applied(now ?? NONE, back))
        return describeApiError(err)
      }
    },
    [qc, mutateAsync],
  )
  return { events: query.data ?? NONE, isLoading: query.isLoading, error: query.data ? null : query.error, refetch: query.refetch, change }
}

const NO_LINKED: LinkedEvent[] = []
export const LINKED_KEY = ['calendar-linked'] as const

/** What stands on the calendars the family linked. A reading that fails leaves the last one on the screen. */
export function useLinkedEvents(): LinkedEvent[] {
  const query = useQuery({ queryKey: LINKED_KEY, queryFn: async () => (await companion.calendars.events()).events, staleTime: 30_000, refetchInterval: 60_000 })
  return query.data ?? NO_LINKED
}
