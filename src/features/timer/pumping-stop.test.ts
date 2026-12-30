import { describe, expect, it } from 'vitest'
import { pumpingStoppedAt, pumpingTimerName } from './pumping-stop'
import { timerKind } from './useTimerActions'

describe('a stopped pumping timer', () => {
  it('keeps its finish in the name, and stays a pumping timer', () => {
    const at = new Date('2026-12-30T14:32:05.000Z')
    expect(pumpingStoppedAt(pumpingTimerName(at))).toEqual(at)
    expect(timerKind(pumpingTimerName(at))).toBe('pumping')
    expect(pumpingTimerName(at).length).toBeLessThan(255) // Baby Buddy's limit
  })
  it('runs when it has no finish, or one that cannot be read', () => {
    expect(pumpingTimerName(null)).toBe('pumping')
    for (const name of ['pumping', 'pumping:stopped=soon', 'sleep', null]) expect(pumpingStoppedAt(name)).toBeNull()
  })
})
