import { describe, expect, it } from 'vitest'
import { stoppableKind, stoppableName, timerStoppedAt } from './timer-stop'
import { timerKind } from './useTimerActions'

describe('a stopped timer', () => {
  const at = new Date('2026-12-29T15:38:00Z')
  it('keeps its finish in its name, whatever it timed', () => {
    for (const kind of ['pumping', 'sleep', 'tummy'] as const) {
      const name = stoppableName(kind, at)
      expect(timerStoppedAt(name)).toEqual(at)
      expect(timerKind(name)).toBe(kind)
      expect(stoppableName(kind, null)).toBe(kind)
      expect(timerStoppedAt(kind)).toBeNull()
    }
  })
  it('reads nothing into other names', () => {
    for (const name of ['nursing:L=60;R=0;A=-;S=-', 'pumping:stopped=soon', 'sleepy', '', null]) expect(timerStoppedAt(name)).toBeNull()
    expect([timerKind('nursing:L=60;R=0;A=-;S=-'), timerKind('sleepy'), timerKind(null)]).toEqual(['nursing', 'other', 'other'])
    expect(stoppableKind('nursing:L=1')).toBeNull()
  })
})
