import { differenceInCalendarDays, format } from 'date-fns'
import type { PlayArea } from '../../lib/play'
import type { Tone } from '../../lib/tone'

export const toneOfArea = (area: PlayArea): Tone => `play-${area}`

/** "Today", "Yesterday", else the weekday: the shelf only goes back a week. */
export function dayWord(at: Date, now: Date): string {
  const days = differenceInCalendarDays(now, at)
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : format(at, 'EEE')
}
