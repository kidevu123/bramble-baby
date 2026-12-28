import type { LinkedCalendar } from './api/companion'
import { listed, type IntegrationState } from './integrations'
import { formatAgo } from './time'

export function calendarsState(calendars: LinkedCalendar[] | undefined): IntegrationState {
  if (!calendars) return 'loading'
  if (!calendars.length) return 'off'
  return calendars.some((c) => c.attention) ? 'attention' : 'on'
}

/** The line of its row in Integrations. */
export function calendarsRowSummary(calendars: LinkedCalendar[] | undefined): string {
  if (!calendars) return 'Checking…'
  if (!calendars.length) return 'Google, iPhone or Outlook'
  const stuck = calendars.filter((c) => c.attention)
  return stuck.length ? `${listed(stuck.map((c) => c.name))}: copy the link again` : listed(calendars.map((c) => c.name))
}

/** Under a calendar's name: what is wrong with it, else when it was last read. */
export const calendarLine = (c: LinkedCalendar, now: Date): string => c.problem ?? (c.readAt ? `Read ${formatAgo(c.readAt, now)}` : 'Not read yet')
