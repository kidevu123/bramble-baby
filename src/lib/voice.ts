import type { VoiceStatus } from './api/companion'
import type { IntegrationState } from './integrations'
import { formatAgo } from './time'

/**
 * Logging by voice (server/voice.py): an assistant in the house, such as Home Assistant with an Echo as its ears, is given one
 * address and may then log a bottle or a diaper, take the last one back, and say when the last ones were.
 */

/** The `caregiver:` tag on what was said to a speaker, which does not know who was talking. The timeline shows "Voice". */
export const VOICE_CAREGIVER = 'voice'

export function voiceState(status: VoiceStatus | undefined): IntegrationState {
  if (!status) return 'loading'
  if (!status.on) return 'off'
  return status.problem ? 'attention' : 'on'
}

export function voiceRowSummary(status: VoiceStatus | undefined): string {
  if (!status) return 'Log by voice, with an Echo or another speaker'
  if (!status.on) return 'Off · log by voice, with an Echo or another speaker'
  if (status.problem) return 'Needs switching on again'
  return heard(status)
}

/** "Last heard 5m ago", or that nothing has been said yet. */
export function heard(status: VoiceStatus): string {
  if (!status.heardAt) return 'On · nothing heard yet'
  const ago = formatAgo(new Date(status.heardAt))
  return `Last heard ${ago}`
}

/** What is pasted into the assistant: this Bramble's address, with the key that signs it in. */
export const voiceAddress = (origin: string, companion: string, status: VoiceStatus) => (status.path ? `${origin}${companion}${status.path}` : '')
