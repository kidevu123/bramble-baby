import { Button } from '../../components/ui/Button'
import { Sheet } from '../../components/ui/Sheet'
import { useChildSettings } from '../../hooks/useChildSettings'
import type { Child } from '../../lib/api/types'
import { clock12 } from '../reports/format'

/** Settings › Day and night: when the child's day starts and ends, with the day drawn on a track. Each time saves as it is picked. */
export function DayNightSheet({ open, child, onClose }: { open: boolean; child: Child; onClose: () => void }) {
  const { settings, update } = useChildSettings(child.id)
  const toMin = (t: string) => Number(t.split(':')[0]) * 60 + Number(t.split(':')[1] ?? 0)
  const startMin = toMin(settings.dayStart)
  const endMin = toMin(settings.dayEnd)
  const left = ((startMin - 6 * 60) / (16 * 60)) * 100
  const width = ((endMin - startMin) / (16 * 60)) * 100
  return (
    <Sheet
      open={open}
      title="Day and night"
      onClose={onClose}
      footer={
        <Button size="lg" block onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="stack">
        <p className="small muted">A sleep that starts between these times is a nap; any other is night sleep. History’s day starts here too, unless it is set to midnight there.</p>
        <div className="dn-row">
          <label className="dn-box">
            <span className="dn-value">{clock12(settings.dayStart)}</span>
            <span className="dn-label">START</span>
            <input type="time" value={settings.dayStart} onChange={(e) => e.target.value && update({ dayStart: e.target.value })} aria-label="Day start" />
          </label>
          <span className="dn-arrow">→</span>
          <label className="dn-box">
            <span className="dn-value">{clock12(settings.dayEnd)}</span>
            <span className="dn-label">END</span>
            <input type="time" value={settings.dayEnd} onChange={(e) => e.target.value && update({ dayEnd: e.target.value })} aria-label="Day end" />
          </label>
        </div>
        <div className="dn-track">
          <div className="dn-fill" style={{ left: `${Math.max(0, left)}%`, width: `${Math.max(4, Math.min(100 - Math.max(0, left), width))}%` }}>
            ☀ Day Sleep
          </div>
        </div>
        <div className="dn-scale">
          {['6AM', '8AM', '10AM', '12PM', '2PM', '4PM', '6PM', '8PM', '10PM'].map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
      </div>
    </Sheet>
  )
}
