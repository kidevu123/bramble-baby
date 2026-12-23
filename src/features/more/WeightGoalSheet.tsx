import { format } from 'date-fns'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { TextField } from '../../components/ui/Field'
import { Sheet } from '../../components/ui/Sheet'
import { useChildSettings } from '../../hooks/useChildSettings'
import type { Child } from '../../lib/api/types'

/**
 * Settings › Weight gain goal: the pediatrician's grams a day and the day they gave it. History › Trends › Growth
 * and the pediatrician report measure the gain since that day against it; weeks before it (the NICU, the regain of
 * birth weight) do not count. No goal means the age-typical range is used.
 */
export function WeightGoalSheet({ open, child, onClose }: { open: boolean; child: Child; onClose: () => void }) {
  const { settings, update } = useChildSettings(child.id)
  return (
    <Sheet open={open} title="Weight gain goal" onClose={onClose}>
      <WeightGoalEditor
        key={`${settings.weightGoalGPerDay}|${settings.weightGoalSince}`}
        goal={settings.weightGoalGPerDay ?? null}
        since={settings.weightGoalSince ?? null}
        onSave={(changes) => {
          update(changes)
          onClose()
        }}
      />
    </Sheet>
  )
}

interface GoalChange {
  weightGoalGPerDay: number | null
  weightGoalSince: string | null
}

function WeightGoalEditor({ goal, since, onSave }: { goal: number | null; since: string | null; onSave: (changes: GoalChange) => void }) {
  const today = format(new Date(), 'yyyy-MM-dd')
  const [text, setText] = useState(goal === null ? '' : String(goal))
  // A goal typed for the first time starts today, and says so; a goal that never had a day keeps saying it has none.
  const [day, setDay] = useState(since ?? (goal === null ? today : ''))
  const [touched, setTouched] = useState(false)
  const n = text.trim() === '' ? null : Number(text)
  const problem = n !== null && !(n >= 1 && n <= 200) ? 'A goal is between 1 and 200 grams a day.' : n !== null && day > today ? 'The day cannot be in the future.' : null
  return (
    <div className="stack" data-testid="weight-goal">
      <TextField label="Grams a day" type="number" inputMode="numeric" min={1} max={200} step={1} value={text} placeholder="e.g. 20" hint="What the pediatrician asked for. Empty: the typical range for the age." onChange={(e) => { setTouched(true); setText(e.target.value) }} />
      {n !== null ? <TextField label="Since" type="date" max={today} value={day} hint="The day they gave it. Weighings before it are not held to the goal." onChange={(e) => { setTouched(true); setDay(e.target.value) }} /> : null}
      {problem ? <p className="small text-health">{problem}</p> : null}
      <Button size="lg" block disabled={!touched || problem !== null} onClick={() => onSave({ weightGoalGPerDay: n === null ? null : Math.round(n), weightGoalSince: n === null ? null : day || null })}>
        Save
      </Button>
    </div>
  )
}
