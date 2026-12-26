import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MilkBag } from '../lib/api/companion'
import type { Child } from '../lib/api/types'
import { useAutoPrint } from './useAutoPrint'
import { PrefsProvider } from './usePrefs'

const list = vi.fn<(child: number) => Promise<MilkBag[]>>()
vi.mock('../lib/api/companion', async (orig) => {
  const mod = await orig<typeof import('../lib/api/companion')>()
  return {
    ...mod,
    companion: {
      ...mod.companion,
      settings: { ...mod.companion.settings, get: () => Promise.resolve({}), put: () => Promise.resolve({}) },
      print: { ...mod.companion.print, status: () => Promise.resolve({ configured: false }) },
      milk: { ...mod.companion.milk, list: (child: number) => list(child) },
    },
  }
})

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <QueryClientProvider client={qc}>
      <PrefsProvider>{children}</PrefsProvider>
    </QueryClientProvider>
  )
}

const child = { id: 31, first_name: 'Ivy', birth_date: '2026-09-01' } as unknown as Child
const session = { start: new Date(Date.now() - 1_800_000), notes: '' }
const held = { id: 1, child: 31, code: 'OLDBAG', status: 'used' } as unknown as MilkBag

describe('useAutoPrint: the bag a new session fills, with no sticker printing', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('bramble.prefs', JSON.stringify({ units: { volume: 'ml' } }))
    list.mockReset()
  })

  it('asks the stash when its listing has not answered yet, instead of taking silence for "no stash" (sweep 2026-11-24)', async () => {
    // The sheet's own listing is still on its way when Save is tapped; the household has kept a stash for months.
    list.mockImplementationOnce(() => new Promise(() => undefined))
    list.mockResolvedValue([held])
    const { result } = renderHook(() => useAutoPrint(child.id), { wrapper })
    const bag = await act(() => result.current.bagFor(child, session, 60, 'fridge'))
    expect(bag).toMatchObject({ pumped_at: session.start.toISOString(), volume_ml: 60, location: 'fridge' })
  })

  it('fills no bag for a household that has never kept a stash, or when the stash was never read and cannot be', async () => {
    list.mockImplementationOnce(() => new Promise(() => undefined))
    list.mockResolvedValueOnce([])
    const { result } = renderHook(() => useAutoPrint(child.id), { wrapper })
    expect(await act(() => result.current.bagFor(child, session, 60, 'fridge'))).toBeUndefined()
    list.mockRejectedValueOnce(new Error('offline'))
    expect(await act(() => result.current.bagFor(child, session, 60, 'fridge'))).toBeUndefined()
  })

  it('uses the listing it already has, and an empty session fills nothing', async () => {
    list.mockResolvedValue([held])
    const { result } = renderHook(() => useAutoPrint(child.id), { wrapper })
    await waitFor(() => expect(result.current.stashes).toBe(true))
    list.mockClear()
    expect(await act(() => result.current.bagFor(child, session, 60, 'room'))).toMatchObject({ location: 'room' })
    expect(await act(() => result.current.bagFor(child, session, null, 'room'))).toBeUndefined()
    expect(list).not.toHaveBeenCalled()
  })
})
