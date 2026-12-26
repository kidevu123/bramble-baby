/** One entry as the timeline would show it, from a waiting entry or from a row as the server stores it. */
import { buildTimeline, type AnyEvent, type EventSets, type TimelineItem } from './events'
import { localRow, type EntryKind, type OutboxItem } from './outbox'
import { entryToDisplay, type UnitKind } from './storage-units'
import type { UnitPrefs } from './units'

const SET: Partial<Record<EntryKind, keyof EventSets>> = { sleep: 'sleep', feedings: 'feedings', changes: 'changes', pumping: 'pumping', 'tummy-times': 'tummy', temperature: 'temperature', medication: 'medication', notes: 'notes', activities: 'activities', milestones: 'milestones', contractions: 'contractions' }
const MEASURED = { weight: 'weights', height: 'heights', 'head-circumference': 'heads' } as const
const UNITS: Partial<Record<EntryKind, UnitKind>> = { feedings: 'feeding', pumping: 'pumping', temperature: 'temperature', weight: 'weight', height: 'height', 'head-circumference': 'head' }

export function asTimeline(kind: EntryKind, from: OutboxItem | Record<string, unknown>, storage: UnitPrefs, display: UnitPrefs): TimelineItem | null {
  const stored = 'localId' in from ? localRow(from as OutboxItem) : { notes: '', tags: [], ...from }
  const units = UNITS[kind]
  const row = (units ? entryToDisplay(units, stored, storage, display) : stored) as unknown as AnyEvent
  const events: EventSets = { sleep: [], feedings: [], changes: [], pumping: [], tummy: [], temperature: [], medication: [], notes: [], activities: [], milestones: [], contractions: [], growth: { weights: [], heights: [], heads: [] } }
  const measured = MEASURED[kind as keyof typeof MEASURED]
  if (measured) (events.growth as unknown as Record<string, AnyEvent[]>)[measured] = [row]
  else (events as unknown as Record<string, AnyEvent[]>)[SET[kind]!] = [row]
  return buildTimeline(events, display)[0] ?? null
}
