import { format, isSameDay } from 'date-fns'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon } from '../../components/icons'
import { KIND_MARK } from '../../components/icons/kinds'
import { Segmented } from '../../components/ui/Segmented'
import { useChildren } from '../../hooks/useChildren'
import { useChildSettings } from '../../hooks/useChildSettings'
import { rangeDays, useChildEvents } from '../../hooks/useEvents'
import { useDayTurn } from '../../hooks/useDayTurn'
import { useNow } from '../../hooks/useNow'
import { usePrefs } from '../../hooks/usePrefs'
import { describeDiaper, isPotty, latestOf } from '../../lib/events'
import { formatAgo, hhmmToHours } from '../../lib/time'
import { toneOf } from '../../lib/tone'
import { formatVolume } from '../../lib/units'
import { CalendarBoard } from './CalendarBoard'
import { turned, VIEWS, type View } from './views'

const IDLE_MS = 3 * 60_000

/**
 * The calendar on a tablet that stands in the kitchen: the clock, how the baby's day stands, today's list, and the week.
 * The screen stays on, dims through the night, and comes back to today by itself when nobody has touched it for a while.
 */
export function WallPage() {
  const { child } = useChildren()
  const { settings } = useChildSettings(child?.id ?? null)
  const now = useNow(5_000)
  const navigate = useNavigate()
  const [view, setView] = useState<View>('week')
  const [date, setDate] = useState(() => new Date())
  useDayTurn(now, setDate)
  const [touched, setTouched] = useState(() => Date.now())
  const awake = useScreenAwake()

  useEffect(() => {
    const on = () => setTouched(Date.now())
    window.addEventListener('pointerdown', on)
    return () => window.removeEventListener('pointerdown', on)
  }, [])
  const idle = now.getTime() - touched > IDLE_MS
  useEffect(() => {
    if (!idle) return
    setView('week')
    setDate(new Date())
  }, [idle])

  if (!child) return null
  const hour = now.getHours() + now.getMinutes() / 60
  const night = hour < hhmmToHours(settings.dayStart, 7) || hour >= hhmmToHours(settings.dayEnd, 19) + 2
  return (
    <div className={night && idle ? 'wall is-night' : 'wall'}>
      <CalendarBoard
        wide
        view={view}
        date={date}
        now={now}
        onDate={(d, v) => {
          setDate(d)
          if (v) setView(v)
        }}
        side={
          <>
            <div className="wall-head">
            <div className="wall-clock">
              <time className="wall-time">
                {format(now, 'h:mm')}
                <span>{format(now, 'a')}</span>
              </time>
              <span className="wall-date">{format(now, 'EEEE, MMMM d')}</span>
            </div>
            <BabyNow child={child.id} name={child.first_name} now={now} />
            {awake === false ? <p className="xs muted">This tablet lets its screen turn off: set Auto-Lock to Never in its Settings, Display &amp; Brightness.</p> : null}
            </div>
          </>
        }
        bar={
          <div className="cal-bar">
            <h1 className="wall-month">{format(date, 'MMMM yyyy')}</h1>
            {isSameDay(date, now) ? null : (
              <button type="button" className="cal-today" onClick={() => setDate(new Date())}>
                Today
              </button>
            )}
            <button type="button" className="cal-turn" onClick={() => setDate(turned(view, date, -1))} aria-label={`The ${view} before`}>
              <ChevronLeftIcon />
            </button>
            <button type="button" className="cal-turn" onClick={() => setDate(turned(view, date, 1))} aria-label={`The ${view} after`}>
              <ChevronRightIcon />
            </button>
            <Segmented label="View" value={view} onChange={setView} options={VIEWS} />
            <button type="button" className="cal-turn" onClick={() => navigate('/calendar', { replace: true })} aria-label="Leave the wall">
              <CloseIcon />
            </button>
          </div>
        }
      />
    </div>
  )
}

/** The three things everyone in the house asks: when she last ate, and was changed, and pumped. */
function BabyNow({ child, name, now }: { child: number; name: string; now: Date }) {
  const { prefs } = usePrefs()
  const today = now.toDateString()
  const range = useMemo(() => rangeDays(14, now), [today]) // eslint-disable-line react-hooks/exhaustive-deps -- the days, not the clock
  const events = useChildEvents(child, range)
  const feed = latestOf(events.feedings.filter((f) => f.type !== 'solid food'), (f) => f.start)
  const diaper = latestOf(events.changes.filter((c) => !isPotty(c)), (c) => c.time)
  const pump = latestOf(events.pumping, (p) => p.start)
  const rows = [
    feed && { kind: feed.method === 'bottle' ? ('bottle' as const) : ('nursing' as const), text: formatAgo(feed.start, now), sub: feed.method === 'bottle' ? (feed.amount ? formatVolume(feed.amount, prefs.units.volume) : 'Bottle') : 'Nursing' },
    diaper && { kind: 'diaper' as const, text: formatAgo(diaper.time, now), sub: describeDiaper(diaper) },
    pump && { kind: 'pumping' as const, text: formatAgo(pump.start, now), sub: pump.amount ? formatVolume(pump.amount, prefs.units.volume) : 'Pumped' },
  ].filter((r) => !!r)
  if (!rows.length) return null
  return (
    <ul className="wall-baby" aria-label={`${name} now`}>
      {rows.map((r) => {
        const Mark = KIND_MARK[r.kind]
        return (
          <li key={r.kind} data-tone={toneOf(r.kind)}>
            <Mark aria-hidden />
            <span className="wall-baby-ago">{r.text}</span>
            <span className="wall-baby-sub">{r.sub}</span>
          </li>
        )
      })}
    </ul>
  )
}

/** Keeps the screen on while the wall shows. false when this device will not let a web app do that. */
function useScreenAwake(): boolean | null {
  const [ok, setOk] = useState<boolean | null>(null)
  const lock = useRef<WakeLockSentinel | null>(null)
  useEffect(() => {
    let gone = false
    const ask = () => {
      if (document.hidden) return
      if (!('wakeLock' in navigator)) return setOk(false)
      navigator.wakeLock.request('screen').then(
        (l) => {
          if (gone) return void l.release()
          lock.current = l
          setOk(true)
        },
        () => setOk(false),
      )
    }
    ask()
    // The lock is given up whenever the app is left; it is asked for again on the way back, and after a tap (some want one first).
    document.addEventListener('visibilitychange', ask)
    const onTap = () => {
      if (!lock.current || lock.current.released) ask()
    }
    window.addEventListener('pointerup', onTap)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', ask)
      window.removeEventListener('pointerup', onTap)
      void lock.current?.release()
    }
  }, [])
  return ok
}
