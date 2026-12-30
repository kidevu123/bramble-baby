import { BackButton } from '../../components/nav/BackButton'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/ui/Button'
import { FieldGroup, PillChoice } from '../../components/ui/Field'
import { NoteField, ValueField } from '../log/LogFields'
import { Splash } from '../../components/ui/Splash'
import { CheckIcon, PauseIcon, PlayIcon, StopIcon } from '../../components/icons'
import { useChildren } from '../../hooks/useChildren'
import { useInvalidateChild, useLastPumping, useTimers } from '../../hooks/useEvents'
import { DEFAULT_PUMPS, withPumpTag } from '../../lib/pumps'
import { useGoBack } from '../../hooks/useGoBack'
import { useNow } from '../../hooks/useNow'
import { usePrefs } from '../../hooks/usePrefs'
import { volumeLabel } from '../../lib/units'
import { useUnitBoundary } from '../../hooks/useStorageUnits'
import { useChildSettings } from '../../hooks/useChildSettings'
import * as ep from '../../lib/api/endpoints'
import { ApiError, describeApiError } from '../../lib/api/client'
import { qk } from '../../lib/api/keys'
import type { Child, Timer } from '../../lib/api/types'
import { decodeNursing, encodeNursing, nursingMethod, nursingTotals, pauseNursing, toggleSide, type NursingState, type Side } from '../../lib/nursing'
import { formatClock, formatDurationShort, formatTime, formatWhen, fromLocalInput, isDaytime, parseDate, toIso, toLocalInput } from '../../lib/time'
import { stashLabelHandoff } from '../../lib/labels'
import type { MilkLocation } from '../../lib/api/companion'
import { PLACE_OPTIONS, placeNote } from '../../lib/milk'
import { useInvalidateMilk, useMilkWindows } from '../../hooks/useMilk'
import { useAutoPrint } from '../../hooks/useAutoPrint'
import { stoppableKind, stoppableName, TIMER_MAX_MS, timerStoppedAt } from './timer-stop'
import { timerKind } from './useTimerActions'
import { shiftNursingStart } from './nursing-start'
import '../log/log.css'
import './timer.css'

const TITLE = { sleep: 'Sleep', nursing: 'Nursing', pumping: 'Pumping', tummy: 'Tummy time', other: 'Timer' } as const
const TONE = { sleep: 'sleep', nursing: 'feeding', pumping: 'pumping', tummy: 'tummy', other: 'note' } as const

export function TimerPage() {
  const { id } = useParams()
  const timers = useTimers()
  const timer = timers.data?.find((t) => t.id === Number(id))
  const navigate = useNavigate()
  const goBack = useGoBack()
  // Set when the user leaves on purpose (Back, Stop, Discard), so the redirect below never fires a
  // second navigation once the timers refetch no longer finds this timer.
  const leaving = useRef(false)
  // Back to where the timer was started from (Home, History…). A stopped pumping timer goes Home
  // instead: Home is the page that opens the milk label for the entry just saved.
  const leave = (to: 'back' | 'home') => {
    leaving.current = true
    if (to === 'home') navigate('/', { replace: true })
    else goBack()
  }

  const location = useLocation()
  useEffect(() => {
    // The timer disappeared under us (stopped from another device, or a stale deep link): leave the way
    // the user would. Only while still on the timer route and not already leaving.
    // The list kept from the last visit may be older than this timer: wait for the one being read.
    if (timers.isSuccess && !timers.isFetching && !timer && !leaving.current && location.pathname.startsWith('/timer/')) {
      leaving.current = true
      goBack()
    }
  }, [timers.isSuccess, timers.isFetching, timer, goBack, location.pathname])

  if (!timer) return <Splash message="Finding your timer…" />
  return (
    <TimerView
      timer={timer}
      leave={leave}
      hold={(on) => {
        leaving.current = on
      }}
    />
  )
}

function TimerView({ timer, leave, hold }: { timer: Timer; leave: (to: 'back' | 'home') => void; /** Stopping is under way: the page must not go Back by itself when the timer is gone. */ hold: (on: boolean) => void }) {
  const kind = timerKind(timer.name)
  const tone = TONE[kind]
  const now = useNow()
  const qc = useQueryClient()
  const invalidate = useInvalidateChild()
  const invalidateMilk = useInvalidateMilk()
  const { children } = useChildren()
  const { prefs } = usePrefs()
  const child = children.find((c) => c.id === timer.child) ?? null
  const units = useUnitBoundary(child?.id ?? null)
  const autoPrint = useAutoPrint(timer.child)
  const { settings } = useChildSettings(child?.id ?? null)
  // The pump this session used: the last session's until one is tapped (a `pump:<name>` tag on the entry).
  const last = useLastPumping(kind === 'pumping' && child ? child.id : null)
  const [pump, setPump] = useState<string | null>(null)
  const pumpTouched = useRef(false)
  // Where the milk goes when the timer stops: the fridge unless it is kept out for a bottle due soon.
  const [place, setPlace] = useState<MilkLocation>('fridge')
  const windows = useMilkWindows()
  useEffect(() => {
    if (pumpTouched.current || !last.pump) return
    setPump(last.pump)
  }, [last.pump])
  const pumpOptions = useMemo(() => {
    const names = (settings.pumps ?? DEFAULT_PUMPS).map((p) => p.name)
    if (pump && !names.includes(pump)) names.push(pump)
    return names.map((n) => ({ value: n, label: n }))
  }, [settings.pumps, pump])
  const [notes, setNotes] = useState('')
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const [error, setError] = useState<string | null>(null)
  // Local optimistic nursing state, keyed to the server value it was derived from.
  // When another device changes sides, timer.name changes and the server state wins.
  const [local, setLocal] = useState<{ base: string | null; state: NursingState } | null>(null)
  const nursing = local && local.base === timer.name ? local.state : decodeNursing(timer.name)
  const setNursing = (state: NursingState) => setLocal({ base: timer.name, state })

  // A pumping timer stops at the tap and is saved once the volume is typed; the others stop and are saved in one tap,
  // and stay stopped when that is refused. The finish is kept in the timer's name.
  const stoppable = stoppableKind(timer.name)
  const [localStop, setLocalStop] = useState<{ base: string | null; at: Date | null } | null>(null)
  const stopped = !stoppable ? null : localStop && localStop.base === timer.name ? localStop.at : timerStoppedAt(timer.name)
  const volumeRef = useRef<HTMLDivElement>(null)

  const start = parseDate(timer.start)
  // The timer opens at its clock and Stop button, never where the page it was started from was scrolled to.
  useEffect(() => {
    const raf = requestAnimationFrame(() => window.scrollTo(0, 0))
    return () => cancelAnimationFrame(raf)
  }, [])
  const needsVolume = kind === 'pumping' && amount.trim() === ''
  const elapsed = nursing ? nursingTotals(nursing, now).total : ((stopped ?? now).getTime() - start.getTime()) / 1000

  /** Longer than Baby Buddy keeps: forgotten, so its real finish has to be set before it can be saved. */
  const tooLong = nursing ? elapsed * 1000 > TIMER_MAX_MS : stopped !== null && stopped.getTime() - start.getTime() > TIMER_MAX_MS

  /** A time picked while the last one is still being saved: the picker's last word goes out after it. */
  const next = useRef<(() => Promise<unknown>) | null>(null)
  async function guarded(fn: () => Promise<unknown>, lastWins = false) {
    // A ref, not the busy state: two taps in one frame both read the state as free.
    if (inFlight.current) {
      if (lastWins) next.current = fn
      return
    }
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      await fn()
      while (next.current) {
        const last = next.current
        next.current = null
        await last()
      }
    } catch (err) {
      next.current = null
      setError(describeApiError(err))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  async function changeStart(d: Date) {
    if (d.getTime() > Date.now() || (stopped && d >= stopped)) return
    // A nursing timer moved back ("forgot to start it") gives the gap to a side, so the note matches the duration.
    const moved = nursing ? shiftNursingStart(nursing, (start.getTime() - d.getTime()) / 1000) : null
    if (moved) setNursing(moved)
    await guarded(async () => {
      try {
        await ep.timers.update(timer.id, moved ? { start: toIso(d), name: encodeNursing(moved) } : { start: toIso(d) })
      } catch (err) {
        setLocal(null) // the server's state wins
        throw err
      }
      await qc.invalidateQueries({ queryKey: qk.timers })
    }, true)
  }

  async function tapSide(side: Side) {
    if (!nursing) return
    const next = toggleSide(nursing, side, new Date())
    setNursing(next)
    await guarded(async () => {
      try {
        await ep.timers.update(timer.id, { name: encodeNursing(next) })
      } catch (err) {
        // Nobody answered: the switch holds on this phone, and Finish saves it. A refusal is different: show what runs.
        if (!(err instanceof ApiError)) throw new Error('No connection: switched on this phone only. Stay on this page until the feed is finished.')
        setLocal(null)
        throw err
      }
      await qc.invalidateQueries({ queryKey: qk.timers })
    })
  }

  /** The finish on its own, without saving: set, corrected, or taken back (null: still pumping). */
  async function changeStop(at: Date | null) {
    if (!stoppable || (at && (at.getTime() > Date.now() || at <= start))) return
    setLocalStop({ base: timer.name, at })
    await guarded(async () => {
      try {
        await ep.timers.update(timer.id, { name: stoppableName(stoppable, at) })
      } catch (err) {
        // The clock on this phone stays as it was left, and Save uses it: a finish is never lost to a dropped connection.
        throw err instanceof ApiError ? err : new Error(`No connection: ${at ? 'stopped' : 'going again'} on this phone only. Stay on this page until the session is saved.`)
      }
      await qc.invalidateQueries({ queryKey: qk.timers })
    }, true)
  }

  async function stop() {
    if (!child) return
    const at = stopped ?? new Date(Math.max(Date.now(), start.getTime() + 1000))
    if (stoppable && !stopped && !needsVolume && at.getTime() - start.getTime() > TIMER_MAX_MS) return changeStop(at)
    if (needsVolume && !stopped) {
      // The keyboard comes up only for a field focused in the tap itself.
      volumeRef.current?.querySelector('input')?.focus({ preventScroll: true })
      return changeStop(at)
    }
    await guarded(async () => {
      if (kind === 'other' || (kind === 'nursing' && !nursing)) {
        if (!window.confirm('This timer was not started by Bramble, so there is nothing to save. Delete it?')) return
        await ep.timers.remove(timer.id)
        invalidate(child.id)
        leave('back')
        return
      }
      // The entry and the end of the timer are one step on the server; without a connection both wait on this phone,
      // and the timer stops here at once. Leaving is ours to do: the timers list losing this one during the save must
      // not read as "it disappeared under us" and go Back before the label handoff below.
      hold(true)
      try {
        leave(await save(child, at))
      } catch (err) {
        hold(false)
        // Refused (it overlaps another entry, say): what was timed ended at the tap, however long putting that right takes.
        const name = nursing ? encodeNursing(pauseNursing(nursing, at)) : stoppable ? stoppableName(stoppable, at) : null
        if (nursing) setNursing(pauseNursing(nursing, at))
        else setLocalStop({ base: timer.name, at })
        if (name && name !== timer.name) void ep.timers.update(timer.id, { name }).then(() => qc.invalidateQueries({ queryKey: qk.timers }), () => undefined)
        throw err
      }
    })
  }

  /** Saves what the timer timed. Answers where to go next: Home only when it is the page that opens the milk label. */
  async function save(child: Child, at: Date): Promise<'back' | 'home'> {
    const times = { child: child.id, start: toIso(start), end: toIso(new Date(Math.max(at.getTime(), start.getTime() + 1000))) }
    const ends = { timer: timer.id }
    if (kind === 'pumping') {
      // Baby Buddy requires an amount on pumping entries; Save waits until one is typed (Stop does not).
      const volume = Number(amount) > 0 ? Number(amount) : 0
      const draft = await autoPrint.bagFor(child, { start, notes }, volume, place)
      const { entry, bag, waiting } = await ep.pumping.save(units.toStorage('pumping', { ...times, amount: volume, notes, tags: withPumpTag([], pump) }), { ...ends, bag: draft })
      invalidate(child.id)
      if (draft) invalidateMilk(child.id)
      if (!volume || waiting) return 'back'
      if (autoPrint.enabled) {
        // The sticker prints by itself; the PrintNotice bar follows it wherever the page goes.
        void autoPrint.print(child, entry, volume, bag)
        return 'back'
      }
      // Straight to the label: Home opens the milk-label sheet for the entry just saved (in this phone's units).
      stashLabelHandoff({ ...units.toDisplay('pumping', entry), location: place })
      return 'home'
    }
    if (kind === 'sleep') await ep.sleep.save({ ...times, nap: isDaytime(start, settings.dayStart, settings.dayEnd), notes }, ends)
    else if (kind === 'tummy') await ep.tummyTimes.save({ ...times, milestone: notes }, ends)
    else {
      const final = pauseNursing(nursing!, at)
      const totals = nursingTotals(final)
      // As long as the clock on this page said: a pause is not nursing (40 minutes of it once made a 10-minute feed 50).
      times.end = toIso(new Date(Math.min(at.getTime(), start.getTime() + Math.max(1, totals.total) * 1000)))
      // Whole minutes, but never "0m": a 40-second side is written as "40s" so the note stays honest.
      const side = (secs: number) => (secs >= 60 ? formatDurationShort(secs) : `${Math.round(secs)}s`)
      const sides = [totals.left ? `Left ${side(totals.left)}` : null, totals.right ? `Right ${side(totals.right)}` : null].filter(Boolean).join(' · ')
      await ep.feedings.save({ ...times, type: 'breast milk', method: nursingMethod(final), amount: null, notes: [sides, notes].filter(Boolean).join('\n') }, ends)
    }
    invalidate(child.id)
    return 'back'
  }

  async function discard() {
    if (!window.confirm('Discard this timer without saving?')) return
    await guarded(async () => {
      await ep.timers.remove(timer.id)
      await qc.invalidateQueries({ queryKey: qk.timers })
      leave('back')
    })
  }

  return (
    <main className="timer-page" data-tone={tone === 'feeding' ? 'feed' : tone === 'tummy' ? 'activity' : tone === 'note' ? 'default' : tone}>
      <header className="timer-head">
        <BackButton onClick={() => leave('back')} />
        <span className="timer-kind">{TITLE[kind]}</span>
        <span className="timer-child">{child?.first_name ?? ''}</span>
      </header>

      <section className="timer-clock-wrap" aria-live="off">
        <div className="timer-clock" aria-label={`Elapsed ${formatClock(elapsed)}`}>
          {formatClock(elapsed)}
        </div>
        {/* The start is said once, here, and a tap on it fixes it ("forgot to start it"). */}
        <div className="timer-times">
          <TimeLine label="Started" at={start} onChange={changeStart} before={stopped} />
          {stopped ? <TimeLine label="Finished" at={stopped} onChange={changeStop} after={start} /> : null}
        </div>
      </section>

      {nursing ? (
        <div className="nursing-sides">
          {(['left', 'right'] as Side[]).map((side) => {
            const active = nursing.activeSide === side
            const secs = side === 'left' ? nursingTotals(nursing, now).left : nursingTotals(nursing, now).right
            return (
              <button key={side} type="button" className={active ? 'nurse-btn active' : 'nurse-btn'} onClick={() => tapSide(side)} disabled={busy}>
                {active ? <PauseIcon /> : <PlayIcon />}
                <span className="nurse-time">{formatClock(secs).slice(3)}</span>
                <span className="nurse-label">{side === 'left' ? 'Left' : 'Right'}</span>
              </button>
            )
          })}
        </div>
      ) : (
        <button type="button" className="stop-btn" onClick={stop} disabled={busy || !child || tooLong || (kind === 'pumping' && (stopped ? needsVolume || !units.ready : !needsVolume && !units.ready))} aria-label={stopped ? 'Save the session' : needsVolume ? 'Stop the clock' : 'Stop and save'}>
          {stopped ? <CheckIcon /> : <StopIcon />}
          <span>{stopped ? 'Save' : 'Stop'}</span>
          {/* Why it does not save yet: Baby Buddy needs a volume on every pumping entry. */}
          {stopped && needsVolume ? <span className="stop-why">Volume first</span> : null}
        </button>
      )}

      <section className="timer-details card card-pad stack">
        {/* Pumping: what is typed or picked every time first (volume, pump, where the milk goes). */}
        {kind === 'pumping' ? (
          <div className="timer-volume" ref={volumeRef}>
            <ValueField label="Volume" unit={volumeLabel(prefs.units.volume)} name={`Volume in ${volumeLabel(prefs.units.volume)}`} type="number" inputMode="decimal" step="0.25" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
            <p className="field-group-hint">0 if none came out · {autoPrint.enabled ? 'the sticker prints' : 'the label opens'} when it is saved</p>
            {stopped ? (
              <button type="button" className="link-btn" onClick={() => changeStop(null)} disabled={busy}>
                Still pumping? Keep going
              </button>
            ) : null}
          </div>
        ) : null}
        {kind === 'pumping' && pumpOptions.length ? (
          <FieldGroup title="Pump">
            <PillChoice options={pumpOptions} value={pump} onChange={(name) => { pumpTouched.current = true; setPump(name === pump ? null : name) }} />
          </FieldGroup>
        ) : null}
        {kind === 'pumping' ? <PlaceChoice place={place} onPlace={setPlace} line={placeNote(place, start, windows)} /> : null}
        <NoteField label={kind === 'tummy' ? 'Milestone' : 'Notes'} addLabel={kind === 'tummy' ? 'Add a milestone' : 'Add a note'} value={notes} onChange={setNotes} />
        {tooLong ? (
          <p className="log-error" role="status" data-testid="timer-too-long">
            {nursing ? 'That is more than a day of nursing. Discard the timer and log the feed from Home with its real times.' : 'That is more than a day. Tap Finished above and set when it really ended.'}
          </p>
        ) : null}
        {stopped && kind !== 'pumping' ? (
          <button type="button" className="link-btn" onClick={() => changeStop(null)} disabled={busy}>
            Not finished yet? Keep going
          </button>
        ) : null}
        {error ? (
          <p className="log-error" role="alert">
            {error}
          </p>
        ) : null}
        {nursing ? (
          <Button size="lg" block onClick={stop} loading={busy} disabled={!child || tooLong}>
            Finish &amp; save
          </Button>
        ) : null}
        <Button variant="ghost" onClick={discard} disabled={busy}>
          Discard timer
        </Button>
        <p className="xs muted" style={{ textAlign: 'center' }}>
          This timer lives on the server. Every caregiver sees it live, and closing the app never loses it.
        </p>
      </section>
    </main>
  )
}

/** "Started 3:36 PM" (and "Finished 3:38 PM") under the clock; the time is the tap target of a date-and-time picker. */
function TimeLine({ label, at, onChange, before, after }: { label: 'Started' | 'Finished'; at: Date; onChange: (d: Date) => void; /** The start stays before this. */ before?: Date | null; /** The finish stays after this. */ after?: Date }) {
  const [refused, setRefused] = useState<string | null>(null)
  const now = new Date()
  const when = at.toDateString() === now.toDateString() ? formatTime(at) : formatWhen(at, now)
  return (
    <div>
      <label className="timer-sub timer-started">
        <span>{label}</span>
        <span className="timer-started-time">
          {when}
          <input
            type="datetime-local"
            value={toLocalInput(at)}
            max={toLocalInput(now)}
            aria-label={label}
            onChange={(e) => {
              if (!e.target.value) return
              const d = fromLocalInput(e.target.value)
              const stays = `the ${label === 'Started' ? 'start' : 'finish'} stays as it was`
              const why = d.getTime() > Date.now() + 60_000 ? `That was in the future · ${stays}` : before && d >= before ? `That is after the finish · ${stays}` : after && d <= after ? `That is not after the start · ${stays}` : null
              setRefused(why)
              if (!why) onChange(d)
            }}
          />
        </span>
      </label>
      {refused ? (
        <p className="small muted timer-started-note" role="status">
          {refused}
        </p>
      ) : null}
    </div>
  )
}

function PlaceChoice({ place, onPlace, line }: { place: MilkLocation; onPlace: (p: MilkLocation) => void; line: ReturnType<typeof placeNote> }) {
  return (
    <FieldGroup title="Milk goes in">
      <PillChoice options={PLACE_OPTIONS} value={place} onChange={onPlace} />
      {line ? (
        <p className={`small ${line.late ? 'text-health' : 'text-pumping'}`} role="status" data-testid="place-note">
          {line.text}
        </p>
      ) : null}
    </FieldGroup>
  )
}
