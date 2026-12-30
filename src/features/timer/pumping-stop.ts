/**
 * When a pumping timer was stopped. The clock stops at the tap, and the volume is typed after it: the minutes spent
 * pouring and measuring are not pumping. The moment lives in the Baby Buddy timer's name, as the nursing sides do
 * (lib/nursing.ts), so every phone sees the same stopped clock until the session is saved.
 */
export const PUMPING_TIMER = 'pumping'
const STOPPED = `${PUMPING_TIMER}:stopped=`

/** The timer's name with its finish, or running when null. */
export const pumpingTimerName = (stopped: Date | null) => (stopped ? `${STOPPED}${stopped.toISOString()}` : PUMPING_TIMER)

/** The finish in a pumping timer's name; null while it runs, for another kind of timer or a name nobody can read. */
export function pumpingStoppedAt(name: string | null | undefined): Date | null {
  if (!name?.startsWith(STOPPED)) return null
  const at = new Date(name.slice(STOPPED.length))
  return Number.isNaN(at.getTime()) ? null : at
}
