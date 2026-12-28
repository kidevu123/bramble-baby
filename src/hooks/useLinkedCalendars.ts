import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { companion, type LinkedCalendar } from '../lib/api/companion'
import { LINKED_KEY } from './useCalendar'

const KEY = ['linked-calendars'] as const

/** The calendars the family linked, and what the companion last made of each. */
export function useLinkedCalendars(watch: boolean) {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: KEY, queryFn: companion.calendars.status, staleTime: 30_000, retry: false, refetchInterval: watch ? 30_000 : false })
  const onSuccess = (got: { calendars: LinkedCalendar[] }) => {
    qc.setQueryData(KEY, got)
    void qc.invalidateQueries({ queryKey: LINKED_KEY })
  }
  const add = useMutation({ mutationFn: companion.calendars.add, onSuccess })
  const change = useMutation({ mutationFn: ({ id, who }: { id: number; who: string[] }) => companion.calendars.change(id, { who }), onSuccess })
  const remove = useMutation({ mutationFn: companion.calendars.remove, onSuccess })
  const sync = useMutation({ mutationFn: companion.calendars.sync, onSuccess })
  return { calendars: query.data?.calendars, error: query.error, add, change, remove, sync }
}
