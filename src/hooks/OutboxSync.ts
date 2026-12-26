import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { companion, type MilkBag } from '../lib/api/companion'
import type { Id } from '../lib/api/types'
import { whenUp } from '../lib/connection'
import { onSent, setOutboxUser, type OutboxItem } from '../lib/outbox'
import { rangeSpan } from '../lib/saved-data'
import { landed, stashWithWaiting } from '../lib/waiting'
import { useChildren } from './useChildren'
import { mk, useMilkWindows } from './useMilk'

const LIST: Partial<Record<OutboxItem['kind'], string>> = { 'tummy-times': 'tummy' }

/**
 * Mounted once inside the signed-in app. Names whose entries the outbox sends, puts an entry that has just reached the
 * server into the lists before its waiting copy leaves them (no blink), and reads everything again when a lost
 * connection is back.
 */
export function OutboxSync({ username }: { username: string }) {
  const qc = useQueryClient()
  const windows = useMilkWindows()
  useEffect(() => setOutboxUser(username), [username])
  // The stash is read with the app, not only when its tab is opened: a bottle logged without a connection still finds
  // the milk it was poured from.
  const { child } = useChildren()
  const id = child?.id ?? null
  useEffect(() => {
    if (id !== null) void qc.prefetchQuery({ queryKey: mk.stash(id), queryFn: () => companion.milk.list(id) })
  }, [qc, id])
  useEffect(() => whenUp((from) => from === 'down' && void qc.invalidateQueries()), [qc])
  useEffect(
    () =>
      onSent((item, answer, late) => {
        const { child, kind } = item
        if (answer.entry) {
          const entry = answer.entry
          for (const q of qc.getQueryCache().findAll({ queryKey: ['events', child, LIST[kind] ?? kind] })) {
            const span = rangeSpan(String(q.queryKey[3]))
            if (span) qc.setQueryData<{ id: Id }[]>(q.queryKey, (rows) => landed(rows, entry, { from: new Date(span.from), to: new Date(span.to) }), { updatedAt: q.state.dataUpdatedAt })
          }
          const own = kind === 'milestones' ? ['companion', child, 'milestones'] : ['companion', child, kind]
          for (const q of qc.getQueryCache().findAll({ queryKey: own })) qc.setQueryData<{ id: Id }[]>(q.queryKey, (rows) => landed(rows, entry), { updatedAt: q.state.dataUpdatedAt })
          const measured = { weight: 'weights', height: 'heights', 'head-circumference': 'heads' }[kind as string]
          if (measured) qc.setQueryData<Record<string, { id: Id }[]>>(['growth', child], (g) => (g ? { ...g, [measured]: landed(g[measured], entry) ?? [] } : g))
          if (item.takes?.length || answer.bag) {
            qc.setQueryData<MilkBag[]>(mk.stash(child), (bags) => {
              if (!bags) return bags
              const poured = stashWithWaiting(bags, [{ ...item, bag: undefined, saved: undefined, problem: undefined }], child, windows)
              return answer.bag ? landed(poured, answer.bag) : poured
            })
          }
        }
        if (item.timer) qc.setQueryData<{ id: Id }[]>(['timers'], (t) => t?.filter((x) => x.id !== item.timer))
        if (!late) return // the sheet that saved it reads the lists again
        void qc.invalidateQueries({ queryKey: ['events', child] })
        void qc.invalidateQueries({ queryKey: ['companion', child] })
        void qc.invalidateQueries({ queryKey: ['growth', child] })
        void qc.invalidateQueries({ queryKey: ['timers'] })
        void qc.invalidateQueries({ queryKey: mk.stash(child) })
        void qc.invalidateQueries({ queryKey: ['milk-feeding'] })
      }),
    [qc, windows],
  )
  return null
}
