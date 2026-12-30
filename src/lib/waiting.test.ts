import { describe, expect, it } from 'vitest'
import type { MilkBag } from './api/companion'
import type { OutboxItem } from './outbox'
import { asTimeline } from './waiting-row'
import { landed, stashWithWaiting, takesOfWaiting, waitingWords, withWaiting } from './waiting'

const windows = { roomHours: 4, fridgeDays: 4, freezerMonths: 6 }
const item = (over: Partial<OutboxItem>): OutboxItem => ({ v: 1, key: 'k', localId: -5, user: 'sam', kind: 'feedings', child: 1, body: { child: 1, start: '2026-12-20T12:00:00Z', end: '2026-12-20T12:00:00Z', method: 'bottle', type: 'breast milk', amount: 60 }, queued: '2026-12-20T12:01:00Z', rev: 1, ...over })
const bag = (over: Partial<MilkBag>): MilkBag => ({ id: 3, child: 1, code: 'ABCDEF', pumped_at: '2026-12-20T06:00:00Z', volume_ml: 100, remaining_ml: 100, location: 'fridge', thawed: false, expires_at: '2026-12-24T06:00:00Z', status: 'stored', pumping_id: null, feeding_id: null, notes: '', created: '', created_by: null, used_at: null, used_by: null, uses: [], ...over }) as MilkBag
const day = { from: new Date('2026-12-20T00:00:00Z'), to: new Date('2026-12-21T00:00:00Z') }

describe('waiting entries over what the server said', () => {
  it('are in the lists of their child, kind and days, and one that needs a person is not counted', () => {
    const rows = [{ id: 1 }]
    expect(withWaiting(rows, [item({})], 1, 'feedings', day).map((r) => r.id)).toEqual([1, -5])
    expect(withWaiting(rows, [item({})], 2, 'feedings', day)).toBe(rows)
    expect(withWaiting(rows, [item({})], 1, 'sleep', day)).toBe(rows)
    expect(withWaiting(rows, [item({})], 1, 'feedings', { from: day.to, to: new Date('2026-12-22T00:00:00Z') })).toHaveLength(1)
    for (const gone of [item({ gone: true }), item({ problem: { kind: 'twin', text: '' } })]) expect(withWaiting(rows, [gone], 1, 'feedings', day)).toBe(rows)
  })

  it('one saved and changed here since stands in for the saved one', () => {
    expect(withWaiting([{ id: 8 }, { id: 9 }], [item({ saved: { id: 8 } })], 1, 'feedings', day).map((r) => r.id)).toEqual([9, -5])
  })

  it('a bottle has taken its milk, and a second one sees what is left', () => {
    const [b] = stashWithWaiting([bag({})], [item({ takes: [{ bag: 3, amount_ml: 60 }] }), item({ key: 'l', localId: -6, takes: [{ bag: 3, amount_ml: 40 }] })], 1, windows)
    expect(b).toMatchObject({ remaining_ml: 0, status: 'used' })
    expect(b.uses.map((u) => u.feeding_id)).toEqual([-5, -6])
    const own = takesOfWaiting(item({ takes: [{ bag: 3, amount_ml: 60 }] }), [b])
    expect(own.total_ml).toBe(60)
  })

  it('a pumping session has filled a bag with its own deadline, unless it only linked one', () => {
    const pump = item({ kind: 'pumping', bag: { pumped_at: '2026-12-20T06:00:00Z', volume_ml: 80, location: 'room' } })
    expect(stashWithWaiting([], [pump], 1, windows)[0]).toMatchObject({ id: -5, pumping_id: -5, remaining_ml: 80, expires_at: '2026-12-20T10:00:00.000Z' })
    const linked = item({ kind: 'pumping', bag: { id: 3, pumped_at: '2026-12-20T06:00:00Z', volume_ml: 80, location: 'room' } })
    expect(stashWithWaiting([bag({})], [linked], 1, windows)).toHaveLength(1)
  })

  it('a landed entry is added once, in the days it belongs to', () => {
    const entry = { id: 9, start: '2026-12-20T12:00:00Z' }
    const later = { id: 9, start: '2026-12-25T12:00:00Z' }
    expect(landed([{ id: 1 }], entry, day)).toHaveLength(2)
    expect(landed([{ id: 9 }], entry, day)).toEqual([entry])
    expect(landed([{ id: 1 }], later, day)).toHaveLength(1)
    expect(landed(undefined, entry)).toBeUndefined()
  })

  it('reads like any timeline row, in this phone’s units', () => {
    const units = { volume: 'ml', weight: 'kg', temp: 'c', length: 'cm' } as const
    expect(asTimeline('feedings', item({}), units, units)).toMatchObject({ kind: 'bottle', title: 'Bottle' })
    expect(asTimeline('weight', item({ kind: 'weight', body: { child: 1, date: '2026-12-20', weight: 4 } }), units, units)?.kind).toBe('growth')
    expect(asTimeline('changes', item({ kind: 'changes', body: { child: 1, time: '2026-12-20T12:00:00Z', wet: true, solid: false } }), units, units)?.kind).toBe('diaper')
  })
})

describe('the line under the page’s name', () => {
  const now = new Date(2026, 11, 20, 15, 0)
  const readAt = new Date(2026, 11, 20, 14, 14)
  it('is not there while everything is live and sent', () => expect(waitingWords({ link: 'up', items: [], readAt, now })).toBeNull())
  it('says as of when, and what waits', () => {
    expect(waitingWords({ link: 'down', items: [item({}), item({ key: 'b' })], readAt, now })?.text).toBe('Offline · as of 2:14 PM · 2 waiting')
    expect(waitingWords({ link: 'checking', items: [], readAt: new Date(2026, 11, 19, 14, 14), now })?.text).toBe('Connecting · as of Sat 2:14 PM')
    expect(waitingWords({ link: 'up', items: [item({})], readAt, now })?.text).toBe('1 waiting to send')
  })
  it('leads with what needs a person', () => {
    expect(waitingWords({ link: 'down', items: [item({ problem: { kind: 'twin', text: '' } }), item({ key: 'b' })], readAt, now })).toEqual({ text: '1 entry needs you', tone: 'attention' })
  })
})

describe('sent, and no answer heard', () => {
  const sent = item({ tried: true, takes: [{ bag: 3, amount_ml: 60 }] })
  it('the feed is there once, not beside the server’s own row of it', () => {
    const rows = [{ id: 77, start: '2026-12-20T12:00:00Z', amount: 60 }, { id: 78, start: '2026-12-20T12:00:00Z', amount: 90 }]
    expect(withWaiting(rows, [sent], 1, 'feedings', day).map((r) => r.id)).toEqual([78, -5])
    expect(withWaiting(rows, [item({})], 1, 'feedings', day).map((r) => r.id)).toEqual([77, 78, -5]) // never sent: another feed
  })
  it('its milk has left the bag once', () => {
    const use = { id: 1, bag: 3, feeding_id: 77, amount_ml: 60, kind: 'bottle' as const, at: '2026-12-20T12:01:05Z', by_user: null }
    const [b] = stashWithWaiting([bag({ remaining_ml: 40, uses: [use] })], [sent], 1, windows)
    expect(b).toMatchObject({ remaining_ml: 40, status: 'stored' })
    expect(b.uses).toHaveLength(1)
  })
  it('its bag is in the stash once', () => {
    const pump = item({ kind: 'pumping', tried: true, bag: { pumped_at: '2026-12-20T06:00:00Z', volume_ml: 100, location: 'fridge' } })
    expect(stashWithWaiting([bag({ pumping_id: 9 })], [pump], 1, windows)).toHaveLength(1)
  })
})
