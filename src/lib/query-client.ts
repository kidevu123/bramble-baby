import { QueryClient } from '@tanstack/react-query'

const DAY = 24 * 60 * 60_000

/**
 * The one query cache. `networkMode: 'always'`: the browser's idea of being online is about the phone, not about the
 * family's server, and with the default a tap made "offline" would hang without a word instead of failing (or being
 * kept by the outbox). What was read stays in memory for a day, so it can be shown when the connection goes.
 */
export const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: 1, staleTime: 15_000, refetchOnWindowFocus: true, networkMode: 'always', gcTime: DAY },
      mutations: { networkMode: 'always' },
    },
  })

/** Wait for the lists to be read again, but not for a server that does not answer. */
export const briefly = (reading: Promise<unknown>, ms = 4_000): Promise<unknown> => Promise.race([reading, new Promise((r) => setTimeout(r, ms))])
