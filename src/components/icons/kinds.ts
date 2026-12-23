import type { ReactNode, SVGProps } from 'react'
import type { EventKind } from '../../lib/api/types'
import { BathIcon, BottleTiltIcon, BowlIcon, DiaperIcon, MilestoneIcon, NoteIcon, NursingIcon, PillIcon, PottyIcon, PumpIcon, RulerIcon, SleepZIcon, StopwatchIcon, ThermoIcon, TummyIcon } from '.'

/** The large drawing a kind of entry carries on its Home tile and across the top of the sheet the tile opens. */
export const KIND_MARK: Record<EventKind, (p: SVGProps<SVGSVGElement>) => ReactNode> = {
  contractions: StopwatchIcon,
  sleep: SleepZIcon,
  nursing: NursingIcon,
  feeding: NursingIcon,
  bottle: BottleTiltIcon,
  solids: BowlIcon,
  diaper: DiaperIcon,
  potty: PottyIcon,
  pumping: PumpIcon,
  milestones: MilestoneIcon,
  medicine: PillIcon,
  activity: BathIcon,
  tummy: TummyIcon,
  growth: RulerIcon,
  temperature: ThermoIcon,
  note: NoteIcon,
}
