import { useState, type ReactNode } from 'react'
import { CalendarIcon, MicIcon, ScaleIcon } from '../../components/icons'
import { Sheet } from '../../components/ui/Sheet'
import type { IntegrationId } from '../../hooks/useIntegrations'
import type { IntegrationItem } from '../../lib/integrations'
import { CalendarsSheet } from './CalendarsSheet'
import { HatchSheet } from './HatchSheet'
import { SettingsRow } from './SettingsRow'
import { VoiceSheet } from './VoiceSheet'

const ICONS: Record<IntegrationId, ReactNode> = {
  hatch: <ScaleIcon />,
  calendars: <CalendarIcon />,
  voice: <MicIcon />,
}

/**
 * Settings › Integrations: the devices and accounts Bramble reads from, one row each with where it stands.
 * A row opens that integration's own sheet on top of this one, so closing it comes back to the list.
 */
export function IntegrationsSheet({ open, items, onClose }: { open: boolean; items: IntegrationItem<IntegrationId>[]; onClose: () => void }) {
  const [shown, setShown] = useState<IntegrationId | null>(null)
  const back = () => setShown(null)
  return (
    <Sheet open={open} title="Integrations" onClose={onClose}>
      <div className="stack">
        <p className="small muted">Devices, accounts and calendars Bramble reads from, each set up once, and the speaker you can log with.</p>
        <div className="settings-list card">
          {items.map((item) => (
            <SettingsRow key={item.id} icon={ICONS[item.id]} title={item.title} value={item.value} attention={item.state === 'attention'} onClick={() => setShown(item.id)} />
          ))}
        </div>
        <HatchSheet open={shown === 'hatch'} onClose={back} />
        <CalendarsSheet open={shown === 'calendars'} onClose={back} />
        <VoiceSheet open={shown === 'voice'} onClose={back} />
      </div>
    </Sheet>
  )
}
