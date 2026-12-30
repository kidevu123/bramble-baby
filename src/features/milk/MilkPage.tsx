import { useMutation } from '@tanstack/react-query'
import { addMonths, format } from 'date-fns'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { TopBar } from '../../components/nav/TopBar'
import { Button } from '../../components/ui/Button'
import { QrScanner } from '../../components/ui/QrScanner'
import { Sheet } from '../../components/ui/Sheet'
import { BottleIcon, CheckIcon, ChevronDownIcon, FridgeIcon, JugIcon, PlusIcon, PrinterIcon, PumpIcon, QrIcon, SlidersIcon, SnowflakeIcon, ThermoIcon, TrashIcon, UndoIcon } from '../../components/icons'
import { TextField, TimeField } from '../../components/ui/Field'
import { volumeLabel } from '../../lib/units'
import { bottleLevel } from './bottle-level'
import { BagRow, StashKey } from './BagRow'
import { ActionRow, BagPic, BottlePic, Fact, JugPic, madeFrom, Tag } from './MilkKit'
import { SheetFooter } from '../log/SheetFooter'
import { NicuTripSheet } from './NicuTripSheet'
import { BatchSheet } from './BatchSheet'
import { MissingPumpsSheet } from './MissingPumpsSheet'
import { NightBottlesSheet } from './NightBottlesSheet'
import { calorieTracking } from '../../lib/calories'
import { FORMULA_KCAL_PER_OZ } from '../../lib/fortify'
import { stashCounts } from './stash-counts'
import { findBag } from './find-bag'
import { useAutoPrint } from '../../hooks/useAutoPrint'
import { useChildren } from '../../hooks/useChildren'
import { useChildSettings } from '../../hooks/useChildSettings'
import { rangeDays, useChildEvents } from '../../hooks/useEvents'
import { useInvalidateMilk, useMilkStash, useMilkWindows } from '../../hooks/useMilk'
import { usePeople } from '../../hooks/usePeople'
import { useNow } from '../../hooks/useNow'
import { usePrefs } from '../../hooks/usePrefs'
import { stashKeyItems } from '../../lib/stash-key'
import { describeApiError } from '../../lib/api/client'
import { companion, type MilkBag, type MilkLocation } from '../../lib/api/companion'
import { bagAmountIn, bagLeft, bagStamp, bagState, bagVolume, batchStrength, bottleName, countText, describeUse, liveBatches, formatMl, freeSpots, isBatch, isFormula, isMadeAhead, isNightBottle, isPartlyUsed, pumpsNotInStash, LOCATION_LABEL, NIGHT_SPOTS, nightBottleSources, parseQrPayload, sectionPreview, stashItemName, stashSections, summarizeStash, toMl, type StashSectionKey } from '../../lib/milk'
import { goalLine, runwayHeadline, runwayLine, stashRunway } from '../../lib/stash-runway'
import { ageBasis, inNicuOn } from '../../lib/preterm'
import { isColostrum, nicuCandidates, nicuTrips } from '../../lib/nicu-stash'
import { formatAgo, parseDate } from '../../lib/time'
import { convertVolume } from '../../lib/units'

const stashVolume = (ml: number, unit: 'oz' | 'ml') => (ml ? formatMl(ml, unit) : '—')
const toggled = <T,>(set: Set<T>, key: T): Set<T> => {
  const next = new Set(set)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}
import type { FormulaKitchen } from './FormulaMake'
import { LogSheet, type LogRequest } from '../log/LogSheet'
import { MilkLabelSheet } from '../log/MilkLabelSheet'
import './milk.css'

/** Everything in the fridge and freezer, oldest first, with scan-out, moves, discards and reprints. */
export function MilkPage() {
  const { child } = useChildren()
  const { prefs } = usePrefs()
  const now = useNow(60_000)
  const stash = useMilkStash(child?.id ?? null)
  const invalidate = useInvalidateMilk()
  const windows = useMilkWindows()
  const { names } = usePeople()
  const [scanning, setScanning] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)
  const [selected, setSelected] = useState<MilkBag | null>(null)
  const [request, setRequest] = useState<LogRequest | null>(null)
  const [reprint, setReprint] = useState<MilkBag | null>(null)
  // Milk that already exists (no pumping entry): the label sheet asks for its details and registers it.
  const [adding, setAdding] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [making, setMaking] = useState(false)
  // Rearrange the premade bottles: tap a bottle, then the spot it now sits in (a bottle there swaps places).
  const [rearranging, setRearranging] = useState(false)
  const [moving, setMoving] = useState<MilkBag | null>(null)
  const [trip, setTrip] = useState(false)
  // A bag whose milk went on a travel sticker printed ahead: scan the sticker and the bag takes its code.
  const [recoding, setRecoding] = useState<MilkBag | null>(null)
  const [recodeAttempt, setRecodeAttempt] = useState(0)
  // A failed lookup leaves the camera stopped on its last frame; a new key starts it again.
  const [scanAttempt, setScanAttempt] = useState(0)

  const bags = useMemo(() => stash.data ?? [], [stash.data])
  const summary = useMemo(() => summarizeStash(bags, now), [bags, now])
  // How long the stash lasts: the same two-week window Home keeps warm, so no extra fetch on a normal day.
  const dayKey = now.toDateString()
  const range = useMemo(() => rangeDays(14, now), [dayKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const events = useChildEvents(child?.id ?? null, range)
  const { settings } = useChildSettings(child?.id ?? null)
  // Calories switched on (Settings › Calories & fortifying) with a fortification: fortified premade bottles (the recipe is folded in their sheet).
  const tracking = calorieTracking(settings)
  const runway = useMemo(() => stashRunway(bags, events.feedings, events.pumping, prefs.units.volume, settings.stashGoalDays, now), [bags, events.feedings, events.pumping, prefs.units.volume, settings.stashGoalDays, now])
  const sections = useMemo(() => stashSections(bags, now), [bags, now])
  // In the NICU (Settings › Born early): the milk is taken in, not fed at home. The card says what went in and
  // what is waiting; colostrum is tagged (it goes first); premade bottles step aside.
  const birth = child?.birth_date ?? null
  const nicu = child ? inNicuOn(ageBasis(child, settings), now) : false
  const trips = useMemo(() => nicuTrips(bags, now), [bags, now])
  const toTake = useMemo(() => nicuCandidates(bags, birth, now), [bags, birth, now])
  const keyItems = useMemo(() => stashKeyItems(sections.flatMap((section) => section.bags), prefs.labels), [sections, prefs.labels])
  // Long places show their first bags (soonest deadline) and "Show N more"; opened ones stay open while the tab is.
  const [expanded, setExpanded] = useState<Set<StashSectionKey>>(() => new Set())
  const counts = useMemo(() => stashCounts(bags, now), [bags, now])
  const history = useMemo(() => bags.filter((b) => b.status !== 'stored').sort((a, b) => (b.used_at ?? '').localeCompare(a.used_at ?? '')).slice(0, 20), [bags])
  const unit = prefs.units.volume
  // Premade bottles: the spots (1–5) and whether there is fridge milk to pour more from.
  const spotBottles = useMemo(() => {
    const held = new Map<number, MilkBag>()
    for (const b of bags) if (isNightBottle(b) && b.status === 'stored' && b.spot && !held.has(b.spot)) held.set(b.spot, b)
    return held
  }, [bags])
  // A bottle back in the stash (its feed deleted, or Undo) while every spot held another: it has no spot until one is
  // free. Listed under the spots so it is never out of sight (an expired one is in the Expired list, like any other).
  // (Also a second bottle recorded in a spot that already shows one, from before the companion kept spots apart.)
  const strays = useMemo(() => bags.filter((b) => isNightBottle(b) && b.status === 'stored' && (!b.spot || spotBottles.get(b.spot)?.id !== b.id) && bagState(b, now) !== 'expired'), [bags, now, spotBottles])
  // Batches mixed ahead that still hold milk and have not run out: each bottle is poured from one (an expired one
  // joins the Expired list, to be discarded).
  const batches = useMemo(() => bags.filter((b) => isBatch(b) && b.status === 'stored' && bagState(b, now) !== 'expired').sort((a, b) => a.expires_at.localeCompare(b.expires_at)), [bags, now])
  // Premade bottles are poured from fridge bags, or from a batch that still has milk in it.
  const canPour = useMemo(() => nightBottleSources(bags, now).length > 0 || liveBatches(bags, now).length > 0, [bags, now])
  /** The batch Make premade bottles was opened from (its own sheet), when it was. */
  const [makingFrom, setMakingFrom] = useState<number | null>(null)
  const [batching, setBatching] = useState(false)
  // Pumping sessions whose milk never went into the stash (saved away from the printer, backfilled, an older phone):
  // offered to a household that keeps a stash, so the milk can be brought in without retyping it.
  const keepsStash = settings.stashOnSave ?? bags.some((b) => !isFormula(b))
  const missing = useMemo(() => (stash.data && keepsStash ? pumpsNotInStash(events.pumping, bags, now, windows) : []), [stash.data, keepsStash, events.pumping, bags, now, windows])
  const [backfilling, setBackfilling] = useState(false)
  // Formula made ahead is offered to a household that feeds it: set up in Settings, or a formula bottle logged lately.
  const kitchen = useMemo<FormulaKitchen>(() => {
    const bottles = events.feedings.filter((f) => f.method === 'bottle' && f.type === 'formula')
    const amounts = bottles.filter((f) => (f.amount ?? 0) > 0).sort((a, b) => b.start.localeCompare(a.start)).slice(0, 10).map((f) => toMl(f.amount as number, unit)).sort((a, b) => a - b)
    const days = new Map<string, number>()
    for (const f of bottles) {
      const day = parseDate(f.start).toDateString()
      if (day !== now.toDateString()) days.set(day, (days.get(day) ?? 0) + toMl(f.amount ?? 0, unit))
    }
    return {
      offered: Boolean(settings.formula) || bottles.length > 0,
      settings: settings.formula ?? null,
      kcal: tracking?.formulaKcal ?? FORMULA_KCAL_PER_OZ,
      careful: Boolean(settings.bornAtDays) || (birth !== null && addMonths(parseDate(birth), 2).getTime() > now.getTime()),
      typicalMl: amounts.length ? amounts[Math.floor(amounts.length / 2)] : null,
      dayMl: days.size ? [...days.values()].reduce((sum, ml) => sum + ml, 0) / days.size : null,
    }
  }, [events.feedings, settings.formula, settings.bornAtDays, tracking?.formulaKcal, birth, unit, now])
  /** Formula is all this household feeds (no breast milk in the stash, pumped or fed): the breast-milk figures would all be zero. */
  const formulaOnly = kitchen.offered && !bags.some((b) => !isFormula(b)) && !events.pumping.length && !events.feedings.some((f) => f.type !== 'formula' && f.type !== 'solid food')
  const canMakeAhead = canPour || Boolean(tracking?.fortify) || kitchen.offered
  const canMake = (canPour || kitchen.offered) && freeSpots(bags).length > 0
  // A usual bottle for the size field: the middle of the last ten breast-milk bottles (phone unit).
  const typical = useMemo(() => {
    const amounts = events.feedings
      .filter((f) => f.method === 'bottle' && f.type !== 'formula' && f.type !== 'solid food' && typeof f.amount === 'number' && f.amount > 0)
      .sort((a, b) => b.start.localeCompare(a.start))
      .slice(0, 10)
      .map((f) => f.amount as number)
      .sort((a, b) => a - b)
    return amounts.length ? amounts[Math.floor(amounts.length / 2)] : null
  }, [events.feedings])

  const { reprintMoved } = useAutoPrint()
  const patch = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Parameters<typeof companion.milk.update>[1] }) => companion.milk.update(id, { ...body, windows }),
    onSuccess: () => {
      if (child) invalidate(child.id)
      setSelected(null)
    },
  })
  // Undo a premade bottle: the milk goes back on its bags and the spot is free.
  const unmake = useMutation({
    mutationFn: (id: number) => companion.milk.unmakeBottle(id),
    onSuccess: () => {
      if (child) invalidate(child.id)
      setSelected(null)
    },
  })
  const move = useMutation({
    mutationFn: ({ id, spot }: { id: number; spot: number }) => companion.milk.moveBottle(id, spot),
    onSuccess: () => {
      if (child) invalidate(child.id)
      setMoving(null)
    },
  })
  const tapSpot = (spot: number, bottle: MilkBag | undefined) => {
    if (!rearranging) {
      if (bottle) setSelected(bottle)
      return
    }
    move.reset()
    if (!moving) {
      if (bottle) setMoving(bottle)
      return
    }
    if (moving.spot === spot) setMoving(null)
    else move.mutate({ id: moving.id, spot })
  }
  // An error belongs to the bag it happened on: opening another bag (or closing this one) starts clean.
  const { reset: resetPatch } = patch
  const { reset: resetUnmake } = unmake
  useEffect(() => {
    resetPatch()
    resetUnmake()
  }, [selected?.id, resetPatch, resetUnmake])

  const lookup = useMutation({
    mutationFn: (code: string) => findBag(code, bags),
    onSuccess: (bag) => {
      setScanning(false)
      setScanError(null)
      setSelected(bag)
    },
    onError: (err) => {
      setScanError(describeApiError(err))
      setScanAttempt((n) => n + 1)
    },
  })

  // `mutate` is stable; the mutation result object is new every render (the page ticks every minute) and
  // would make the scanner stop and restart the camera on each one.
  const { mutate: lookupCode } = lookup
  const onDecode = useCallback((code: string) => lookupCode(code), [lookupCode])
  const accept = useCallback((text: string) => parseQrPayload(text), [])

  if (!child) return null

  const startBottle = (bag: MilkBag) => {
    setSelected(null)
    setRequest({ kind: 'bottle', bag })
  }

  const fullestMl = Math.max(0, ...[...spotBottles.values()].map((b) => b.remaining_ml))
  const madeAhead = batches.length > 0 || spotBottles.size > 0 || strays.length > 0
  const ahead = (
    <>
      {!stash.isLoading && batches.length ? (
        <section className="batches" aria-label="Batch" data-testid="batches">
          <header className="stash-section-head">
            <h3>{batches.length === 1 ? 'Batch' : 'Batches'}</h3>
            <span className="small muted">Pour each bottle from it</span>
          </header>
          <ul className="batch-list">
            {batches.map((b) => {
              const state = bagState(b, now)
              return (
                <li key={b.id}>
                  <button type="button" className={`batch-row state-${state}`} onClick={() => setSelected(b)} aria-label={`Batch ${b.code}, ${formatMl(b.remaining_ml, unit)} left of ${formatMl(b.volume_ml, unit)}, ${batchStrength(b)}, good until ${bagStamp(parseDate(b.expires_at), now)}`}>
                    <span className="icon-circle tone-feeding" aria-hidden>
                      <JugIcon />
                    </span>
                    <span className="grow batch-row-main" aria-hidden>
                      <span className="batch-row-vol">
                        {formatMl(b.remaining_ml, unit)} <span className="bag-left-tag">left</span>
                      </span>
                      <span className="xs muted">
                        of {formatMl(b.volume_ml, unit)} · {batchStrength(b)}
                      </span>
                      <span className="batch-gauge">
                        <span className="batch-gauge-fill" style={{ width: `${Math.max(3, Math.min(100, Math.round((b.remaining_ml / Math.max(1, b.volume_ml)) * 100)))}%` }} />
                      </span>
                    </span>
                    <span className="bag-due" aria-hidden>
                      <span className="xs muted">Good until</span>
                      <span className={`xs bag-when ${state === 'soon' ? 'text-pumping' : ''}`}>{bagStamp(parseDate(b.expires_at), now, { today: '' })}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      {/* A household that fortifies gets Make a batch even with no fridge milk in the stash: the recipe for any amount. */}
      {!stash.isLoading && (spotBottles.size || (canMakeAhead && !nicu)) ? (
        <section className="night-bottles" aria-label="Premade bottles" data-testid="night-bottles">
          <header className="stash-section-head">
            <h3>Premade bottles</h3>
            <span className="small muted spot-head-right">
              {spotBottles.size ? `${spotBottles.size} ready · ${formatMl([...spotBottles.values()].reduce((sum, b) => sum + b.remaining_ml, 0), unit)}` : 'Made ahead, one per spot'}
              {spotBottles.size ? (
                <button
                  type="button"
                  className="link-btn xs spot-rearrange"
                  aria-pressed={rearranging}
                  onClick={() => {
                    setRearranging((v) => !v)
                    setMoving(null)
                    move.reset()
                  }}
                >
                  {rearranging ? 'Done' : 'Rearrange'}
                </button>
              ) : null}
            </span>
          </header>
          {rearranging ? (
            <p className="xs muted spot-hint" role="status">
              {moving ? `Now tap the spot for bottle ${moving.spot}, or the same bottle to cancel.` : 'Tap a bottle, then the spot to move it to. A bottle already there swaps places.'}
            </p>
          ) : null}
          <ul className="spot-grid shelf">
            {Array.from({ length: NIGHT_SPOTS }, (_, i) => i + 1).map((spot) => {
              const b = spotBottles.get(spot)
              if (!b) {
                // Empty spots take a bottle while rearranging; otherwise they are only a picture of the fridge.
                return rearranging && moving ? (
                  <li key={spot}>
                    <button type="button" className="spot is-empty is-target" onClick={() => tapSpot(spot, undefined)} aria-label={`Move bottle ${moving.spot} to spot ${spot}`}>
                      <span className="spot-num">{spot}</span>
                      <span className="spot-vol">empty</span>
                    </button>
                  </li>
                ) : (
                  <li key={spot} className="spot is-empty" aria-label={`Spot ${spot}, empty`}>
                    <span className="spot-num">{spot}</span>
                    <span className="spot-vol">empty</span>
                  </li>
                )
              }
              const state = bagState(b, now)
              return (
                <li key={spot}>
                  <button
                    type="button"
                    style={bottleLevel(b.remaining_ml, fullestMl)}
                    className={`spot is-filled state-${state}${rearranging ? ' is-rearranging' : ''}${moving?.id === b.id ? ' is-moving' : ''}`}
                    onClick={() => tapSpot(spot, b)}
                    aria-pressed={rearranging ? moving?.id === b.id : undefined}
                    aria-label={rearranging && moving && moving.id !== b.id ? `Swap bottle ${moving.spot} with bottle ${spot}` : `Premade bottle ${spot}, ${formatMl(b.remaining_ml, unit)}${isFormula(b) ? `, ${batchStrength(b)}` : b.kcal_per_oz ? `, fortified to ${b.kcal_per_oz} kcal/oz` : ''}${state === 'expired' ? ', expired' : ''}`}
                  >
                    <span className="spot-num">{spot}</span>
                    <span className="spot-vol">{state === 'expired' ? 'expired' : formatMl(b.remaining_ml, unit)}</span>
                    {state === 'expired' ? null : isFormula(b) && !formulaOnly ? <span className="spot-kcal">formula</span> : b.kcal_per_oz ? <span className="spot-kcal">{b.kcal_per_oz} kcal</span> : null}
                  </button>
                </li>
              )
            })}
          </ul>
          {move.isError ? (
            <p className="log-error" role="alert">
              {describeApiError(move.error)}
            </p>
          ) : null}
          {strays.length ? (
            <ul className="bag-list" aria-label="Premade bottles without a spot" data-testid="stray-bottles">
              {strays.map((b) => (
                <BagRow key={b.id} bag={b} unit={unit} now={now} place={false} onOpen={() => setSelected(b)} />
              ))}
            </ul>
          ) : null}
          {/* Two ways to make milk ahead: bottles in the numbered spots, or one container to pour from. */}
          {canMakeAhead && !rearranging ? (
            <div className="made-ahead-actions">
              {canMake ? (
                <button
                  type="button"
                  className="way-tile"
                  aria-label="Make premade bottles"
                  onClick={() => {
                    setMakingFrom(null)
                    setMaking(true)
                  }}
                >
                  <span className="icon-circle sm tone-feeding" aria-hidden>
                    <BottleIcon />
                  </span>
                  Make bottles
                </button>
              ) : null}
              <button type="button" className="way-tile" onClick={() => setBatching(true)}>
                <span className="icon-circle sm tone-feeding" aria-hidden>
                  <JugIcon />
                </span>
                Make a batch
              </button>
            </div>
          ) : null}
        </section>
      ) : null}
    </>
  )

  return (
    <>
      <TopBar title="Stash" />
      <main className="page stack milk-page">
        {stash.isError && !stash.data ? (
          <p className="log-error" role="alert">
            {describeApiError(stash.error)}
          </p>
        ) : null}

        {/* What the next feed comes from leads the page: the batch, then the bottles in their spots. With nothing made
            ahead the block is only a way to make some, and waits under the summary. */}
        {madeAhead || formulaOnly ? ahead : null}
        {/* The two ways in, side by side. */}
        <div className="stash-actions">
          <button type="button" className="way-tile" onClick={() => { setScanError(null); setScanning(true) }}>
            <span className="icon-circle sm tone-scan" aria-hidden>
              <QrIcon />
            </span>
            Scan a bag
          </button>
          <button type="button" className="way-tile" onClick={() => setAdding(true)} aria-label="Add milk you already have">
            <span className="icon-circle sm tone-pumping" aria-hidden>
              <PlusIcon />
            </span>
            Add milk
          </button>
        </div>
        {missing.length ? (
          <section className="card missing-pumps" aria-label="Pumped, not in the stash" data-testid="missing-pumps">
            <ActionRow icon={<PumpIcon />} tone="tone-pumping" opens onClick={() => setBackfilling(true)}>
              <span className="act-title">
                {missing.length} pumping {missing.length === 1 ? 'session is' : 'sessions are'} not in the stash
              </span>{' '}
              <span className="small muted act-sub">{formatMl(missing.reduce((sum, p) => sum + toMl(p.amount ?? 0, unit), 0), unit)} · Add to the stash</span>
            </ActionRow>
          </section>
        ) : null}
        {/* What there is, in one card: how long it lasts, then where it is. */}
        {formulaOnly ? null : (
        <div className="card card-pad stash-overview">
          {!stash.isLoading && !nicu ? (
            <section className="runway" data-testid="stash-runway" aria-label="How long the stash lasts">
            <span className="runway-head">{runwayHeadline(runway)}</span>
            <span className="small runway-line">{runwayLine(runway, unit, child.first_name)}</span>
            {runway.goalDays !== null ? (
              <>
                {runway.goalProgress !== null ? (
                  <span className="runway-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(runway.goalProgress * 100)} aria-label="Stash goal">
                    <span className="runway-fill" style={{ width: `${Math.max(2, Math.round(runway.goalProgress * 100))}%` }} />
                  </span>
                ) : null}
                <span className="xs muted runway-goal">{goalLine(runway, unit, child.first_name, now)}</span>
              </>
            ) : null}
          </section>
          ) : null}
          <section className="stash-summary">
            <div className="stash-stat">
              <span className="stash-num">{counts.cold.count}</span>
              <span className="xs muted stash-sub">{counts.room.count ? (
                  <>
                    in fridge <span className="stash-out">· {counts.room.count} out</span>
                  </>
                ) : (
                  'in fridge'
                )}</span>
              <span className="xs strong stash-sub">{stashVolume(counts.cold.ml, unit)}</span>
            </div>
            <div className="stash-stat">
              <span className="stash-num">{counts.frozen.count}</span>
              <span className="xs muted stash-sub">frozen</span>
              <span className="xs strong stash-sub">{stashVolume(counts.frozen.ml, unit)}</span>
            </div>
            <div className="stash-stat">
              <span className={`stash-num ${counts.expired.count ? 'text-health' : counts.soon.count ? 'text-pumping' : ''}`}>{counts.expired.count || counts.soon.count}</span>
              <span className="xs muted stash-sub">{counts.expired.count ? 'expired' : 'expiring soon'}</span>
              <span className="xs strong stash-sub">{stashVolume(counts.expired.count ? counts.expired.ml : counts.soon.ml, unit)}</span>
            </div>
          </section>
        </div>
        )}
        {!stash.isLoading && nicu ? (
          <section className="card card-pad runway" data-testid="nicu-stash" aria-label="Taken to the NICU">
            <span className="runway-head">{trips.weekBags ? `${trips.weekBags} ${trips.weekBags === 1 ? 'bag' : 'bags'} · ${formatMl(trips.weekMl, unit)}` : 'Nothing taken in yet'}</span>
            <span className="small runway-line">
              {trips.weekBags ? 'taken to the NICU in the last 7 days' : `Bags go to the NICU from here; ${child.first_name}'s nurses keep track of them after that.`}
              {trips.last ? ` · last trip ${formatAgo(trips.last.toISOString(), now)}` : ''}
            </span>
            <span className="xs muted runway-goal">
              {toTake.length ? `At home: ${toTake.length} ${toTake.length === 1 ? 'bag' : 'bags'} · ${formatMl(toTake.reduce((s, b) => s + b.remaining_ml, 0), unit)}` : 'Nothing at home waiting to go in.'}
            </span>
            {toTake.length ? (
              <Button variant="secondary" block onClick={() => setTrip(true)}>
                Take to the NICU
              </Button>
            ) : null}
          </section>
        ) : null}

        {madeAhead || formulaOnly ? null : ahead}
        {stash.isLoading ? <p className="small muted">Loading…</p> : null}
        {!stash.isLoading && sections.length === 0 && !spotBottles.size && !batches.length ? (
          <p className="small muted">{formulaOnly ? 'Nothing made ahead yet. Make bottles for the numbered spots, or one batch to pour from; each keeps 24 hours in the fridge.' : 'Nothing in the stash. Print a milk label from a pumping session, or add milk you already have, and each bag shows up here with a QR code.'}</p>
        ) : null}
        <StashKey items={keyItems} />
        {sections.map((section) => {
          const open = expanded.has(section.key)
          const shown = open ? section.bags.length : sectionPreview(section.bags.length, section.key)
          const rest = section.bags.slice(shown)
          return (
            <section key={section.key} className={`stash-section is-${section.key}`} aria-label={section.title} data-testid={`stash-${section.key}`}>
              <header className="stash-section-head">
                <h3>{section.title}</h3>
                <span className="small muted">
                  {countText(section.bags)} · {formatMl(section.ml, unit)}
                </span>
              </header>
              {section.key === 'expired' ? <p className="xs muted stash-section-note">Past their window: tap one to discard it, or to log a feed from it that was never logged.</p> : null}
              <ul className="bag-list">
                {section.bags.slice(0, shown).map((bag) => (
                  <BagRow key={bag.id} bag={bag} unit={unit} now={now} place={false} useFirst={bag.id === summary.useFirst?.id} colostrum={nicu && isColostrum(bag.pumped_at, birth)} onOpen={() => setSelected(bag)} />
                ))}
              </ul>
              {rest.length || open ? (
                <button type="button" className="stash-more" aria-expanded={open} onClick={() => setExpanded((prev) => toggled(prev, section.key))}>
                  {open && !rest.length ? 'Show fewer' : `Show ${rest.length} more · ${formatMl(rest.reduce((sum, b) => sum + b.remaining_ml, 0), unit)}`}
                  <ChevronDownIcon className={`stash-more-chev${open ? ' is-open' : ''}`} />
                </button>
              ) : null}
            </section>
          )
        })}

        {history.length ? (
          <section className="stack">
            <button type="button" className="customize-link" onClick={() => setShowHistory((v) => !v)}>
              {showHistory ? 'Hide' : 'Show'} used and discarded ({history.length})
            </button>
            {patch.isError && selected === null ? (
              <p className="log-error" role="alert">
                {/* Said for what was tried: only an undo is an undo (a travel sticker that did not take is not). */}
                {patch.variables?.body.travel_code ? 'The travel sticker is not on it' : patch.variables?.body.status === 'stored' ? 'Could not undo' : 'That did not go through'}: {describeApiError(patch.error)}
              </p>
            ) : null}
            {showHistory ? (
              <ul className="bag-list muted-list">
                {history.map((bag) => (
                  <li key={bag.id} className="bag-row static">
                    <span className="bag-vol">{bagLeft(bag, unit)}</span>
                    <span className="grow small muted">
                      {historyLine(bag, unit)} {bag.used_at ? formatAgo(bag.used_at, now) : ''} · {isFormula(bag) ? 'mixed' : 'pumped'} {format(parseDate(bag.pumped_at), 'MMM d h:mm a')} · {isNightBottle(bag) ? bottleName(bag).replace(/^P/, 'p') : isBatch(bag) ? `batch ${bag.code}` : bag.code}
                    </span>
                    <button type="button" className="link-btn xs" onClick={() => patch.mutate({ id: bag.id, body: { status: 'stored' } })}>
                      Undo
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}
      </main>

      <Sheet open={scanning} title="Scan a milk bag" kind="pumping" onClose={() => setScanning(false)}>
        {scanning ? (
          <div className="stack">
            <QrScanner key={scanAttempt} onDecode={onDecode} accept={accept} onCancel={() => setScanning(false)} />
            {scanError ? (
              <p className="log-error" role="alert">
                {scanError}
              </p>
            ) : null}
          </div>
        ) : null}
      </Sheet>

      <Sheet open={selected !== null} title={selected ? stashItemName(selected) : ''} kind={selected && (isBatch(selected) || isNightBottle(selected)) ? 'bottle' : 'pumping'} onClose={() => setSelected(null)}>
        {selected ? (
          <BagActions
            bag={selected}
            all={bags}
            unit={unit}
            now={now}
            busy={patch.isPending || unmake.isPending || move.isPending}
            error={patch.isError ? describeApiError(patch.error) : unmake.isError ? describeApiError(unmake.error) : null}
            onSpot={(spot) => move.mutate({ id: selected.id, spot }, { onSuccess: () => setSelected(null) })}
            onBottles={() => {
              // The same sheet as Make premade bottles, opened on this batch.
              setMakingFrom(selected.id)
              setSelected(null)
              setMaking(true)
            }}
            onUndo={() => patch.mutate({ id: selected.id, body: { status: 'stored' } })}
            onUnmake={() => unmake.mutate(selected.id)}
            onMixed={(at) => patch.mutate({ id: selected.id, body: { mixed_at: at.toISOString() } })}
            onBottle={() => startBottle(selected)}
            onMove={(location, at) => {
              const from = selected.location
              // Into the freezer or out of it to thaw: a new label prints when Settings asks for it (reprintOnMoveWanted).
              patch.mutate({ id: selected.id, body: at ? { location, moved_at: at.toISOString() } : { location } }, { onSuccess: (moved) => void reprintMoved(child, moved, from) })
            }}
            onDiscard={() => patch.mutate({ id: selected.id, body: { status: 'discarded' } })}
            onUsedElsewhere={() => patch.mutate({ id: selected.id, body: { status: 'used' } })}
            onSetLeft={(ml) => patch.mutate({ id: selected.id, body: { remaining_ml: ml } })}
            onReprint={() => {
              setSelected(null)
              setReprint(selected)
            }}
            onTravel={() => {
              patch.reset()
              setRecoding(selected)
              setSelected(null)
            }}
          />
        ) : null}
      </Sheet>

      <Sheet open={recoding !== null} title="Scan the travel sticker" kind="pumping" onClose={() => setRecoding(null)}>
        {recoding ? (
          <div className="stack">
            <p className="small muted">
              {stashItemName(recoding)} takes the travel sticker's code{isBatch(recoding) || isNightBottle(recoding) ? '.' : '; its old label stops working.'}
            </p>
            <QrScanner
              key={recodeAttempt}
              accept={accept}
              onCancel={() => setRecoding(null)}
              onDecode={(code) =>
                patch.mutate(
                  { id: recoding.id, body: { travel_code: code } },
                  { onSuccess: () => setRecoding(null), onError: () => setRecodeAttempt((n) => n + 1) },
                )
              }
            />
            {patch.isError ? (
              <p className="log-error" role="alert">
                {describeApiError(patch.error)}
              </p>
            ) : null}
          </div>
        ) : null}
      </Sheet>
      <NicuTripSheet open={trip} child={child.id} candidates={toTake} birth={child.birth_date} unit={unit} now={now} onClose={() => setTrip(false)} />
      <NightBottlesSheet open={making} child={child.id} bags={bags} unit={unit} now={now} typical={typical} fortify={tracking?.fortify ?? null} formula={kitchen} fromBatch={makingFrom} onClose={() => setMaking(false)} />
      <MissingPumpsSheet open={backfilling} child={child.id} sessions={missing} unit={unit} now={now} onClose={() => setBackfilling(false)} />
      <BatchSheet open={batching} child={child.id} name={child.first_name} bags={bags} unit={unit} now={now} dayMl={runway.intakeMlPerDay} fortify={tracking?.fortify ?? null} formula={kitchen} onClose={() => setBatching(false)} />
      <LogSheet request={request} child={child} names={names} onClose={() => setRequest(null)} />
      <MilkLabelSheet
        open={reprint !== null || adding}
        child={child.id}
        bag={reprint}
        intake={adding}
        input={
          reprint
            ? { childName: child.first_name, pumpedAt: parseDate(reprint.pumped_at), amount: convertVolume(reprint.volume_ml, 'ml', unit), unit, notes: reprint.notes, code: reprint.code, birthDate: child.birth_date }
            : adding
              ? { childName: child.first_name, pumpedAt: now, amount: null, unit, birthDate: child.birth_date }
              : null
        }
        onClose={() => {
          setReprint(null)
          setAdding(false)
        }}
      />
    </>
  )
}


/** "Used" / "Discarded" for the history list; a part-used bag says so. */
function historyLine(bag: MilkBag, unit: 'oz' | 'ml'): string {
  if (bag.status === 'discarded') return isPartlyUsed(bag) ? `Discarded with ${formatMl(bag.remaining_ml, unit)} left` : 'Discarded'
  if (bag.uses.some((u) => u.kind === 'nicu')) return 'Taken to the NICU'
  const bottles = bag.uses.filter((u) => u.kind === 'bottle').length
  return bottles > 1 ? `Used up over ${bottles} bottles` : 'Used'
}

function BagActions({ bag, all, unit, now, busy, error, onSpot, onBottles, onUndo, onUnmake, onMixed, onBottle, onMove, onDiscard, onUsedElsewhere, onSetLeft, onReprint, onTravel }: { bag: MilkBag; /** The whole stash, to say what a pour went into. */ all: MilkBag[]; unit: 'oz' | 'ml'; now: Date; busy: boolean; error: string | null; onSpot: (spot: number) => void; /** Fill premade bottles from this batch. */ onBottles: () => void; onUndo: () => void; onUnmake: () => void; onMixed: (at: Date) => void; onBottle: () => void; onMove: (l: MilkLocation, at?: Date) => void; onDiscard: () => void; onUsedElsewhere: () => void; onSetLeft: (ml: number) => void; onReprint: () => void; onTravel: () => void }) {
  const state = bagState(bag, now)
  const partly = isPartlyUsed(bag)
  const free = freeSpots(all)
  const [adjusting, setAdjusting] = useState(false)
  // Milk out on the counter past its window that really went in the fridge in time: when it went in.
  const [fridgedAt, setFridgedAt] = useState<Date | null>(null)
  // Opened with the balance in the field (not as a grey placeholder that reads as empty), and focused: the
  // field appears after the sheet opened, so the sheet's own autofocus never reaches it.
  const [leftText, setLeftText] = useState(() => String(bagAmountIn(bag, unit)))
  const leftRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (adjusting) leftRef.current?.querySelector('input')?.focus({ preventScroll: true })
  }, [adjusting])
  if (bag.id < 0) return <WaitingBag bag={bag} unit={unit} now={now} onBottle={onBottle} />
  if (bag.status !== 'stored') return <GoneBag bag={bag} unit={unit} now={now} busy={busy} error={error} onUndo={onUndo} onReprint={onReprint} />
  if (isNightBottle(bag)) return <BottleActions bag={bag} unit={unit} now={now} busy={busy} error={error} free={free} shares={all.some((o) => o.id !== bag.id && isNightBottle(o) && o.status === 'stored' && Boolean(o.spot) && o.spot === bag.spot)} onSpot={onSpot} onBottle={onBottle} onDiscard={onDiscard} onUnmake={onUnmake} onMixed={onMixed} />
  const batch = isBatch(bag)
  const thing = batch ? 'batch' : 'bag'
  const typedMl = leftText === '' ? null : toMl(Number(leftText), unit)
  // An ounces phone shows 120 mL as 4.1 oz, which is 121: what the bag is shown to have held is a full bag.
  const leftMl = typedMl !== null && typedMl > bag.volume_ml && typedMl <= bag.volume_ml + (unit === 'oz' ? 1.5 : 0.5) ? bag.volume_ml : typedMl
  const leftProblem = leftMl === null || Number.isNaN(leftMl) ? `Enter what is left in the ${thing}.` : leftMl < 0 ? 'It cannot be less than nothing.' : leftMl > bag.volume_ml + 0.01 ? `The ${thing} held ${bagVolume(bag, unit)}; it cannot have more than that left.` : null
  const leftWhat = leftMl === null || leftProblem ? null : leftMl < 1 ? `Nothing left: the ${thing} leaves the stash as used.` : `${formatMl(leftMl, unit)} stays in the stash.`
  const adjustForm = adjusting ? (
    <form
      className="bag-adjust stack"
      onSubmit={(e) => {
        e.preventDefault()
        if (leftMl !== null && !leftProblem) onSetLeft(leftMl)
      }}
    >
      <div ref={leftRef}>
        <TextField
          label={`What's left in the ${thing} (${volumeLabel(unit)})`}
          type="number"
          inputMode="decimal"
          min={0}
          step={unit === 'oz' ? 0.1 : 1}
          value={leftText}
          onChange={(e) => setLeftText(e.target.value)}
          hint={batch ? 'A spill, a bottle poured and not logged, a misread: set what is really in the container. 0 means it is finished.' : 'A spill, a syringe, a misread: set what is really in the bag. 0 means it is used up.'}
        />
      </div>
      {leftText !== '' ? (
        <p className={`small ${leftProblem ? 'text-health' : 'muted'}`} role={leftProblem ? 'alert' : 'status'}>
          {leftProblem ?? leftWhat}
        </p>
      ) : null}
      <div className="row">
        <Button variant="secondary" block type="button" onClick={() => { setAdjusting(false); setLeftText(String(bagAmountIn(bag, unit))) }} disabled={busy}>
          Cancel
        </Button>
        <Button block type="submit" loading={busy} disabled={leftMl === null || leftProblem !== null || leftText === String(bagAmountIn(bag, unit))}>
          Set what's left
        </Button>
      </div>
    </form>
  ) : null
  if (batch) {
    return (
      <BatchActions bag={bag} unit={unit} now={now} busy={busy} error={error} adjusting={adjusting} adjustForm={adjustForm} onAdjust={() => setAdjusting(true)} onBottle={onBottle} onBottles={free.length ? onBottles : null} all={all} onDiscard={onDiscard} onUnmake={onUnmake} onMixed={onMixed} onTravel={onTravel} />
    )
  }
  return (
    <div className="stack bag-sheet">
      <ItemHead
        pic={<BagPic ml={bag.remaining_ml} fullMl={bag.volume_ml} />}
        amount={
          <>
            {formatMl(bag.remaining_ml, unit)}
            {partly ? <span className="bag-head-left"> left</span> : null}
          </>
        }
        sub={`${partly ? `of ${bagVolume(bag, unit)} · ` : ''}${LOCATION_LABEL[bag.location]}${bag.thawed ? ' · thawed' : ''}`}
        bag={bag}
        now={now}
      />
      <section className="facts">
        <Fact label="Pumped">{format(parseDate(bag.pumped_at), 'EEE MMM d, h:mm a')}</Fact>
        {bag.thawed && bag.thawed_at ? <Fact label="Thawed">{format(parseDate(bag.thawed_at), 'EEE MMM d, h:mm a')}</Fact> : null}
      </section>
      <Uses bag={bag} all={all} unit={unit} what="bag" />
      {adjustForm}
      {state === 'expired' ? (
        <>
          {error ? <ErrorLine text={error} /> : null}
          <FedInTime bag={bag} now={now} busy={busy} onLog={onBottle} />
          {bag.location === 'room' ? <InTimeMove bag={bag} now={now} at={fridgedAt} onAt={setFridgedAt} busy={busy} onMove={(at) => onMove('fridge', at)} /> : null}
        </>
      ) : null}
      <div className="act-list">
        {state !== 'expired' ? (
          <>
            {bag.location !== 'fridge' ? (
              <ActionRow icon={<FridgeIcon />} tone="tone-pumping" onClick={() => onMove('fridge')} disabled={busy}>
                {bag.location === 'freezer' ? 'Thaw in fridge' : 'Move to fridge'}
              </ActionRow>
            ) : null}
            {bag.location !== 'freezer' && !bag.thawed ? (
              <ActionRow icon={<SnowflakeIcon />} tone="tone-sleep" onClick={() => onMove('freezer')} disabled={busy}>
                Move to freezer
              </ActionRow>
            ) : null}
            {bag.location !== 'room' ? (
              <ActionRow icon={<ThermoIcon />} tone="tone-feeding" onClick={() => onMove('room')} disabled={busy}>
                Out on counter
              </ActionRow>
            ) : null}
          </>
        ) : null}
        {!adjusting ? (
          <ActionRow icon={<SlidersIcon />} opens onClick={() => setAdjusting(true)} disabled={busy}>
            Adjust what's left
          </ActionRow>
        ) : null}
        <ActionRow icon={<PrinterIcon />} opens onClick={onReprint} disabled={busy}>
          Reprint label
        </ActionRow>
        {state !== 'expired' ? (
          <>
            <ActionRow icon={<QrIcon />} opens onClick={onTravel} disabled={busy}>
              It's on a travel sticker
            </ActionRow>
            <ActionRow icon={<CheckIcon />} onClick={onUsedElsewhere} disabled={busy}>
              {partly ? 'Rest used without a bottle' : 'Used without a bottle'}
            </ActionRow>
          </>
        ) : null}
      </div>
      <div className="act-list">
        <ActionRow icon={<TrashIcon />} danger onClick={onDiscard} disabled={busy}>
          {state === 'expired' ? 'Discard expired milk' : 'Discard this milk'}
        </ActionRow>
      </div>
      {bag.location === 'freezer' && state !== 'expired' ? <p className="xs muted">Thawed milk keeps 24 hours in the fridge and is never refrozen; the clock restarts when you thaw it.</p> : null}
      {state !== 'expired' && !adjusting ? <SheetFooter label="Make a bottle with this bag" onSave={onBottle} busy={false} disabled={busy} error={error} /> : null}
    </div>
  )
}

/** Milk pumped without a connection: it can be fed from; its label, its place and the rest wait for the server. */
function WaitingBag({ bag, unit, now, onBottle }: { bag: MilkBag; unit: 'oz' | 'ml'; now: Date; onBottle: () => void }) {
  const gone = bag.status !== 'stored'
  return (
    <div className="stack bag-sheet">
      <ItemHead pic={<BagPic ml={bag.remaining_ml} fullMl={bag.volume_ml} />} amount={formatMl(bag.remaining_ml, unit)} sub={LOCATION_LABEL[bag.location]} bag={bag} now={now} gone={gone} />
      <section className="facts">
        <Fact label="Pumped">{format(parseDate(bag.pumped_at), 'EEE MMM d, h:mm a')}</Fact>
      </section>
      <p className="small muted">Still on this phone. It gets its code, and can be moved or labelled, once it has been sent. To correct it, open the pumping session.</p>
      {gone || bagState(bag, now) === 'expired' ? null : <SheetFooter label="Make a bottle with this bag" onSave={onBottle} busy={false} error={null} />}
    </div>
  )
}

/** The picture of it, what it holds, large, and how long it keeps: the top of every bag, batch and bottle sheet. */
function ItemHead({ pic, amount, sub, bag, now, gone = false }: { pic: ReactNode; amount: ReactNode; sub: string; bag: MilkBag; now: Date; /** Already out of the stash: no deadline to give. */ gone?: boolean }) {
  const state = bagState(bag, now)
  return (
    <header className="bag-head">
      {pic}
      <div className="bag-head-main">
        <p className="bag-head-vol">{amount}</p>
        <p className="small muted bag-head-sub">{sub}</p>
        {gone ? null : (
          <Tag clock tone={state === 'expired' ? 'expired' : state === 'soon' ? 'soon' : undefined}>
            {state === 'expired' ? `Expired ${formatAgo(bag.expires_at, now)}` : `Good until ${bagStamp(parseDate(bag.expires_at), now, { today: '', time: bag.location !== 'freezer' })}`}
          </Tag>
        )}
      </div>
    </header>
  )
}

function ErrorLine({ text }: { text: string }) {
  return (
    <p className="log-error" role="alert">
      {text}
    </p>
  )
}

/** What came out of it so far, the first pour on top. */
function Uses({ bag, all, unit, what }: { bag: MilkBag; all?: MilkBag[]; unit: 'oz' | 'ml'; what: 'bag' | 'batch' }) {
  if (!bag.uses.length) return null
  return (
    <ul className="bag-uses" aria-label={`What came out of this ${what}`}>
      {bag.uses.map((u) => (
        <li key={u.id}>
          <span>{describeUse(u, unit, u.into_bag ? all?.find((b) => b.id === u.into_bag) : null)}</span>
          <span className="xs muted">{format(parseDate(u.at), 'EEE MMM d, h:mm a')}</span>
        </li>
      ))}
    </ul>
  )
}

/** When a batch or a bottle was mixed, the oldest milk in it, and what it was poured from. */
function MadeFacts({ bag, now, busy, onMixed }: { bag: MilkBag; now: Date; busy: boolean; onMixed: (at: Date) => void }) {
  const { from, rest } = madeFrom(bag.notes)
  return (
    <section className="facts">
      {bag.mixed_at ? <MixedTime key={bag.mixed_at} bag={bag} now={now} busy={busy} onMixed={onMixed} /> : null}
      {isFormula(bag) ? null : <Fact label="Oldest milk">{format(parseDate(bag.pumped_at), 'EEE MMM d, h:mm a')}</Fact>}
      {bag.thawed ? <Fact label="Thawed milk">Yes, some of it</Fact> : null}
      {from.length ? (
        <Fact label="Poured from">
          {from.map((line) => (
            <span key={line} className="fact-line">
              {line}
            </span>
          ))}
        </Fact>
      ) : null}
      {rest.map((line) => (
        <p key={line} className="xs muted fact-note">
          {line}
        </p>
      ))}
    </section>
  )
}

/**
 * Room-temperature milk shown as expired that really went in the fridge in time (the move was never made in
 * Bramble): say when, and it keeps its fridge days from the pump. A time after the room window ended is refused
 * here and on the server; that milk was out too long.
 */
function InTimeMove({ bag, now, at, onAt, busy, onMove }: { bag: MilkBag; now: Date; at: Date | null; onAt: (d: Date) => void; busy: boolean; onMove: (at: Date) => void }) {
  const deadline = parseDate(bag.expires_at)
  const pumped = parseDate(bag.pumped_at)
  const until = format(deadline, 'h:mm a')
  const late = at !== null && at.getTime() > deadline.getTime() + 60_000
  return (
    <section className="in-time-move stack" aria-label="Went in the fridge in time">
      <div>
        <p className="strong in-time-title">Went in the fridge in time?</p>
        <p className="small muted in-time-note">
          Out on the counter it kept until {until}. If it was in the fridge by then, say when and it keeps its fridge days.
        </p>
      </div>
      <TimeField label="In the fridge at" value={at} min={pumped} max={now} onChange={onAt} placeholder="Choose when" />
      {late ? (
        <p className="small text-health" role="alert">
          That is after {until}: it was out too long. Discard it.
        </p>
      ) : null}
      <Button variant="outline" block onClick={() => at && onMove(at)} disabled={busy || at === null || late}>
        Move to fridge
      </Button>
    </section>
  )
}

/**
 * Milk that reads as expired because the feed it went into was never logged (the phone was offline, a busy night):
 * log that feed now, at the time it happened. The bottle sheet opens on this bag or bottle and takes it as usual
 * once its time is before the deadline; a feed after the deadline is refused there and on the server. Nothing is
 * made good again: the record catches up with what happened.
 */
function FedInTime({ bag, now, busy, onLog }: { bag: MilkBag; now: Date; busy: boolean; onLog: () => void }) {
  const until = bagStamp(parseDate(bag.expires_at), now, { today: '' })
  return (
    <section className="in-time-move stack" aria-label="Fed before it expired" data-testid="fed-in-time">
      <div>
        <p className="strong in-time-title">Fed before {until}?</p>
        <p className="small muted in-time-note">
          {isNightBottle(bag) ? 'If this bottle was fed in time and the feed was never logged' : isBatch(bag) ? 'If a bottle from this batch was fed in time and never logged' : 'If milk from this bag was fed in time and never logged'}, log the feed now with the time it happened. It then counts as fed, not thrown away.
        </p>
      </div>
      <Button size="lg" block onClick={onLog} disabled={busy}>
        Log that feed
      </Button>
    </section>
  )
}

/**
 * A bag that has left the stash, opened by its code (a scan of a used bottle's label): what became of it and
 * Undo, as in the history list. No bottle, move or discard: there is nothing in the stash to act on.
 */
function GoneBag({ bag, unit, now, busy, error, onUndo, onReprint }: { bag: MilkBag; unit: 'oz' | 'ml'; now: Date; busy: boolean; error: string | null; onUndo: () => void; onReprint: () => void }) {
  return (
    <div className="stack">
      <ItemHead gone pic={isMadeAhead(bag) && !isBatch(bag) ? <BottlePic spot={bag.spot ?? null} level={bottleLevel(0, 1)} /> : isBatch(bag) ? <JugPic ml={0} fullMl={1} /> : <BagPic ml={0} fullMl={1} />} amount={bagVolume(bag, unit)} sub="Not in the stash" bag={bag} now={now} />
      <section className="facts">
        <p className="small text-health strong fact-note" role="status">
          {historyLine(bag, unit)}
          {bag.used_at ? ` ${formatAgo(bag.used_at, now)} · ${format(parseDate(bag.used_at), 'EEE MMM d, h:mm a')}` : ''}
        </p>
        <Fact label={isFormula(bag) ? 'Mixed' : 'Pumped'}>{format(parseDate(bag.pumped_at), 'EEE MMM d, h:mm a')}</Fact>
        <Fact label="It was in">
          {LOCATION_LABEL[bag.location]}
          {bag.thawed ? ', thawed' : ''}
        </Fact>
      </section>
      <Uses bag={bag} unit={unit} what={isBatch(bag) ? 'batch' : 'bag'} />
      {error ? (
        <p className="log-error" role="alert">
          {error}
        </p>
      ) : null}
      <Button variant="secondary" size="lg" block onClick={onUndo} loading={busy}>
        Undo · put it back in the stash
      </Button>
      {isMadeAhead(bag) ? null : (
        <Button variant="ghost" block onClick={onReprint} disabled={busy}>
          Reprint label
        </Button>
      )}
    </div>
  )
}

/**
 * A batch in its container: what is left of what was mixed, how long it keeps, and what was poured from it. Pour a
 * bottle (the bottle sheet, taking only what she drank and what was thrown away with it), set what is really left,
 * put it on a travel sticker, throw it out, or undo it while nothing was poured. No moves: it stays cold, and
 * fortified milk is never frozen. No label of its own: a travel sticker is the way to mark the container.
 */
function BatchActions({ bag, all, unit, now, busy, error, adjusting, adjustForm, onAdjust, onBottle, onBottles, onDiscard, onUnmake, onMixed, onTravel }: { bag: MilkBag; /** The whole stash, to say which bottle a pour went into. */ all: MilkBag[]; unit: 'oz' | 'ml'; now: Date; busy: boolean; error: string | null; adjusting: boolean; adjustForm: ReactNode; onAdjust: () => void; onBottle: () => void; /** Fill premade bottles from it; null when every spot has a bottle. */ onBottles: (() => void) | null; onDiscard: () => void; onUnmake: () => void; onMixed: (at: Date) => void; onTravel: () => void }) {
  const state = bagState(bag, now)
  const [confirming, setConfirming] = useState(false)
  const sources = (bag.notes?.match(/ of bag /g) ?? []).length
  const poured = bag.uses.length > 0
  return (
    <div className="stack bag-sheet" data-testid="batch-actions">
      <ItemHead
        pic={<JugPic ml={bag.remaining_ml} fullMl={bag.volume_ml} />}
        amount={
          <>
            {formatMl(bag.remaining_ml, unit)}
            <span className="bag-head-left"> left</span>
          </>
        }
        sub={`of ${bagVolume(bag, unit)} mixed · ${batchStrength(bag)}`}
        bag={bag}
        now={now}
      />
      <MadeFacts bag={bag} now={now} busy={busy} onMixed={onMixed} />
      <Uses bag={bag} all={all} unit={unit} what="batch" />
      {adjustForm}
      {state === 'expired' ? (
        <>
          {error ? <ErrorLine text={error} /> : null}
          <FedInTime bag={bag} now={now} busy={busy} onLog={onBottle} />
        </>
      ) : null}
      <div className="act-list">
        {state !== 'expired' && onBottles ? (
          <ActionRow icon={<BottleIcon />} tone="tone-feeding" opens onClick={onBottles} disabled={busy} testId="batch-to-bottles">
            Fill premade bottles from it
          </ActionRow>
        ) : null}
        {!adjusting ? (
          <ActionRow icon={<SlidersIcon />} opens onClick={onAdjust} disabled={busy}>
            Adjust what's left
          </ActionRow>
        ) : null}
        {state !== 'expired' ? (
          <ActionRow icon={<QrIcon />} opens onClick={onTravel} disabled={busy}>
            It's on a travel sticker
          </ActionRow>
        ) : null}
        {/* Undo is for a batch that was not really mixed. One that has run out is never put back: its milk would be on
            the bags as good milk again (the server refuses it too). */}
        {poured || state === 'expired' || confirming ? null : (
          <ActionRow icon={<UndoIcon />} opens onClick={() => setConfirming(true)} disabled={busy}>
            Undo this batch
          </ActionRow>
        )}
      </div>
      <div className="act-list">
        <ActionRow icon={<TrashIcon />} danger onClick={onDiscard} disabled={busy}>
          {state === 'expired' ? 'Discard what is left' : 'Discard this batch'}
        </ActionRow>
      </div>
      {!poured && state !== 'expired' && confirming ? (
        <div className="stack unmake-confirm" data-testid="unmake-confirm">
          <p className="small">
            {isFormula(bag) ? 'Take this batch off the list? For a batch that was not really mixed.' : <>Put the milk back on {sources === 1 ? 'its bag' : sources > 1 ? `its ${sources} bags` : 'the bags it came from'}? For a batch that was not really mixed.</>}
          </p>
          <div className="row gap">
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={busy}>
              Keep the batch
            </Button>
            <Button onClick={onUnmake} loading={busy}>
              {isFormula(bag) ? 'Take it off' : 'Put it back'}
            </Button>
          </div>
        </div>
      ) : null}
      {state !== 'expired' ? <p className="xs muted">Only what was drunk (and what was thrown away with that bottle) comes out; the rest stays here. Pour into a clean bottle each time and never pour a bottle back.</p> : null}
      {state !== 'expired' && !adjusting ? <SheetFooter label="Pour a bottle from this batch" onSave={onBottle} busy={false} disabled={busy} error={error} /> : null}
    </div>
  )
}

/**
 * A premade bottle in its spot: what is in it and from which bags, how long it keeps (its oldest milk's fridge
 * time), Feed it (the bottle sheet, the whole bottle taken), throw it out, or undo it (not really made, or made
 * from the wrong bags: the milk goes back on the bags it came from, after one confirm). No moves, labels or
 * partial pours: the spot sticker is its label, and a bottle a baby fed from is finished.
 */
/**
 * A fortified premade bottle keeps 24 hours from when the formula went in, and Bramble takes that as the moment the
 * bottle was made in the app. When the two differ (made in the app first, mixed later; or the other way round), the
 * mixing time is corrected here and the deadline follows. The deadline itself is never typed: a bottle is not made
 * good again by saying so, only by a fact that was wrong. A quiet line that opens: on an expired bottle the common
 * case is a feed that was never logged (`FedInTime`), which leads.
 */
function MixedTime({ bag, now, busy, onMixed }: { bag: MilkBag; now: Date; busy: boolean; onMixed: (at: Date) => void }) {
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState<Date | null>(null)
  const mixed = parseDate(bag.mixed_at as string)
  const until = at ? new Date(at.getTime() + 24 * 3_600_000) : null
  const still = until !== null && until.getTime() <= now.getTime()
  if (!open) {
    return (
      <button type="button" className="fact mixed-time-link" data-testid="mixed-time-link" onClick={() => setOpen(true)}>
        <span className="muted">Mixed</span>{' '}
        <span className="fact-value">
          {format(mixed, 'EEE h:mm a')} <span className="fact-change">Change</span>
        </span>
      </button>
    )
  }
  return (
    <section className="in-time-move stack is-inset" aria-label="When it was mixed" data-testid="mixed-time">
      <div>
        <p className="strong in-time-title">Mixed {format(mixed, 'EEE h:mm a')}?</p>
        <p className="small muted in-time-note">{isFormula(bag) ? 'Formula keeps 24 hours in the fridge from when it was mixed.' : 'Fortified milk keeps 24 hours in the fridge from when the formula went in.'} Bramble counts from when this {isBatch(bag) ? 'batch' : 'bottle'} was made in the app. If it was mixed at another time, set it.</p>
      </div>
      <TimeField label="Formula went in at" value={at} min={isFormula(bag) ? undefined : parseDate(bag.pumped_at)} max={now} onChange={setAt} placeholder="Choose when" />
      {until ? (
        <p className={still ? 'small text-health' : 'small'} role={still ? 'alert' : undefined} data-testid="mixed-time-result">
          {still ? 'That is more than 24 hours ago as well. Discard it.' : `Then it keeps until ${format(until, 'EEE h:mm a')} at the latest.`}
        </p>
      ) : null}
      <Button variant="outline" block onClick={() => at && onMixed(at)} disabled={busy || at === null || still}>
        Set the mixing time
      </Button>
    </section>
  )
}
function BottleActions({ bag, unit, now, busy, error, free, shares, onSpot, onBottle, onDiscard, onUnmake, onMixed }: { bag: MilkBag; unit: 'oz' | 'ml'; now: Date; busy: boolean; error: string | null; /** Empty spots, for a bottle that has none. */ free: number[]; /** Another stored bottle is recorded in this one's spot. */ shares: boolean; onSpot: (spot: number) => void; onBottle: () => void; onDiscard: () => void; onUnmake: () => void; onMixed: (at: Date) => void }) {
  const state = bagState(bag, now)
  const [confirming, setConfirming] = useState(false)
  // The bottle's note lists its pours ("From 10 mL of bag X, 12 mL of bag Y"): one per bag.
  const sources = (bag.notes?.match(/ of bag /g) ?? []).length
  /** Poured from a batch: undone, its milk goes back in the batch. */
  const fromBatch = / of batch /.test(bag.notes ?? '')
  /** Formula mixed for this bottle alone: undone, there is nothing to put back. */
  const fresh = isFormula(bag) && !fromBatch
  return (
    <div className="stack bag-sheet" data-testid="bottle-actions">
      <ItemHead
        pic={<BottlePic spot={bag.spot ?? null} level={bottleLevel(1, 1)} state={state} />}
        amount={formatMl(bag.remaining_ml, unit)}
        sub={`${bag.spot ? `In spot ${bag.spot} in the fridge` : 'In the fridge, without a spot'} · ${batchStrength(bag)}`}
        bag={bag}
        now={now}
      />
      {state === 'expired' ? (
        <>
          {error ? <ErrorLine text={error} /> : null}
          <FedInTime bag={bag} now={now} busy={busy} onLog={onBottle} />
        </>
      ) : null}
      {(!bag.spot || shares) && state !== 'expired' ? (
        <div className="stack" data-testid="stray-spot">
          <p className="small">
            {bag.spot ? `Another bottle is recorded in spot ${bag.spot} as well.` : 'Every spot had a bottle when this one came back into the stash, so it has none.'} {free.length ? 'Put this one in:' : 'It can take a spot once one is free.'}
          </p>
          {free.length ? (
            <div className="row gap">
              {free.map((n) => (
                <Button key={n} variant="outline" onClick={() => onSpot(n)} disabled={busy}>
                  Spot {n}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <MadeFacts bag={bag} now={now} busy={busy} onMixed={onMixed} />
      <div className="act-list">
        {/* Undo is for a bottle that was not really made. One that has run out is never put back: its milk would be
            on its bags (or a newer batch) as good milk again, and "put it back" read as "make it usable". What can be
            true of an expired bottle is a feed never logged, a wrong mixing time, or the sink. */}
        {state === 'expired' || confirming ? null : (
          <ActionRow icon={<UndoIcon />} opens onClick={() => setConfirming(true)} disabled={busy}>
            Undo this bottle
          </ActionRow>
        )}
      </div>
      <div className="act-list">
        <ActionRow icon={<TrashIcon />} danger onClick={onDiscard} disabled={busy}>
          {state === 'expired' ? 'Discard expired bottle' : 'Discard this bottle'}
        </ActionRow>
      </div>
      {state !== 'expired' && confirming ? (
        <div className="stack unmake-confirm" data-testid="unmake-confirm">
          <p className="small">
            {fresh ? `Take this bottle off the list${bag.spot ? ` and free spot ${bag.spot}` : ''}? For a bottle that was not really made.` : <>Put the {formatMl(bag.remaining_ml, unit)} back {fromBatch ? 'in the batch' : `on ${sources === 1 ? 'its bag' : sources > 1 ? `its ${sources} bags` : 'the bags it came from'}`}{bag.spot ? ` and free spot ${bag.spot}` : ''}?</>}
          </p>
          <div className="row gap">
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={busy}>
              Keep the bottle
            </Button>
            <Button onClick={onUnmake} loading={busy}>
              {fresh ? 'Take it off' : 'Put it back'}
            </Button>
          </div>
        </div>
      ) : null}
      {state !== 'expired' ? <p className="xs muted">Feed it and the whole bottle leaves the stash: what is not finished is thrown away.{bag.spot ? ' Its spot is free again.' : ''}</p> : null}
      {state !== 'expired' ? <SheetFooter label="Feed this bottle" onSave={onBottle} busy={false} disabled={busy} error={error} /> : null}
    </div>
  )
}
