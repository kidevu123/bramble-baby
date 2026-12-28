import { describe, expect, it } from 'vitest'
import type { Reminder } from './api/companion'
import { clearQuestion, groupReminders, plannedRows, skipItems, splitUpcoming } from './inbox'

let id = 0
const rem = (title: string, at: string, tag: string, over: Partial<Reminder> = {}): Reminder => ({ id: ++id, child: 1, at, title, body: '', tag, sent: false, ...over })

describe('the Inbox groups milk reminders that fall together', () => {
  it('four premade bottles made together are one row for "expiring soon" and one for "expired"', () => {
    // The owner's Inbox (2026-11-11): bottles 2 to 5, each with two reminders, among a nap alert and a diaper check.
    const rows = groupReminders([
      rem('Nap window now · 12:47 AM', '2026-11-11T05:47:00Z', 'nap:now'),
      rem('No wet diaper in 7 h', '2026-11-11T10:02:00Z', 'nudge:diaper'),
      ...[2, 3, 4, 5].map((n) => rem(`Milk expiring soon · 71 mL (2.4 oz) (premade bottle ${n})`, '2026-11-11T14:16:00Z', `milk:${n}`)),
      ...[2, 3, 4, 5].map((n) => rem(`Milk expired · 71 mL (2.4 oz) (premade bottle ${n})`, '2026-11-12T02:16:00Z', `milk:${n}`)),
    ])
    expect(rows.map((r) => [r.title, r.detail, r.count])).toEqual([
      ['Nap window now · 12:47 AM', null, 1],
      ['No wet diaper in 7 h', null, 1],
      ['Milk expiring soon · 4 premade bottles', 'Bottles 2, 3, 4 and 5 · 71 mL (2.4 oz) each', 4],
      ['Milk expired · 4 premade bottles', 'Bottles 2, 3, 4 and 5 · 71 mL (2.4 oz) each', 4],
    ])
    expect(rows[2].first.tag).toBe('milk:2')
  })

  it('only what falls within ten minutes of each other, of one kind, for one child, sent or not', () => {
    const a = rem('Milk expiring soon · 60 mL (2.0 oz) (J23PFX)', '2026-11-11T14:00:00Z', 'milk:1')
    const rows = groupReminders([
      a,
      rem('Milk expiring soon · 90 mL (3.0 oz) (K7WQ2M)', '2026-11-11T14:08:00Z', 'milk:2'),
      rem('Milk expiring soon · 80 mL (2.7 oz) (premade bottle 1)', '2026-11-11T14:09:00Z', 'milk:3'),
      rem('Milk expiring soon · 50 mL (1.7 oz) (ABC234)', '2026-11-11T15:30:00Z', 'milk:4'), // an hour and a half later
      rem('Milk expiring soon · 50 mL (1.7 oz) (XYZ789)', '2026-11-11T14:05:00Z', 'milk:5', { child: 2 }), // another child
      rem('Milk expiring soon · 50 mL (1.7 oz) (QRS456)', '2026-11-11T14:05:00Z', 'milk:6', { sent: true }), // already sent
    ])
    expect(rows.map((r) => [r.title, r.detail])).toEqual([
      ['Milk expiring soon · 3 containers', 'J23PFX, K7WQ2M and bottle 1'],
      ['Milk expiring soon · 50 mL (1.7 oz) (ABC234)', null],
      ['Milk expiring soon · 50 mL (1.7 oz) (XYZ789)', null],
      ['Milk expiring soon · 50 mL (1.7 oz) (QRS456)', null],
    ])
    // Two bags alone are "bags"; a reminder that only looks like milk (a hand-made one) is left alone.
    expect(groupReminders([rem('Milk expired · 60 mL (2.0 oz) (J23PFX)', a.at, 'milk:1'), rem('Milk expired · 30 mL (1.0 oz) (ABC234)', a.at, 'milk:2')])[0].title).toBe('Milk expired · 2 bags')
    expect(groupReminders([rem('Milk expired · 60 mL (2.0 oz) (J23PFX)', a.at, 'reminder:bottle'), rem('Milk expired · 30 mL (1.0 oz) (ABC234)', a.at, 'reminder:bottle')])).toHaveLength(2)
    expect(groupReminders([])).toEqual([])
  })
})

describe('what is planned is said as what is ahead, never as if it had happened', () => {
  // Local clock times, so the words are the same in any zone.
  const now = new Date(2026, 11, 23, 9, 0)
  const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi).toISOString()
  const freezer = rem('Milk expiring soon · 80 mL (2.7 oz) (QQ7L8U)', at(2027, 4, 1, 9, 41), 'milk:20')
  const all = [
    rem('Milk expired · 80 mL (2.7 oz) (QQ7L8U)', at(2027, 4, 8, 9, 41), 'milk:20'),
    freezer,
    rem('Milk expiring soon · 57 mL (1.9 oz) (WXMBJM)', at(2026, 12, 23, 19, 45), 'milk:7'),
    rem('Milk expired · 57 mL (1.9 oz) (WXMBJM)', at(2026, 12, 24, 7, 45), 'milk:7'),
    ...[3, 4, 5].flatMap((n) => [
      rem(`Milk expiring soon · 71 mL (2.4 oz) (premade bottle ${n})`, at(2026, 12, 23, 14, 16), `milk:${n}`),
      rem(`Milk expired · 71 mL (2.4 oz) (premade bottle ${n})`, at(2026, 12, 24, 2, 16), `milk:${n}`),
    ]),
    rem('Fridge the milk by 1:10 PM · 60 mL (2.0 oz) (K7WQ2M)', at(2026, 12, 23, 12, 10), 'milk:8'),
    rem('Milk out too long · 60 mL (2.0 oz) (K7WQ2M)', at(2026, 12, 23, 13, 10), 'milk:8'),
    rem('No wet diaper in 7 h', at(2026, 12, 23, 11), 'nudge:diaper'),
    rem('Oscar is 9 weeks old', at(2026, 12, 26, 9), 'nudge:guide'),
  ]
  const rows = plannedRows(all, now)
  const { soon, later, milkNote } = splitUpcoming(rows, now)

  it('a container of milk is one row with the moment to use it by and its reminders under it', () => {
    expect(soon.map((r) => [r.title, r.detail, r.when])).toEqual([
      ['Wet diaper check', 'Only sent if none is logged by then', 'Today, 11:00 AM'],
      ['Fridge the milk by 1:10 PM', 'Bag K7WQ2M · 60 mL (2.0 oz)', 'Reminders 12:10 PM and 1:10 PM today'],
      ['Use milk by 2:16 AM tomorrow', 'Premade bottles 3, 4 and 5 · 71 mL (2.4 oz) each', 'Reminders 2:16 PM today and 2:16 AM tomorrow'],
      ['Use milk by 7:45 AM tomorrow', 'Bag WXMBJM · 57 mL (1.9 oz)', 'Reminders 7:45 PM today and 7:45 AM tomorrow'],
    ])
    expect(rows.some((r) => /expired|expiring|too long/.test(r.title))).toBe(false)
  })

  it('a check that has not run yet does not read as an alarm', () => {
    const rows = plannedRows([rem('No wet diaper in 6 h', at(2026, 12, 23, 14), 'nudge:diaper'), rem('Ada usually eats about now', at(2026, 12, 23, 15), 'nudge:feed'), rem('Nap window now · 4:00 PM', at(2026, 12, 23, 16), 'nap:now')], now)
    expect(rows.map((r) => [r.title, r.detail, r.when])).toEqual([
      ['Wet diaper check', 'Only sent if none is logged by then', 'Today, 2:00 PM'],
      ['Next feed due', null, 'Today, 3:00 PM'],
      ['Nap window · 4:00 PM', null, 'Today, 4:00 PM'],
    ])
  })

  it('names what shares a deadline by kind', () => {
    const t = at(2026, 12, 23, 14)
    const [row] = plannedRows([rem('Milk expiring soon · 200 mL (6.8 oz) (batch 7ENFFH)', t, 'milk:30'), ...[1, 2].map((n) => rem(`Milk expiring soon · 71 mL (2.4 oz) (premade bottle ${n})`, t, `milk:${30 + n}`))], now)
    expect(row.detail).toBe('Batch 7ENFFH and premade bottles 1 and 2')
  })

  it('milk that keeps longer is one line, not a row a bag; anything else later is a tap away', () => {
    expect(later.map((r) => r.title)).toEqual(['Oscar is 9 weeks old'])
    expect(milkNote).toBe('One bag or bottle keeps longer; the next milk reminder is on Apr 1, 2027. Every date is on the Stash tab.')
    expect(splitUpcoming(plannedRows(all.slice(2), now), now).milkNote).toBe('')
  })

  it('with only the last reminder left the row still says when, and with only the first it does not guess', () => {
    expect(plannedRows([all[3]], now)[0]).toMatchObject({ title: 'Use milk by 7:45 AM tomorrow', when: 'Reminder 7:45 AM tomorrow' })
    expect(plannedRows([freezer], now)[0].title).toBe('Milk to use soon')
  })

  it('removing a row removes every reminder of every container in it, by id and by tag and moment', () => {
    expect(skipItems([soon[2]]).map((i) => i.tag).sort()).toEqual(['milk:3', 'milk:3', 'milk:4', 'milk:4', 'milk:5', 'milk:5'])
    expect(skipItems([soon[0]])[0]).toEqual({ id: soon[0].first.id, tag: 'nudge:diaper', at: soon[0].first.at })
  })

  it('Clear counts the rows on the list and says where the milk dates stay', () => {
    expect(clearQuestion(soon)).toBe('Take these 4 off the list? Their notifications will not be sent. The Stash tab still shows when milk runs out. New ones are planned as usual.')
    expect(clearQuestion([soon[0]])).toBe('Take this one off the list? Its notification will not be sent. New ones are planned as usual.')
  })

  it('a reminder of the calendar keeps the event and its hour, and says when it goes out', () => {
    const [row] = plannedRows([rem('Doctor · 2:30 PM', new Date(2026, 11, 28, 13, 30).toISOString(), 'calendar:e1')], new Date(2026, 11, 28, 9, 0))
    expect([row.title, row.when]).toEqual(['Doctor · 2:30 PM', 'Reminder 1:30 PM today'])
  })
})
