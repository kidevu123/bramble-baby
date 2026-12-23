import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { FieldGroup, PillChoice, TextField } from '../../components/ui/Field'
import { Sheet } from '../../components/ui/Sheet'
import { useChildSettings } from '../../hooks/useChildSettings'
import type { Child } from '../../lib/api/types'
import { ageBasis, judgedMonths } from '../../lib/preterm'
import { ageWakeWindow } from '../../lib/nap-window'
import { buildSchedule, ageStageLabel } from '../../lib/schedule'
import { clock12 } from '../reports/format'
import '../plans/plans.css'
import './child.css'

/** The Schedule Creator: a suggested day from wake time, wake windows and nap count. */
export function ScheduleCreatorSheet({ open, child, onClose }: { open: boolean; child: Child; onClose: () => void }) {
  const { settings } = useChildSettings(child.id)
  const months = judgedMonths(ageBasis(child, settings)) // corrected age for a baby born early
  const [wake, setWake] = useState('07:00')
  // Follows "Naps per day" in Settings › Nap window until a
  // count is picked here for this sample day.
  const [picked, setNaps] = useState<number | 'auto' | null>(null)
  const naps = picked === null ? (settings.napWindow.napsPerDayOverride ?? undefined) : picked === 'auto' ? undefined : picked
  const age = ageWakeWindow(months)
  const items = buildSchedule({ ageMonths: months, wakeTime: wake, napsPerDay: naps, wakeWindowMinutes: Math.round((age.minMinutes + age.maxMinutes) / 2 + settings.napWindow.wakeWindowAdjustMinutes), includeFeeds: months < 6 })
  return (
    <Sheet
      open={open}
      title="Schedule Creator"
      onClose={onClose}
      footer={
        <Button size="lg" block onClick={onClose}>
          Done
        </Button>
      }
    >
      <p className="small muted">A sample day for {child.first_name}, {ageStageLabel(months)}. Adjust wake time and nap count; the nap prediction still adapts live during the day.</p>
      <div className="schedule-controls">
        <TextField label="Wake time" type="time" value={wake} onChange={(e) => setWake(e.target.value)} />
        <FieldGroup title="Naps">
          <PillChoice value={naps === undefined ? 'auto' : String(naps)} onChange={(v) => setNaps(v === 'auto' ? 'auto' : Number(v))} options={[{ value: 'auto', label: 'Auto' }, { value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }, { value: '4', label: '4' }]} />
        </FieldGroup>
      </div>
      <ul className="plan-schedule">
        {items.map((s, i) => (
          <li key={i} className={`plan-slot kind-${s.kind}`}>
            <span className="plan-slot-time">
              {clock12(s.start)}
              {s.end ? ` – ${clock12(s.end)}` : ''}
            </span>
            <span className="grow">
              <span className="strong">{s.label}</span>
              {s.note ? <span className="xs muted" style={{ display: 'block' }}>{s.note}</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}
