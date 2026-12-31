import { Button } from '../../components/ui/Button'
import { Sheet } from '../../components/ui/Sheet'
import { Toggle } from '../../components/ui/Toggle'
import { useChildSettings } from '../../hooks/useChildSettings'
import type { Child } from '../../lib/api/types'
import '../home/customize.css'

export const REPORT_CATEGORIES: { key: string; label: string }[] = [
  { key: 'contractions', label: 'Contractions' },
  { key: 'milestones', label: 'Milestones' },
  { key: 'sleep', label: 'Sleep' },
  { key: 'feeding', label: 'Nursing & Bottle' },
  { key: 'solids', label: 'Solids' },
  { key: 'diaper', label: 'Diapers & Potty' },
  { key: 'pumping', label: 'Pumping' },
  { key: 'activity', label: 'Activities' },
  { key: 'medicine', label: 'Medicine' },
  { key: 'growth', label: 'Growth' },
  { key: 'temperature', label: 'Temperature' },
]

/**
 * History settings: which categories show. The range is not here: Trends'
 * 7D…1Y pills are the one control for it.
 */
export function ReportSettingsSheet({ open, child, onClose }: { open: boolean; child: Child; onClose: () => void }) {
  const { settings, update } = useChildSettings(child.id)
  const filters = settings.reportFilters
  const setFilter = (k: string, v: boolean) => update((latest) => ({ reportFilters: { ...(latest.reportFilters ?? {}), [k]: v } }))
  return (
    <Sheet
      open={open}
      title="History settings"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={() => update({ reportFilters: {} })}>
            Reset
          </Button>
          <Button onClick={onClose}>Apply</Button>
        </>
      }
    >
      <ul className="customize-list">
        {REPORT_CATEGORIES.map((c) => (
          <li key={c.key} className="customize-row">
            <span>{c.label}</span>
            <Toggle checked={filters[c.key] !== false} onChange={(v) => setFilter(c.key, v)} label={`Show ${c.label}`} />
          </li>
        ))}
      </ul>
    </Sheet>
  )
}
