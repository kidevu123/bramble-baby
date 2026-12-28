import { Button } from '../../components/ui/Button'
import { FieldGroup, PillChoice } from '../../components/ui/Field'
import { Sheet } from '../../components/ui/Sheet'
import { Toggle } from '../../components/ui/Toggle'
import { useChildSettings } from '../../hooks/useChildSettings'
import type { Child } from '../../lib/api/types'
import { ageBasis, judgedMonths } from '../../lib/preterm'
import { formatDurationShort } from '../../lib/time'
import { ageWakeWindow } from '../../lib/nap-window'
import { ageStageLabel } from '../../lib/schedule'
import { NotificationStatus } from '../notifications/NotificationStatus'
import '../home/customize.css'

/** Settings › Nap window: whether it leads Home at all (with its alerts and their lead time), wake-window nudge, naps override. */
export function NapSettingsSheet({ open, child, onClose }: { open: boolean; child: Child; onClose: () => void }) {
  const { settings, update } = useChildSettings(child.id)
  const ss = settings.napWindow
  const set = (patch: Partial<typeof ss>) => update((latest) => ({ napWindow: { ...ss, ...latest.napWindow, ...patch } }))
  const months = judgedMonths(ageBasis(child, settings)) // corrected age for a baby born early
  const age = ageWakeWindow(months)
  return (
    <Sheet
      open={open}
      title="Nap window"
      onClose={onClose}
      footer={
        <Button size="lg" block onClick={onClose}>
          Done
        </Button>
      }
    >
      {/* The one switch: off (the default), Home starts with the tiles and no nap alert goes out. A family whose goal
          is sleep turns it on; the nap window page is on the child's page either way. */}
      <div className="customize-row" style={{ borderBottom: 0 }}>
        <span>
          <span className="strong">Nap window on Home</span>
          <span className="small muted" style={{ display: 'block' }}>
            {ss.onHome ? 'The next nap leads Home, with its alerts below.' : 'Off: Home starts with the tiles and no nap alerts go out. The nap window is still in Settings, Profile & growth.'}
          </span>
        </span>
        <Toggle checked={ss.onHome} onChange={(v) => set({ onHome: v })} label="Nap window on Home" />
      </div>
      {ss.onHome ? (
        <>
          <NotificationStatus child={child.id} />
          <div className="customize-row" style={{ borderBottom: 0 }}>
            <span>
              <span className="strong">Nap window alerts</span>
              <span className="small muted" style={{ display: 'block' }}>
                Notify before and at the predicted nap time
              </span>
            </span>
            <Toggle checked={ss.notify} onChange={(v) => set({ notify: v })} label="Nap window alerts" />
          </div>
        </>
      ) : null}
      {/* Five choices per row, one row each: no orphan chip on a second line. */}
      <div className="stack ss-pills">
      {ss.onHome ? (
      <FieldGroup title="Heads-up before the nap window">
        <PillChoice value={String(ss.leadMinutes) as '5' | '10' | '15' | '20' | '30'} onChange={(v) => set({ leadMinutes: Number(v) })} options={[{ value: '5', label: '5 min' }, { value: '10', label: '10 min' }, { value: '15', label: '15 min' }, { value: '20', label: '20 min' }, { value: '30', label: '30 min' }]} />
      </FieldGroup>
      ) : null}
      <FieldGroup title="Wake window nudge" hint={`Typical for ${ageStageLabel(months)}: ${formatDurationShort(age.minMinutes * 60)} – ${formatDurationShort(age.maxMinutes * 60)}. Shift the prediction if ${child.first_name} runs shorter or longer.`}>
        <PillChoice value={String(ss.wakeWindowAdjustMinutes) as '-30' | '-15' | '0' | '15' | '30'} onChange={(v) => set({ wakeWindowAdjustMinutes: Number(v) })} options={[{ value: '-30', label: '−30m' }, { value: '-15', label: '−15m' }, { value: '0', label: 'Auto' }, { value: '15', label: '+15m' }, { value: '30', label: '+30m' }]} />
      </FieldGroup>
      <FieldGroup title="Naps per day" hint="Used by the Schedule Creator. Auto follows age.">
        <PillChoice value={ss.napsPerDayOverride === null ? 'auto' : String(ss.napsPerDayOverride)} onChange={(v) => set({ napsPerDayOverride: v === 'auto' ? null : Number(v) })} options={[{ value: 'auto', label: `Auto (${age.napsPerDay})` }, { value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }, { value: '4', label: '4' }]} />
      </FieldGroup>
      </div>
    </Sheet>
  )
}
