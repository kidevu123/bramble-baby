/**
 * When a timer was stopped, for a timer that is stopped and not saved yet: a pumping one waiting for its volume (the
 * minutes spent pouring and measuring are not pumping), or any whose save was refused (the time spent putting that
 * right is not sleep). The moment lives in the Baby Buddy timer's name, as the nursing sides do (lib/nursing.ts), so
 * every phone sees the same stopped clock until the session is saved.
 */
export type StoppableKind = 'pumping' | 'sleep' | 'tummy'
const NAME = /^(pumping|sleep|tummy)(?::stopped=(.+))?$/

/** What a timer's name says it times; null for a nursing timer or one nobody here made. */
export const stoppableKind = (name: string | null | undefined) => (NAME.exec(name ?? '')?.[1] ?? null) as StoppableKind | null

/** The timer's name with its finish, or running when null. */
export const stoppableName = (kind: StoppableKind, stopped: Date | null) => (stopped ? `${kind}:stopped=${stopped.toISOString()}` : kind)

/** The finish in a timer's name; null while it runs, for another kind of timer or a name nobody can read. */
export function timerStoppedAt(name: string | null | undefined): Date | null {
  const said = NAME.exec(name ?? '')?.[2]
  const at = said ? new Date(said) : null
  return at && !Number.isNaN(at.getTime()) ? at : null
}

/** Baby Buddy keeps nothing longer than a day: a timer forgotten that long needs its real finish. */
export const TIMER_MAX_MS = 24 * 3_600_000
