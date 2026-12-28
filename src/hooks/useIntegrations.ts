import { hatchRowSummary, hatchState } from '../lib/hatch'
import type { IntegrationItem } from '../lib/integrations'
import { calendarsRowSummary, calendarsState } from '../lib/linked-calendars'
import { voiceRowSummary, voiceState } from '../lib/voice'
import { useHatch } from './useHatch'
import { useLinkedCalendars } from './useLinkedCalendars'
import { useVoice } from './useVoice'

export type IntegrationId = 'hatch' | 'calendars' | 'voice'

/**
 * Every device and account Bramble can read from, and the voice assistant that can log here, in the order the list shows them, each with its own
 * line and where it stands. The Settings page sums them up in one row; Settings › Integrations lists them.
 * A new integration is added here and gets its sheet in IntegrationsSheet.
 */
export function useIntegrations(): IntegrationItem<IntegrationId>[] {
  const hatch = useHatch(false)
  const { calendars } = useLinkedCalendars(false)
  const voice = useVoice(false)
  return [
    { id: 'hatch', title: 'Hatch scale', value: hatchRowSummary(hatch.status), state: hatchState(hatch.status) },
    { id: 'calendars', title: 'Calendar', value: calendarsRowSummary(calendars), state: calendarsState(calendars) },
    { id: 'voice', title: 'Voice', value: voiceRowSummary(voice.status), state: voiceState(voice.status) },
  ]
}
