import { useEffect, useRef } from 'react'
import { isSameDay } from 'date-fns'

/** A page showing today when midnight passes shows the new today: a screen left open overnight is not a day behind. */
export function useDayTurn(now: Date, setDate: (change: (shown: Date) => Date) => void) {
  const seen = useRef(now)
  const day = now.toDateString()
  useEffect(() => {
    const before = seen.current
    seen.current = now
    if (!isSameDay(before, now)) setDate((shown) => (isSameDay(shown, before) ? now : shown))
  }, [day]) // eslint-disable-line react-hooks/exhaustive-deps
}
