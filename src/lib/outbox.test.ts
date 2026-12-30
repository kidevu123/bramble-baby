import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { feedings, sleep } from './api/endpoints'
import { companion } from './api/companion'
import { currentLink, reportDown, reportUp, resetConnection } from './connection'
import { flush, onSent, outbox, resetOutbox, sendAnyway, setOutboxUser, submitEntry } from './outbox'

/** A companion: what it was asked, and what it answers. */
interface Call {
  method: string
  path: string
  body: Record<string, unknown>
}
let calls: Call[] = []
let answer: (c: Call) => Response | Promise<Response>
const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status })
const saves = () => calls.filter((c) => c.path.startsWith('/bramble/entries/'))
const saved = (id: number, extra: object = {}) => (c: Call) => (c.path === '/bramble/health' ? json(200, { ok: true }) : c.method === 'DELETE' ? json(204, null) : json(200, { entry: { id, ...(c.body.body as object) }, bag: null, note: null, ...extra }))
const offline = () => Promise.reject(new TypeError('Load failed'))
const nap = (child = 1) => ({ child, start: '2026-12-20T10:00:00Z', end: '2026-12-20T11:30:00Z', nap: true, notes: '' })
const bottle = { child: 1, start: '2026-12-20T12:00:00Z', end: '2026-12-20T12:00:00Z', type: 'breast milk', method: 'bottle', amount: 90 }

/** The app closed and opened again: what is stored is all there is. */
const relaunch = (user = 'sam') => {
  resetOutbox({ keep: true, user })
  resetConnection('up')
}

beforeEach(() => {
  localStorage.clear()
  resetOutbox({ user: 'sam' })
  resetConnection('up')
  calls = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const call = { method: init.method ?? 'GET', path: String(url), body: init.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : {} }
    calls.push(call)
    return Promise.resolve(answer(call))
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('outbox', () => {
  it('with a connection an entry is sent at once and nothing stays on the phone', async () => {
    answer = saved(7)
    const { entry, waiting } = await submitEntry<{ id: number }>('sleep', nap())
    expect(entry.id).toBe(7)
    expect(waiting).toBe(false)
    expect(outbox()).toEqual([])
    expect(Object.keys(localStorage)).toEqual([])
  })

  it('a refusal at the sheet is thrown there and nothing is kept', async () => {
    answer = (c) => (c.method === 'PUT' ? json(400, { detail: 'These times overlap.' }) : json(200, { ok: true }))
    await expect(submitEntry('sleep', nap())).rejects.toMatchObject({ status: 400 })
    expect(outbox()).toEqual([])
  })

  it('without one it is kept, survives the app closing, and goes out once under the same key', async () => {
    answer = offline
    const { entry, waiting } = await submitEntry<{ id: number; duration: string }>('sleep', nap())
    expect(waiting).toBe(true)
    expect(entry.id).toBeLessThan(0)
    expect(entry.duration).toBe('01:30:00')
    const key = saves()[0].path
    relaunch()
    expect(outbox()).toHaveLength(1)
    calls = []
    answer = saved(8)
    await flush()
    expect(saves()).toHaveLength(1)
    expect(saves()[0].path).toBe(key)
    expect(saves()[0].body.late).toBe(true)
    expect(outbox()).toEqual([])
    await flush()
    expect(saves()).toHaveLength(1)
  })

  it('known to be offline, it does not make the parent wait for a try', async () => {
    reportDown()
    answer = offline
    expect((await submitEntry('sleep', nap())).waiting).toBe(true)
    expect(saves()).toHaveLength(0)
  })

  it('a hotel sign-in page, a proxy error or a restarting server is not an answer', async () => {
    for (const res of [() => new Response('<html>Welcome to the hotel</html>'), () => new Response('Forbidden', { status: 403 }), () => json(503, { detail: 'starting' }), () => json(401, { detail: 'Invalid token.' })]) {
      answer = res
      expect((await submitEntry('sleep', nap())).waiting).toBe(true)
    }
    expect(outbox()).toHaveLength(4)
  })

  it('corrected while waiting: only the corrected entry is sent', async () => {
    reportDown()
    const { entry } = await submitEntry<{ id: number }>('sleep', nap())
    const row = await sleep.update(entry.id, { notes: 'in the car' })
    expect(row.notes).toBe('in the car')
    reportUp()
    answer = saved(9)
    await flush()
    expect(saves()).toHaveLength(1)
    expect((saves()[0].body.body as { notes: string }).notes).toBe('in the car')
  })

  it('corrected while it was on its way: the change goes out after it, under the same key', async () => {
    reportDown()
    const { entry } = await submitEntry<{ id: number }>('sleep', nap())
    reportUp()
    let first = true
    answer = async (c) => {
      if (c.method === 'PUT' && first) {
        first = false
        await sleep.update(entry.id, { notes: 'later' })
      }
      return saved(9)(c)
    }
    await flush()
    expect(saves().map((c) => (c.body.body as { notes: string }).notes)).toEqual(['', 'later'])
    expect(new Set(saves().map((c) => c.path)).size).toBe(1)
    expect(outbox()).toEqual([])
  })

  it('deleted before anything was tried it is gone; after a lost reply the server is told', async () => {
    reportDown()
    const a = await submitEntry<{ id: number }>('sleep', nap())
    await sleep.remove(a.entry.id)
    expect(outbox()).toEqual([])
    resetConnection('up')
    answer = offline
    const b = await submitEntry<{ id: number }>('sleep', nap())
    await sleep.remove(b.entry.id)
    await vi.waitFor(() => expect(outbox()[0].gone).toBe(true))
    calls = []
    resetConnection('up')
    answer = saved(1)
    await flush()
    expect(saves().map((c) => c.method)).toEqual(['DELETE'])
    expect(outbox()).toEqual([])
  })

  it('a sheet still open on an entry that has just been sent works on the real one', async () => {
    reportDown()
    const { entry } = await submitEntry<{ id: number }>('sleep', nap())
    reportUp()
    answer = saved(12)
    await flush()
    calls = []
    answer = (c) => json(c.method === 'DELETE' ? 204 : 200, { id: 12, ...c.body })
    await sleep.update(entry.id, { notes: 'x' })
    await sleep.remove(entry.id)
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['PATCH /api/sleep/12/', 'DELETE /api/sleep/12/'])
  })

  it("belongs to the person who logged it: another sign-in neither sees nor sends it", async () => {
    reportDown()
    await submitEntry('sleep', nap())
    relaunch('walt')
    answer = saved(3)
    await flush()
    expect(outbox()).toEqual([])
    expect(saves()).toHaveLength(0)
    setOutboxUser('Sam')
    await flush()
    expect(saves()).toHaveLength(1)
  })

  it('somebody else logged one close by: it asks, and only "both happened" sends it', async () => {
    reportDown()
    await submitEntry('feedings', bottle)
    reportUp()
    answer = (c) => (c.body.force ? saved(5)(c) : c.method === 'PUT' ? json(409, { detail: 'Somebody else logged one close to this time.', twin: { id: 44 } }) : json(200, { ok: true }))
    await flush()
    expect(outbox()[0].problem).toMatchObject({ kind: 'twin', twin: { id: 44 } })
    calls = []
    await flush()
    expect(saves()).toHaveLength(0) // never asked again by itself
    sendAnyway(outbox()[0].key)
    await vi.waitFor(() => expect(outbox()).toEqual([]))
    expect(saves()[0].body.force).toBe(true)
  })

  it('one entry that is refused does not hold up the others', async () => {
    reportDown()
    await submitEntry('sleep', nap())
    await submitEntry('feedings', bottle)
    reportUp()
    answer = (c) => (c.body.kind === 'sleep' ? json(400, { detail: 'These times overlap.' }) : saved(6)(c))
    await flush()
    expect(outbox()).toHaveLength(1)
    expect(outbox()[0].problem).toMatchObject({ kind: 'refused' })
  })

  it('saved without its milk: the entry is there and the person is told what did not follow', async () => {
    reportDown()
    await submitEntry('feedings', bottle, { takes: [{ bag: 3, amount_ml: 90 }], at: bottle.start })
    reportUp()
    answer = saved(6, { note: 'Bag ABC123 has 10 mL left.' })
    await flush()
    expect(outbox()[0].problem).toEqual({ kind: 'milk', text: 'Bag ABC123 has 10 mL left.' })
    expect(outbox()[0].saved?.id).toBe(6)
  })

  it('milk pumped and fed with no connection: the session goes first and the bottle names its real bag', async () => {
    reportDown()
    const pump = await submitEntry<{ id: number }>('pumping', { child: 1, start: '2026-12-20T09:00:00Z', end: '2026-12-20T09:20:00Z', amount: 100 }, { bag: { pumped_at: '2026-12-20T09:00:00Z', volume_ml: 100, location: 'room' } })
    await submitEntry('feedings', bottle, { takes: [{ bag: pump.entry.id, amount_ml: 90 }], at: bottle.start })
    reportUp()
    answer = (c) => saved(c.body.kind === 'pumping' ? 20 : 21, c.body.kind === 'pumping' ? { bag: { id: 77 } } : {})(c)
    await flush()
    expect(saves().map((c) => c.body.kind)).toEqual(['pumping', 'feedings'])
    expect(saves()[1].body.takes).toEqual([{ bag: 77, amount_ml: 90 }])
    expect(outbox()).toEqual([])
  })

  it('the pumping session deleted here: the bottle keeps its feed and takes nothing', async () => {
    reportDown()
    const pump = await submitEntry<{ id: number }>('pumping', { child: 1, start: '2026-12-20T09:00:00Z', end: '2026-12-20T09:20:00Z', amount: 100 }, { bag: { pumped_at: '2026-12-20T09:00:00Z', volume_ml: 100, location: 'room' } })
    const feed = await submitEntry<{ id: number }>('feedings', bottle, { takes: [{ bag: pump.entry.id, amount_ml: 90 }], at: bottle.start })
    const { pumping } = await import('./api/endpoints')
    await pumping.remove(pump.entry.id)
    expect(outbox()).toHaveLength(1)
    expect(outbox()[0].takes).toEqual([])
    // Deleting the bottle too, the way its sheet does (the entry, then its milk), leaves nothing behind.
    await feedings.remove(feed.entry.id)
    await companion.milk.setTakes(feed.entry.id, [])
    expect(outbox()).toEqual([])
  })

  it('a new time on a waiting bottle moves the moment its milk is judged at', async () => {
    reportDown()
    const feed = await submitEntry<{ id: number }>('feedings', bottle, { takes: [{ bag: 3, amount_ml: 90 }], at: bottle.start })
    await feedings.update(feed.entry.id, { start: '2026-12-20T08:00:00Z' })
    expect(outbox()[0].at).toBe('2026-12-20T08:00:00Z')
  })

  it('tells who listens what the server made of it, and whether a sheet was waiting', async () => {
    const seen: [number | undefined, boolean][] = []
    const off = onSent((_i, a, late) => seen.push([a.entry?.id, late]))
    answer = saved(7)
    await submitEntry('sleep', nap())
    reportDown()
    await submitEntry('sleep', nap())
    reportUp()
    await flush()
    off()
    expect(seen).toEqual([[7, false], [7, true]])
  })

  it('a dropped call asks whether the server is there before the app calls itself offline', async () => {
    answer = (c) => (c.path === '/bramble/health' ? json(200, { ok: true }) : offline())
    await submitEntry('sleep', nap())
    await vi.waitFor(() => expect(calls.some((c) => c.path === '/bramble/health')).toBe(true))
    expect(currentLink()).toBe('up')
  })
})

describe('one entry the server cannot save just now', () => {
  it('does not hold back the ones behind it', async () => {
    resetConnection('down')
    answer = offline
    await submitEntry('notes', { child: 1, time: '2026-12-20T10:00:00Z', note: 'x' })
    await submitEntry('feedings', bottle)
    resetConnection('up')
    calls = []
    answer = (c) => (c.path === '/bramble/health' ? json(200, { ok: true }) : c.body.kind === 'notes' ? json(503, { detail: 'Baby Buddy did not answer.' }) : saved(9)(c))
    await flush()
    expect(saves().map((c) => c.body.kind)).toEqual(['notes', 'feedings'])
    expect(outbox().map((i) => i.kind)).toEqual(['notes'])
  })
})
