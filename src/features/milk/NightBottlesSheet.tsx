import { useMutation } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CheckIcon } from '../../components/icons'
import { About } from '../../components/ui/About'
import { Button } from '../../components/ui/Button'
import { FieldGroup } from '../../components/ui/Field'
import { Segmented } from '../../components/ui/Segmented'
import { Sheet } from '../../components/ui/Sheet'
import { useInvalidateMilk, useMilkWindows } from '../../hooks/useMilk'
import { describeApiError } from '../../lib/api/client'
import { companion, type MilkBag } from '../../lib/api/companion'
import type { Id } from '../../lib/api/types'
import { bagStamp, batchAfter, batchesToStartOn, batchStrength, evenSplit, expectedExpiry, formatMl, freeSpots, liveBatches, newClientKey, NIGHT_SPOTS, nightBottleSources, planNightBottles, sameStrength, tapBatch, toMl } from '../../lib/milk'
import { parseDate } from '../../lib/time'
import { convertVolume, volumeLabel, type VolumeUnit } from '../../lib/units'
import { RecipeFold } from './Recipe'
import { batchFor, FORTIFIED_KEEP_HOURS, gramsText, levelScoops, powderOf, recipeFor, recipeText, scoopFit, strengthText, type Batch, type FortifySettings } from '../../lib/fortify'
import { bottleLevel } from './bottle-level'
import { AmountStepper, BagPic, JugPic, PickRow, StepPic, Tag } from './MilkKit'
import './milk.css'

/**
 * Premade bottles made ahead (before bed): pick a size and how many, and Bramble pours them from the fridge bags,
 * the milk that has to go first going first, into the free numbered spots (the stickers 1–5 in the fridge). The
 * milk leaves the bags when they are made; at night, the bottle sheet offers the spots and a feed takes the whole
 * bottle. Bags can be left out with a tap; frozen milk is never used (thaw it in the fridge first).
 *
 * With a batch mixed ahead in the stash, the bottles are poured from it instead (the family mixes one batch and
 * splits it): nothing is added, and each bottle has the batch's strength and keeps exactly as long as the batch
 * does, since pouring is not mixing again. A bottle never takes a batch and bags together. Two batches of the same
 * strength can be poured from together (the last of one tops up a bottle of the next): their pills are picked
 * together by a tap, the older one goes first, and a bottle with milk from both keeps only as long as the older.
 */
export function NightBottlesSheet({ open, child, bags, unit, now, typical, fortify = null, fromBatch = null, onClose }: { open: boolean; child: Id; bags: MilkBag[]; unit: VolumeUnit; now: Date; /** A usual bottle in the phone unit (recent breast-milk bottles), for the size field. */ typical: number | null; /** The household's fortification (Settings › Calories & fortifying): offered, and on by default. */ fortify?: FortifySettings | null; /** Opened from a batch's own sheet: that batch is what the bottles are poured from. */ fromBatch?: Id | null; onClose: () => void }) {
  const invalidate = useInvalidateMilk()
  const windows = useMilkWindows()
  const spots = useMemo(() => freeSpots(bags), [bags])
  const all = useMemo(() => nightBottleSources(bags, now), [bags, now])
  const batches = useMemo(() => liveBatches(bags, now), [bags, now])
  // What the bottles are poured from: the batches picked (a tap on a batch's pill puts it in or takes it out; only
  // batches of one strength are in together), or the bags when none is. A batch there is the likelier one (it was
  // mixed to be poured), so the sheet opens on the batches.
  const [picked, setPicked] = useState<Id[]>([])
  const frozen = bags.some((b) => b.status === 'stored' && b.location === 'freezer')
  const [sizeText, setSizeText] = useState('')
  const [count, setCount] = useState(1)
  const [left, setLeft] = useState<Set<Id>>(() => new Set())
  const [fortified, setFortified] = useState<'plain' | 'fortified'>('plain')
  // Fortified bottles are mixed as one batch unless told otherwise: all the milk in one container, the formula measured
  // once, then poured into the bottles. One larger measure is easier to get right than five small ones.
  const [how, setHow] = useState<'together' | 'each'>('together')
  // One key per bottle of this sitting, by its place in the plan (first, second…), not by its spot: a retry (a dropped
  // answer, a second tap) returns the bottles already made. Keyed by spot, a retry after the stash had been read again
  // planned onto the spots still free, under new keys, and poured a second set.
  const keys = useRef<Map<number, string>>(new Map())
  useEffect(() => {
    if (!open) return
    const size = typical && typical > 0 ? typical : unit === 'oz' ? 2 : 60
    setSizeText(String(size))
    const start = batchesToStartOn(batches, fromBatch)
    setPicked(start)
    const total = (start.length ? batches.filter((b) => start.includes(b.id)) : all).reduce((s, b) => s + b.remaining_ml, 0)
    setCount(Math.max(1, Math.min(spots.length, Math.floor(total / Math.max(1, toMl(size, unit))) || 1)))
    setLeft(new Set())
    setFortified(fortify ? 'fortified' : 'plain')
    setHow('together')
    keys.current = new Map()
    // Opening the sheet sets it up once; the stash ticking under it must not reset what was typed.
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  /** The batches the bottles are poured from, the one to run out first leading; null when they are poured from bags
   *  (or the batches picked have gone). */
  const fromBatches = batches.filter((b) => picked.includes(b.id))
  const batchSources = fromBatches.length ? fromBatches : null
  /** One of them, for what they all share (the strength). */
  const batchSource = batchSources ? batchSources[0] : null
  const several = (batchSources?.length ?? 0) > 1
  const sources = batchSources ?? all.filter((b) => !left.has(b.id))
  const sizeMl = toMl(Number(sizeText) || 0, unit)
  const pickFrom = (value: string) => {
    const next = value === 'bags' ? [] : tapBatch(picked, Number(value), batches)
    setPicked(next)
    // As many bottles as what is now picked fills, up to the free spots.
    const total = (next.length ? batches.filter((b) => next.includes(b.id)) : all).reduce((s, b) => s + b.remaining_ml, 0)
    setCount(Math.max(1, Math.min(spots.length, Math.floor(total / Math.max(1, sizeMl)) || 1)))
  }
  /** Under "Pour from" with more than one batch: what a tap does, and what is picked together. */
  const fromHint =
    batches.length < 2
      ? undefined
      : several
        ? `${formatMl(batchSources!.reduce((s, b) => s + b.remaining_ml, 0), unit)} together. Tap a batch to leave it out.`
        : batchSource && batches.some((b) => b.id !== batchSource.id && sameStrength(b, batchSource))
          ? 'Tap another batch to pour from both.'
          : batches.some((b) => !sameStrength(b, batches[0]))
            ? 'Batches of different strengths are not poured into one bottle.'
            : undefined
  const plan = sizeMl > 0 ? planNightBottles(sources, sizeMl, count, spots) : []
  const holds = sources.reduce((s, b) => s + b.remaining_ml, 0)
  // Poured from a batch (or several): what these bottles take out and what stays, kept in view above the button
  // while the size and the count are changed, and the size at which this many bottles finish it.
  const after = batchSources ? batchAfter(holds, plan) : null
  const even = batchSources ? evenSplit(holds, count, unit) : 0
  // Offered while milk would stay behind, and while the batch runs out before the last bottle asked for; not when it
  // would take bottles far bigger than the ones typed ("1 bottle of 209 mL").
  const evenOffered = after !== null && (!after.finished || plan.length < count) && even > 0 && Math.abs(even - (Number(sizeText) || 0)) > 0.001 && even <= (Number(sizeText) || 0) * 1.6
  /** Mixed now when fortified: what to add to each bottle, and the day it keeps from now. */
  const mix = !batchSource && fortified === 'fortified' && fortify ? fortify : null
  const batch = mix && plan.length > 1 && how === 'together' ? batchFor(plan.map((p) => p.ml), mix) : null
  const goodUntil = (takes: { bag: MilkBag }[]) => {
    // Already mixed: the bottle keeps as long as the batch its milk came from (the older one, from two).
    if (batchSources) return new Date(Math.min(...takes.map((t) => parseDate(t.bag.expires_at).getTime())))
    const pumped = Math.min(...takes.map((t) => parseDate(t.bag.pumped_at).getTime()))
    const thawed = takes.filter((t) => t.bag.thawed && t.bag.thawed_at).map((t) => parseDate(t.bag.thawed_at!).getTime())
    const milk = expectedExpiry({ pumpedAt: new Date(pumped), location: 'fridge', thawedAt: thawed.length ? new Date(Math.min(...thawed)) : null }, windows)
    return mix ? new Date(Math.min(milk.getTime(), now.getTime() + FORTIFIED_KEEP_HOURS * 3_600_000)) : milk
  }

  const make = useMutation({
    mutationFn: () =>
      companion.milk.makeBottles({
        child,
        windows,
        bottles: plan.map((p, i) => {
          if (!keys.current.has(i)) keys.current.set(i, newClientKey())
          const base = { spot: p.spot, client_key: keys.current.get(i)!, takes: p.takes.map((t) => ({ bag: t.bag.id, amount_ml: t.ml })) }
          if (!mix) return base
          // What the formula adds to this bottle: its share of the batch, or its own measure when mixed one by one.
          const holds = batch ? batch.pours[i] : recipeFor(p.ml, mix).ml
          return { ...base, kcal_per_oz: mix.kcalPerOz, added_ml: Math.max(0, Math.round((holds - p.ml) * 10) / 10) }
        }),
      }),
    onSuccess: () => {
      invalidate(child)
      onClose()
    },
  })
  const { reset } = make
  useEffect(() => {
    if (open) reset()
  }, [open, reset])

  const toggle = (id: Id) =>
    setLeft((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  /** Every bottle keeps until the same moment, and there is nothing to say about each: the picture and one deadline do. */
  const deadlines = new Set(plan.map((p) => goodUntil(p.takes).getTime()))
  const alike = plan.length > 0 && deadlines.size === 1 && !several && (batchSource !== null || batch !== null)
  /** What each bottle is filled to (its share of the mixed batch, once the powder is in). */
  const fills = plan.map((p, i) => (batch ? batch.pours[i] : p.ml))
  const fullest = Math.max(sizeMl, ...fills)

  return (
    <Sheet
      kind="bottle"
      open={open}
      title="Make premade bottles"
      onClose={onClose}
      footer={
        <div className="night-foot">
          {batchSource && after ? (
            <div className="batch-live" role="status" data-testid="batch-live">
              <span className="batch-live-cell">
                <span className="small muted">In the bottles</span>
                <span className="batch-live-num" data-testid="batch-live-poured">
                  {formatMl(after.pouredMl, unit)}
                </span>
              </span>
              <span className="batch-live-cell is-left">
                <span className="small muted">{several ? 'Left in the batches' : 'Left in the batch'}</span>
                <span className={`batch-live-num${after.finished ? ' is-done' : ''}`} data-testid="batch-live-left">
                  {after.finished ? 'None' : formatMl(after.leftMl, unit)}
                </span>
              </span>
              <span className="batch-live-bar" aria-hidden>
                <span style={{ width: `${holds > 0 ? Math.min(100, (after.pouredMl / holds) * 100) : 0}%` }} />
              </span>
            </div>
          ) : null}
          {batchSource && evenOffered ? (
            <button type="button" className="link-btn batch-even" data-testid="batch-even" onClick={() => setSizeText(String(even))}>
              Finish the {several ? 'batches' : 'batch'}: {count} bottle{count === 1 ? '' : 's'} of {even} {volumeLabel(unit)}
            </button>
          ) : null}
          <Button size="lg" block onClick={() => make.mutate()} loading={make.isPending} disabled={!plan.length}>
            {plan.length ? `Make ${plan.length} bottle${plan.length === 1 ? '' : 's'}` : 'Make bottles'}
          </Button>
        </div>
      }
    >
      {spots.length === 0 ? (
        <p className="small muted">All {NIGHT_SPOTS} spots have a bottle. Feed or discard one to free its spot.</p>
      ) : all.length === 0 && batches.length === 0 ? (
        <p className="small muted">No milk in the fridge to pour from. {frozen ? 'Thaw a bag in the fridge first; frozen milk is not used.' : 'Add milk to the stash first.'}</p>
      ) : (
        <>
          {/* What is being made, as it will stand in the fridge: tap a bottle to fill up to it, and set how much goes in each. */}
          <section className="make-card" aria-label="The bottles">
            <div className="spot-grid shelf is-making" role="radiogroup" aria-label="How many">
              {Array.from({ length: NIGHT_SPOTS }, (_, i) => i + 1).map((spot) => {
                const at = spots.indexOf(spot)
                if (at < 0)
                  return (
                    <span key={spot} className="spot is-taken" aria-hidden>
                      <span className="spot-num">{spot}</span>
                      <span className="spot-vol">in use</span>
                    </span>
                  )
                const n = at + 1
                const ml = fills[at]
                return (
                  <button
                    key={spot}
                    type="button"
                    role="radio"
                    aria-checked={count === n}
                    aria-label={`${n} bottle${n === 1 ? '' : 's'}`}
                    className={ml === undefined ? 'spot is-empty is-open' : 'spot is-filled'}
                    style={ml === undefined ? undefined : bottleLevel(ml, fullest)}
                    onClick={() => setCount(n)}
                  >
                    <span className="spot-num">{spot}</span>
                    <span className="spot-vol">{ml === undefined ? 'tap' : formatMl(ml, unit)}</span>
                  </button>
                )
              })}
            </div>
            <AmountStepper label="Each bottle" unit={unit} step={unit === 'oz' ? 0.5 : 5} value={sizeText} onChange={setSizeText} />
            {alike || batchSource?.kcal_per_oz ? (
              <div className="milk-tags">
                {alike ? (
                  <Tag clock testId="night-until">
                    Good until {bagStamp(goodUntil(plan[0].takes), now, { today: '' })}
                  </Tag>
                ) : null}
                {batchSource?.kcal_per_oz ? <Tag>{batchStrength(batchSource)}</Tag> : null}
              </div>
            ) : null}
          </section>
          {plan.length && plan.length < count ? (
            <p className="small muted" role="status">
              {several ? 'The batches hold' : batchSource ? 'The batch holds' : 'The bags hold'} {formatMl(holds, unit)}: enough for {plan.length} bottle{plan.length === 1 ? '' : 's'}.
            </p>
          ) : null}
          {plan.length ? null : (
            <p className="small text-health" role="alert">
              {sizeMl > 0 ? (batchSource ? `The ${several ? 'batches hold' : 'batch holds'} no milk.` : 'The bags left in hold no milk.') : 'Enter how much goes in each bottle.'}
            </p>
          )}
          {batches.length ? (
            <FieldGroup title="Pour from" hint={fromHint}>
              <div className={`pour-tiles of-${Math.min(3, batches.length + (all.length ? 1 : 0))}`} role="group" aria-label="Pour from">
                {batches.map((b) => (
                  <PourTile key={b.id} on={fromBatches.some((x) => x.id === b.id)} name={`${batches.length === 1 ? 'The batch' : `Batch ${b.code}`} · ${formatMl(b.remaining_ml, unit)}`} pic={<JugPic ml={b.remaining_ml} fullMl={b.volume_ml} />} amount={formatMl(b.remaining_ml, unit)} what={batches.length === 1 ? 'The batch' : b.code} until={bagStamp(parseDate(b.expires_at), now, { today: '' })} onTap={() => pickFrom(String(b.id))} />
                ))}
                {all.length ? <PourTile on={!batchSources} name="Bags" pic={<BagPic ml={2} fullMl={3} />} amount={formatMl(all.reduce((sum, b) => sum + b.remaining_ml, 0), unit)} what={`${all.length} bag${all.length === 1 ? '' : 's'}`} onTap={() => pickFrom('bags')} /> : null}
              </div>
              {batchSource ? (
                <p className="small muted" data-testid="from-batch-note">
                  {batchSource.kcal_per_oz ? 'Already mixed, so nothing is added.' : 'Already pooled, so nothing is added.'}
                  {several ? ` ${batchSource.code} goes first: it runs out ${bagStamp(parseDate(batchSource.expires_at), now, { today: '' })}, and so does any bottle with its milk in it.` : ''}
                </p>
              ) : null}
            </FieldGroup>
          ) : null}
          {!batchSource && (fortify || plan.length > 1) ? (
            <div className="mix-choices">
              {fortify ? (
                <Segmented
                  label="Fortify these bottles"
                  options={[
                    { value: 'fortified', label: `Fortified · ${fortify.kcalPerOz}` },
                    { value: 'plain', label: 'Plain milk' },
                  ]}
                  value={fortified}
                  onChange={setFortified}
                />
              ) : null}
              {mix && plan.length > 1 ? (
                <Segmented
                  label="How to mix them"
                  options={[
                    { value: 'together', label: 'All together' },
                    { value: 'each', label: 'Bottle by bottle' },
                  ]}
                  value={how}
                  onChange={setHow}
                />
              ) : null}
            </div>
          ) : null}
          {batch ? <BatchSteps batch={batch} fortify={mix!} unit={unit} sizeMl={sizeMl} onSize={(ml) => setSizeText(String(unit === 'oz' ? Math.round(convertVolume(ml, 'ml', 'oz') * 10) / 10 : Math.round(ml)))} /> : null}
          {plan.length && !alike ? (
            <ul className="night-plan" aria-label="What goes in each bottle" data-testid="night-plan">
              {plan.map((p) => (
                <li key={p.spot} className="night-plan-row">
                  <span className="spot-badge" aria-hidden>
                    {p.spot}
                  </span>
                  <span className="grow night-plan-main">
                    {batch ? (
                      <span className="night-plan-take">{formatMl(batch.pours[plan.indexOf(p)], unit)} of the mix</span>
                    ) : (
                      p.takes.map((t) => (
                        <span key={t.bag.id} className="night-plan-take">
                          {formatMl(t.ml, unit)} <span className="muted">of {t.bag.code}</span>
                        </span>
                      ))
                    )}
                    {mix && !batch ? <FortifyStep ml={p.ml} fortify={mix} /> : null}
                    {p.short ? <span className="xs text-pumping">The milk runs out here</span> : null}
                  </span>
                  <span className="bag-due">
                    <span className="xs muted">Good until</span>
                    <span className="xs bag-when">{bagStamp(goodUntil(p.takes), now, { today: '' })}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {batchSource ? null : (
            <FieldGroup title="Poured from" hint={`Soonest to expire first. Tap a bag to leave it out.${frozen ? ' Frozen milk is not used: thaw it in the fridge first.' : ''}`}>
              <SourceList all={all} left={left} takes={plan.flatMap((p) => p.takes)} unit={unit} now={now} onToggle={toggle} />
            </FieldGroup>
          )}
          <div className="sheet-folds">
            <About label="About premade bottles">
              <p>
                {batchSource
                  ? `What is poured comes out of the ${several ? 'batches, the older one first' : 'batch'}. ${batchSource.kcal_per_oz ? 'Each bottle keeps as long as the batch it came from: pouring does not start a new day.' : "Each bottle keeps as long as the batch it came from."}`
                  : mix
                    ? `Fortified bottles keep ${FORTIFIED_KEEP_HOURS} hours from now in the fridge (sooner if their milk runs out first) and are never frozen.`
                    : "Each bottle is good until its oldest milk's fridge time ends."}
              </p>
              <p>At night, open Bottle and tap its spot. She drinks what she drinks and the rest is thrown away.</p>
            </About>
            {mix ? <RecipeFold fortify={mix} unit={unit} /> : null}
          </div>
          {make.isError ? (
            <p className="log-error" role="alert">
              {describeApiError(make.error)}
            </p>
          ) : null}
        </>
      )}
    </Sheet>
  )
}

/** A batch, or the bags together, to pour from: a picture of it, what it holds, and until when. */
function PourTile({ on, name, pic, amount, what, until, onTap }: { on: boolean; name: string; pic: ReactNode; amount: string; what: string; until?: string; onTap: () => void }) {
  return (
    <button type="button" className={`pour-tile${on ? ' is-on' : ''}`} aria-pressed={on} aria-label={name} onClick={onTap}>
      <span className={`bag-check${on ? ' on' : ''}`} aria-hidden>
        {on ? <CheckIcon /> : null}
      </span>
      {pic}
      <span className="pour-tile-amount">{amount}</span>
      <span className="xs muted">{what}</span>
      {until ? <span className="xs pour-tile-until">until {until}</span> : null}
    </button>
  )
}

/** The bags the milk is poured from, soonest to expire first: each says what it gives, and a tap leaves it out. */
export function SourceList({ all, left, takes, unit, now, onToggle }: { all: MilkBag[]; left: Set<Id>; takes: { bag: MilkBag; ml: number }[]; unit: VolumeUnit; now: Date; onToggle: (id: Id) => void }) {
  return (
    <ul className="night-sources">
      {all.map((b) => {
        const out = left.has(b.id)
        const used = takes.filter((t) => t.bag.id === b.id).reduce((s, t) => s + t.ml, 0)
        return (
          <PickRow
            key={b.id}
            on={!out}
            onToggle={() => onToggle(b.id)}
            name={`Bag ${b.code}, ${formatMl(b.remaining_ml, unit)}${out ? ', left out' : ''}`}
            title={
              <>
                {formatMl(b.remaining_ml, unit)} <span className="muted bag-code">· {b.code}</span>
              </>
            }
            sub={`Good until ${bagStamp(parseDate(b.expires_at), now, { today: '' })}`}
            end={out ? 'left out' : used > 0 ? (used >= b.remaining_ml - 0.5 ? 'all of it' : `takes ${formatMl(used, unit)}`) : 'not needed'}
          />
        )
      })}
    </ul>
  )
}

/**
 * Several fortified bottles mixed as one batch: four numbered steps with the two numbers that matter large (all the
 * milk, the formula), then what to pour into each bottle. Nothing to work out: read the step, do the step.
 * With `keep` the batch is not split: it stays in its one container and each bottle is poured from it when needed.
 */
export function BatchSteps({ batch, fortify, unit, sizeMl, onSize, keep = false }: { batch: Batch; fortify: FortifySettings; unit: VolumeUnit; /** What each bottle is set to (the batch's milk, when kept whole), and how to set it: a family with no scale can make the batch fit the can's scoop. */ sizeMl: number; onSize: (ml: number) => void; /** The batch stays in one container (Stash › Make a batch). */ keep?: boolean }) {
  const r = batch.recipe
  const powder = fortify.with === 'powder' ? powderOf(fortify) : null
  const name = r.with === 'powder' ? (r.powderName === 'powder' ? 'formula powder' : r.powderName) : 'liquid concentrate'
  const pours = batch.pours.map((p) => formatMl(p, unit))
  const same = pours.every((p) => p === pours[0])
  // No published spoon weight and no whole scoop fits: the bottle size at which the batch is exactly whole level scoops,
  // one tap away, for a family with no scale.
  const fit = r.with === 'powder' && r.spoons === null && !r.scoops ? scoopFit(sizeMl, batch.pours.length, fortify) : null
  if (r.tooSmall) {
    return (
      <p className="small text-pumping" role="status">
        Too little milk to measure {strengthText(fortify.kcalPerOz)} for. {keep ? 'Make the batch bigger.' : 'Make the bottles bigger.'}
      </p>
    )
  }
  return (
    <ol className="batch-steps" aria-label={keep ? 'Mix the batch' : 'Mix them as one batch'} data-testid="batch-steps">
      <li className="batch-step">
        <span className="batch-n" aria-hidden>1</span>
        <span className="batch-main">
          <span className="batch-do">Pour all the milk into one container</span>
          <span className="batch-big" data-testid="batch-milk">{formatMl(batch.milkMl, unit)}</span>
        </span>
        <StepPic of="pour" />
      </li>
      <li className="batch-step">
        <span className="batch-n" aria-hidden>2</span>
        <span className="batch-main">
          <span className="batch-do">Add the {name}</span>
          <span className="batch-big" data-testid="batch-add">{r.with === 'concentrate' ? `${r.addMl} mL` : r.spoons === null ? gramsText(r.scaleGrams) : r.spoons}</span>
          <span className="small muted" data-testid="batch-add-note">
            {r.with === 'concentrate'
              ? 'Measured in a syringe or a marked cup.'
              : r.spoons === null
                ? `On a kitchen scale${r.scoops ? `, or ${levelScoops(r.scoops)} from the can` : ''}.`
                : `Level and unpacked${r.scoops ? ` (${r.scoops})` : ''}, or ${gramsText(r.scaleGrams)} on a scale.`}
          </span>
          {fit ? (
            <span className="batch-fit">
              <span className="small" data-testid="batch-fit">
                {keep
                  ? `No scale? ${formatMl(fit.sizeMl, unit)} of milk takes exactly ${fit.scoops} level scoop${fit.scoops === 1 ? '' : 's'} from the can.`
                  : `No scale? ${batch.pours.length} bottles of ${formatMl(fit.sizeMl, unit)} take exactly ${fit.scoops} level scoop${fit.scoops === 1 ? '' : 's'} from the can.`}
              </span>
              <button type="button" className="link-btn" onClick={() => onSize(fit.sizeMl)}>
                {keep ? 'Make it' : 'Make them'} {formatMl(fit.sizeMl, unit)}
              </button>
            </span>
          ) : null}
        </span>
        <StepPic of="scoop" />
      </li>
      <li className="batch-step">
        <span className="batch-n" aria-hidden>3</span>
        <span className="batch-main">
          <span className="batch-do">{powder?.mixNote ?? 'Shake or swirl until nothing is left on the bottom.'}</span>
        </span>
        <StepPic of="shake" />
      </li>
      <li className="batch-step">
        <span className="batch-n" aria-hidden>4</span>
        <span className="batch-main">
          {keep ? (
            <>
              <span className="batch-do">Keep it cold, and pour each bottle from it. It comes to</span>
              <span className="batch-big" data-testid="batch-holds">{formatMl(batch.ml, unit)}</span>
            </>
          ) : (
            <>
              <span className="batch-do">{same ? `Pour into each of the ${pours.length} bottles` : 'Pour each bottle to the amount beside its spot'}</span>
              {same ? <span className="batch-big" data-testid="batch-pour">{pours[0]}</span> : null}
            </>
          )}
        </span>
        <StepPic of={keep ? 'fridge' : 'bottles'} />
      </li>
    </ol>
  )
}

/** What to stir into one premade bottle, or that the bottle is too small to measure for. */
function FortifyStep({ ml, fortify }: { ml: number; fortify: FortifySettings }) {
  const r = recipeFor(ml, fortify)
  return (
    <span className={r.tooSmall ? 'xs text-pumping' : 'xs night-plan-mix'}>
      {r.tooSmall ? `Too little milk to measure ${strengthText(fortify.kcalPerOz)} for; make it bigger or mix a batch.` : `Add ${recipeText(r)}`}
    </span>
  )
}
