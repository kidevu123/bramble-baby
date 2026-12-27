import { describe, expect, it } from 'vitest'
import type { VoiceStatus } from './api/companion'
import { withTaggedLogins } from './people'
import { voiceAddress, voiceRowSummary, voiceState } from './voice'

const status = (over: Partial<VoiceStatus> = {}): VoiceStatus => ({ on: true, path: '/assistant/abc', heardAt: null, problem: null, ...over })

describe('logging by voice', () => {
  it('says where it stands', () => {
    expect(voiceState(undefined)).toBe('loading')
    expect(voiceState(status({ on: false, path: null }))).toBe('off')
    expect(voiceState(status())).toBe('on')
    expect(voiceState(status({ problem: 'signed_out' }))).toBe('attention')
    expect(voiceRowSummary(status())).toBe('On · nothing heard yet')
    expect(voiceRowSummary(status({ heardAt: new Date(Date.now() - 5 * 60_000).toISOString() }))).toBe('Last heard 5m ago')
    expect(voiceRowSummary(status({ problem: 'signed_out' }))).toBe('Needs switching on again')
  })
  it('hands out one address with the key in it', () => {
    expect(voiceAddress('https://bramble.test', '/bramble', status())).toBe('https://bramble.test/bramble/assistant/abc')
    expect(voiceAddress('https://bramble.test', '/bramble', status({ on: false, path: null }))).toBe('')
  })
  it('is not offered as a person', () => {
    expect(withTaggedLogins([], ['voice', 'mom']).map((p) => p.username)).toEqual(['mom'])
  })
})
