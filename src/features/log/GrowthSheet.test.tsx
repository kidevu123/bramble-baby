import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PrefsProvider } from '../../hooks/usePrefs'
import { DEFAULT_CHILD_SETTINGS } from '../../lib/api/companion'
import type { Child, Weight } from '../../lib/api/types'
import { GrowthSheet } from './MiscSheets'

const weightUpdate = vi.fn((id: number, b: Record<string, unknown>) => Promise.resolve({ id, ...b }))

vi.mock('../../hooks/useChildSettings', () => ({ useChildSettings: () => ({ settings: DEFAULT_CHILD_SETTINGS, update: () => undefined }) }))
vi.mock('../../hooks/useStorageUnits', () => ({ useUnitBoundary: () => ({ ready: true, toStorage: (_k: string, b: unknown) => b, toDisplay: (_k: string, b: unknown) => b }) }))
vi.mock('../../lib/api/endpoints', async (orig) => {
  const mod = await orig<typeof import('../../lib/api/endpoints')>()
  return { ...mod, weight: { ...mod.weight, update: (id: number, b: Record<string, unknown>) => weightUpdate(id, b) } }
})

const child = { id: 1, first_name: 'Ivy', birth_date: '2026-09-01' } as unknown as Child
const wrap = (node: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PrefsProvider>
        <MemoryRouter>{node}</MemoryRouter>
      </PrefsProvider>
    </QueryClientProvider>,
  )
const settle = () => act(async () => new Promise((r) => setTimeout(r, 10)))
const pad = (n: number) => String(n).padStart(2, '0')

describe('GrowthSheet, an old weighing with a day and no clock', () => {
  beforeEach(() => weightUpdate.mockClear())

  it('a time picked for it lands on its own day: an empty picker opens on today, and that must not move the weighing', async () => {
    const entry = { id: 7, child: 1, weight: 5.5, date: '2026-10-01', notes: '' } as unknown as Weight
    wrap(<GrowthSheet child={child} editing={{ kind: 'weight', entry }} onClose={() => undefined} />)
    // What an iPhone's picker hands back when only the clock is chosen: today, at that clock.
    const now = new Date()
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    fireEvent.change(screen.getByLabelText('Time:'), { target: { value: `${today}T09:00` } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await settle()
    const body = weightUpdate.mock.calls[0][1] as { date: string; notes: string }
    expect(body.date).toBe('2026-10-01')
    expect(body.notes).toContain('9:00 AM')
  })

  it('once it has a time, the day can be changed like any other', async () => {
    const entry = { id: 8, child: 1, weight: 5.5, date: '2026-10-01', notes: '8:38 AM' } as unknown as Weight
    wrap(<GrowthSheet child={child} editing={{ kind: 'weight', entry }} onClose={() => undefined} />)
    fireEvent.change(screen.getByLabelText('Time:'), { target: { value: '2026-10-02T09:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await settle()
    expect((weightUpdate.mock.calls[0][1] as { date: string }).date).toBe('2026-10-02')
  })
})
