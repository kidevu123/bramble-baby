import { QueryClient, dehydrate, hydrate } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { rangeSpan, worthKeeping } from './saved-data'

const DAY = 86_400_000
const range = (days: number, end: number) => `${new Date(end - days * DAY).toISOString()}|${new Date(end).toISOString()}`

describe('what the phone keeps for a launch without a connection', () => {
  it('keeps the newest read of each list, drops a year of entries and what is not the family’s day', () => {
    const qc = new QueryClient()
    const end = Date.parse('2026-12-20T00:00:00Z')
    const put = (key: unknown[], at: number) => qc.setQueryData(key, [], { updatedAt: at })
    put(['events', 1, 'sleep', range(14, end - DAY)], 1)
    put(['events', 1, 'sleep', range(14, end)], 2)
    put(['events', 1, 'sleep', range(7, end)], 2)
    put(['events', 1, 'sleep', range(365, end)], 3)
    put(['milk', 1], 1)
    put(['printer-status'], 1)
    qc.getQueryCache().build(qc, { queryKey: ['growth', 1] }) // never answered
    const kept = worthKeeping(qc.getQueryCache().getAll())
    const keys = qc.getQueryCache().getAll().filter((q) => kept.has(q.queryHash)).map((q) => q.queryKey)
    expect(keys).toEqual([['events', 1, 'sleep', range(14, end)], ['events', 1, 'sleep', range(7, end)], ['milk', 1]])
  })

  it('reads the days a key spans', () => {
    expect(rangeSpan(range(14, 0))?.days).toBe(14)
    expect(rangeSpan('page')).toBeNull()
  })

  it('data put back as invalidated is asked for again however fresh it is', () => {
    const from = new QueryClient()
    from.setQueryData(['people'], { people: [] })
    const state = dehydrate(from)
    for (const q of state.queries) q.state = { ...q.state, isInvalidated: true }
    const to = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
    hydrate(to, state)
    expect(to.getQueryCache().find({ queryKey: ['people'] })?.isStaleByTime(60_000)).toBe(true)
  })
})
