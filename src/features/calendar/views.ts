import { addDays, addMonths, startOfMonth } from 'date-fns'

export type View = 'day' | 'week' | 'month'

export const VIEWS: { value: View; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
]

/** One page on or back: a day, a week or a month. */
export const turned = (view: View, date: Date, dir: number) => (view === 'day' ? addDays(date, dir) : view === 'week' ? addDays(date, 7 * dir) : addMonths(startOfMonth(date), dir))
