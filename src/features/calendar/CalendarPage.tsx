import { format, isSameDay, isSameMonth, startOfWeek } from 'date-fns'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeftIcon, ChevronRightIcon, ExpandIcon } from '../../components/icons'
import { TopBar } from '../../components/nav/TopBar'
import { Segmented } from '../../components/ui/Segmented'
import { useChildren } from '../../hooks/useChildren'
import { useDayTurn } from '../../hooks/useDayTurn'
import { useNow } from '../../hooks/useNow'
import { CalendarBoard } from './CalendarBoard'
import { turned, VIEWS, type View } from './views'

const KEY = 'bramble.calendar-view'
const savedView = (): View => {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'day' || v === 'month' ? v : 'week'
  } catch {
    return 'week'
  }
}

/** The Calendar tab: the family's days, and stickers to drag onto them. */
export function CalendarPage() {
  const { child } = useChildren()
  const now = useNow(20_000)
  const navigate = useNavigate()
  const [view, setView] = useState<View>(savedView)
  const [date, setDate] = useState(() => new Date())
  useDayTurn(now, setDate)
  const go = (d: Date, v?: View) => {
    setDate(d)
    if (v && v !== view) pick(v)
  }
  const pick = (v: View) => {
    setView(v)
    try {
      localStorage.setItem(KEY, v)
    } catch {
      /* the choice lasts while the app is open */
    }
  }
  if (!child) return null
  const here = view === 'month' ? isSameMonth(date, now) : view === 'week' ? isSameDay(startOfWeek(date), startOfWeek(now)) : isSameDay(date, now)
  return (
    <div className="cal-screen">
      <TopBar
        switcher={false}
        title={format(date, date.getFullYear() === now.getFullYear() ? 'MMMM' : 'MMM yyyy')}
        rightSlot={
          <>
            {here ? null : (
              <button type="button" className="cal-today" onClick={() => setDate(new Date())}>
                Today
              </button>
            )}
            {/* A tablet has the room to hang on the wall; a phone does not. */}
            <button type="button" className="topbar-icon cal-to-wall" aria-label="Show on the wall" onClick={() => navigate('/wall')}>
              <ExpandIcon />
            </button>
          </>
        }
      />
      <main className="cal-page">
        <div className="cal-bar">
          <button type="button" className="cal-turn" onClick={() => setDate(turned(view, date, -1))} aria-label={`The ${view} before`}>
            <ChevronLeftIcon />
          </button>
          <Segmented label="View" value={view} onChange={pick} options={VIEWS} />
          <button type="button" className="cal-turn" onClick={() => setDate(turned(view, date, 1))} aria-label={`The ${view} after`}>
            <ChevronRightIcon />
          </button>
        </div>
        <CalendarBoard view={view} date={date} onDate={go} now={now} />
      </main>
    </div>
  )
}
