import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PrefsProvider } from '../../hooks/usePrefs'
import { ApiError } from '../../lib/api/client'
import type { Child, Timer } from '../../lib/api/types'
import { TimerPage } from './TimerPage'

const child = { id: 1, first_name: 'Ivy', birth_date: '2026-09-01' } as unknown as Child
const timers: Timer[] = []
const rename = vi.fn((id: number, body: { name?: string; start?: string }) => {
  const t = timers.find((x) => x.id === id)!
  Object.assign(t, body)
  return Promise.resolve(t)
})
let save: (body: Record<string, unknown>) => Promise<unknown>
const saved = vi.fn((body: Record<string, unknown>) => save(body))

vi.mock('../../hooks/useChildren', () => ({ useChildren: () => ({ children: [child], child, isLoading: false, select: () => undefined }) }))
vi.mock('../../lib/api/endpoints', async (orig) => {
  const mod = await orig<typeof import('../../lib/api/endpoints')>()
  const out = async (b: Record<string, unknown>) => ({ entry: await saved(b), bag: null, waiting: false })
  return { ...mod, timers: { ...mod.timers, list: () => Promise.resolve(timers.map((t) => ({ ...t }))), update: (id: number, b: object) => rename(id, b) }, feedings: { ...mod.feedings, save: out, create: (b: Record<string, unknown>) => saved(b) }, tummyTimes: { ...mod.tummyTimes, save: out, create: (b: Record<string, unknown>) => saved(b) }, sleep: { ...mod.sleep, save: out, create: (b: Record<string, unknown>) => saved(b) } }
})

const ago = (min: number) => new Date(Date.now() - min * 60_000)
const settle = () => act(async () => new Promise((r) => setTimeout(r, 20)))
async function open(name: string, startedMin: number) {
  timers.splice(0, timers.length, { id: 4, child: 1, name, start: ago(startedMin).toISOString(), user: 1 } as unknown as Timer)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <PrefsProvider>
        <MemoryRouter initialEntries={['/timer/4']}>
          <Routes>
            <Route path="/timer/:id" element={<TimerPage />} />
            <Route path="*" element={<p>gone</p>} />
          </Routes>
        </MemoryRouter>
      </PrefsProvider>
    </QueryClientProvider>,
  )
  await settle()
}
const minutes = (b: Record<string, unknown>) => (Date.parse(String(b.end)) - Date.parse(String(b.start))) / 60_000

describe('the timer page', () => {
  beforeEach(() => {
    localStorage.clear()
    rename.mockClear()
    saved.mockClear()
    save = (b) => Promise.resolve({ id: 50, ...b })
  })
  afterEach(() => vi.restoreAllMocks())

  it('a nursing timer paused for a while is saved as long as its clock said', async () => {
    await open('nursing:L=600;R=0;A=-;S=0', 25)
    fireEvent.click(screen.getByRole('button', { name: /Finish/ }))
    await settle()
    expect(minutes(saved.mock.calls[0][0])).toBeCloseTo(10, 1)
  })

  it('a refused save keeps the moment of the tap as the finish', async () => {
    save = () => Promise.reject(new ApiError(400, { detail: 'These times overlap.' }))
    await open('tummy', 12)
    fireEvent.click(screen.getByRole('button', { name: /Stop/ }))
    await settle()
    const name = String(rename.mock.calls[0][1].name)
    expect(name).toMatch(/^tummy:stopped=/)
    expect(Math.abs(Date.parse(name.split('=')[1]) - Date.now())).toBeLessThan(5000)
    expect(screen.getByRole('button', { name: 'Save the session' })).toBeEnabled()
    expect(screen.getByText(/Not finished yet/)).toBeInTheDocument()
  })

  it('one forgotten for more than a day asks when it ended instead of failing', async () => {
    await open('sleep', 26 * 60)
    fireEvent.click(screen.getByRole('button', { name: /Stop/ }))
    await settle()
    expect(saved).not.toHaveBeenCalled()
    expect(screen.getByTestId('timer-too-long')).toHaveTextContent('Tap Finished above')
  })
})
