import { useMutation } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { About } from '../../components/ui/About'
import { Button } from '../../components/ui/Button'
import { FieldGroup } from '../../components/ui/Field'
import { Segmented } from '../../components/ui/Segmented'
import { Sheet } from '../../components/ui/Sheet'
import { useInvalidateMilk, useMilkWindows } from '../../hooks/useMilk'
import { describeApiError } from '../../lib/api/client'
import { companion, type MilkBag } from '../../lib/api/companion'
import type { Id } from '../../lib/api/types'
import { batchFor, FORTIFIED_KEEP_HOURS, type FortifySettings } from '../../lib/fortify'
import { bagStamp, expectedExpiry, formatMl, newClientKey, nightBottleSources, planBatch, toMl } from '../../lib/milk'
import { parseDate } from '../../lib/time'
import { convertVolume, volumeLabel, type VolumeUnit } from '../../lib/units'
import { useFormulaMake, type FormulaKitchen } from './FormulaMake'
import { AmountStepper, JugPic, Tag } from './MilkKit'
import { BatchSteps, SourceList } from './NightBottlesSheet'
import { RecipeFold } from './Recipe'
import './milk.css'

/**
 * A batch mixed ahead: milk from the fridge bags poured into ONE container (the milk that has to go first going
 * first), the formula measured once, and the container kept cold. The recipe is the point of the sheet, so it is
 * always for the amount typed, whatever the stash holds: with less milk in the stash than that (or none, away from
 * home with nothing logged) the measure still shows, and only the making waits until the stash covers the batch. Nothing is split into bottles: each feed pours what
 * she wants from it (the bottle sheet offers the batch), and the rest stays. The milk leaves the bags when the batch
 * is made. Fortified, it keeps 24 hours from now; what is left after that is thrown away, so the sheet starts on about
 * a day of bottles and says so when the batch is bigger than that.
 */
export function BatchSheet({ open, child, name, bags, unit, now, dayMl, fortify = null, formula, onClose }: { open: boolean; child: Id; /** The child's first name, for the day's-worth line. */ name: string; bags: MilkBag[]; unit: VolumeUnit; now: Date; /** What she takes by bottle in a day, mL (the stash runway's figure); null when not known. */ dayMl: number | null; /** The household's fortification (Settings › Calories & fortifying): offered, and on by default. */ fortify?: FortifySettings | null; /** Formula made with water instead, for a household that feeds it. */ formula: FormulaKitchen; onClose: () => void }) {
  const invalidate = useInvalidateMilk()
  const windows = useMilkWindows()
  const all = useMemo(() => nightBottleSources(bags, now), [bags, now])
  const [what, setWhat] = useState<'milk' | 'formula'>('milk')
  const milkAble = all.length > 0 || Boolean(fortify)
  const mixing = formula.offered && (what === 'formula' || !milkAble)
  const formulaMake = useFormulaMake({ kind: 'batch', open: open && mixing, child, unit, now, spots: [], kitchen: formula, onClose })
  const frozen = bags.some((b) => b.status === 'stored' && b.location === 'freezer')
  const [milkText, setMilkText] = useState('')
  const [left, setLeft] = useState<Set<Id>>(() => new Set())
  const [fortified, setFortified] = useState<'plain' | 'fortified'>('plain')
  // One key for this sitting: a retry (a dropped answer, a second tap) returns the batch already made.
  const key = useRef<string | null>(null)
  /** A volume in the phone's unit, never rounded up past what there is. */
  const shown = (ml: number) => String(unit === 'oz' ? Math.floor(convertVolume(ml, 'ml', 'oz') * 10) / 10 : Math.floor(ml))
  useEffect(() => {
    if (!open) return
    const holds = all.reduce((s, b) => s + b.remaining_ml, 0)
    // About a day of bottles when that is known, since a fortified batch keeps a day; never more than the bags hold.
    // With no fridge milk in the stash the sheet is the recipe alone: a day of bottles, or nothing typed yet.
    setMilkText(holds >= 1 ? shown(dayMl && dayMl > 0 ? Math.min(holds, dayMl) : holds) : dayMl && dayMl > 0 ? shown(dayMl) : '')
    setLeft(new Set())
    setWhat('milk')
    setFortified(fortify ? 'fortified' : 'plain')
    key.current = null
    // Opening the sheet sets it up once; the stash ticking under it must not reset what was typed.
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const sources = all.filter((b) => !left.has(b.id))
  const holds = sources.reduce((s, b) => s + b.remaining_ml, 0)
  const milkMl = toMl(Number(milkText) || 0, unit)
  const plan = planBatch(sources, milkMl)
  const mix = fortified === 'fortified' && fortify ? fortify : null
  // The recipe is for what was typed (what is in the container), never cut down to what the stash happens to hold.
  const batch = mix && milkMl > 0 ? batchFor([milkMl], mix) : null
  const tooSmall = Boolean(batch?.recipe.tooSmall)
  /** The stash covers the batch, so it can be made (and counted down as bottles are poured). */
  const covered = plan.takes.length > 0 && !plan.short
  const goodUntil = () => {
    const pumped = Math.min(...plan.takes.map((t) => parseDate(t.bag.pumped_at).getTime()))
    const thawed = plan.takes.filter((t) => t.bag.thawed && t.bag.thawed_at).map((t) => parseDate(t.bag.thawed_at!).getTime())
    const milk = expectedExpiry({ pumpedAt: new Date(pumped), location: 'fridge', thawedAt: thawed.length ? new Date(Math.min(...thawed)) : null }, windows)
    return mix ? new Date(Math.min(milk.getTime(), now.getTime() + FORTIFIED_KEEP_HOURS * 3_600_000)) : milk
  }
  /** Bigger than she drinks while it keeps: the rest would be poured away. */
  const overADay = mix !== null && dayMl !== null && dayMl > 0 && milkMl > dayMl * 1.15

  const make = useMutation({
    mutationFn: () => {
      key.current ??= newClientKey()
      const base = { child, windows, client_key: key.current, takes: plan.takes.map((t) => ({ bag: t.bag.id, amount_ml: t.ml })) }
      // What the formula adds to the container: in the batch, not from a bag.
      return companion.milk.makeBatch(mix && batch ? { ...base, kcal_per_oz: mix.kcalPerOz, added_ml: Math.max(0, Math.round((batch.ml - milkMl) * 10) / 10) } : base)
    },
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

  return (
    <Sheet
      kind="bottle"
      open={open}
      title="Make a batch"
      onClose={onClose}
      footer={mixing ? formulaMake.footer : (
        <Button size="lg" block onClick={() => make.mutate()} loading={make.isPending} disabled={!covered || tooSmall}>
          {covered ? `Make the batch · ${formatMl(batch ? batch.ml : plan.ml, unit)}` : 'Make the batch'}
        </Button>
      )}
    >
      {formula.offered && milkAble ? (
        <Segmented
          label="What goes in"
          options={[
            { value: 'milk', label: 'Breast milk' },
            { value: 'formula', label: 'Formula' },
          ]}
          value={what}
          onChange={setWhat}
        />
      ) : null}
      {mixing ? (
        formulaMake.body
      ) : !milkAble ? (
        <p className="small muted">No milk in the fridge to pour from. {frozen ? 'Thaw a bag in the fridge first; frozen milk is not used.' : 'Add milk to the stash first.'}</p>
      ) : (
        <>
          <section className="make-card is-batch" aria-label="The batch">
            <JugPic ml={milkMl} fullMl={Math.max(holds, milkMl, 1)} className="make-jug" />
            <AmountStepper label="Milk in the batch" unit={unit} step={unit === 'oz' ? 0.5 : 10} value={milkText} onChange={setMilkText} />
            {covered ? (
              <div className="milk-tags">
                <Tag clock testId="batch-until">
                  Good until {bagStamp(goodUntil(), now, { today: '' })}
                </Tag>
              </div>
            ) : null}
          </section>
          {fortify ? (
            <Segmented
              label="Fortify the batch"
              options={[
                { value: 'fortified', label: `Fortified · ${fortify.kcalPerOz}` },
                { value: 'plain', label: 'Plain milk' },
              ]}
              value={fortified}
              onChange={setFortified}
            />
          ) : null}
          {batch ? (
            <BatchSteps keep batch={batch} fortify={mix!} unit={unit} sizeMl={milkMl} onSize={(ml) => setMilkText(String(unit === 'oz' ? Math.round(convertVolume(ml, 'ml', 'oz') * 10) / 10 : Math.round(ml)))} />
          ) : milkMl > 0 ? (
            <p className="small" data-testid="batch-plain">
              Pour {formatMl(milkMl, unit)} into one container and keep it cold. Each bottle is poured from it.
            </p>
          ) : (
            <p className="small text-health" role="alert">
              Enter how much milk goes in the batch.
            </p>
          )}
          {/* The recipe above is for what was typed. Making the batch needs that milk in the stash, to count it down. */}
          {milkMl >= 1 && !covered ? (
            <div className="batch-short" role="status" data-testid="batch-short">
              <span className="small text-pumping">
                {holds >= 1
                  ? `${mix ? 'The recipe is for the' : 'That is'} ${formatMl(milkMl, unit)} you typed. The stash has ${formatMl(holds, unit)} of fridge milk${left.size ? ' in the bags left in' : ''}: add the rest with Add milk so Bramble can keep count of it, or make the batch smaller.`
                  : `${mix ? 'This is the recipe only.' : 'Nothing to make yet.'} No fridge milk is in the stash${left.size ? ' in the bags left in' : ''}, so there is nothing for Bramble to keep count of. Add the milk with Add milk first, then make the batch.`}
              </span>
              {holds >= 1 ? (
                <button type="button" className="link-btn" onClick={() => setMilkText(shown(holds))}>
                  Make it {shown(holds)} {volumeLabel(unit)}
                </button>
              ) : null}
            </div>
          ) : null}
          {overADay ? (
            <p className="small text-pumping" role="status" data-testid="batch-over">
              That is more than {name} takes by bottle in a day (about {formatMl(dayMl!, unit)}). A fortified batch keeps {FORTIFIED_KEEP_HOURS} hours; what is left after that is thrown away.
            </p>
          ) : null}
          {milkMl > 0 && !tooSmall ? <p className="small muted">Pour into a clean bottle each time. What she leaves in the bottle is thrown away, never poured back.</p> : null}
          {all.length ? (
            <FieldGroup title="Poured from" hint={`Soonest to expire first. Tap a bag to leave it out.${frozen ? ' Frozen milk is not used: thaw it in the fridge first.' : ''}`}>
              <SourceList all={all} left={left} takes={plan.takes} unit={unit} now={now} onToggle={toggle} />
            </FieldGroup>
          ) : null}
          <div className="sheet-folds">
            <About label="About a batch">
              <p>
                {mix
                  ? `A fortified batch keeps ${FORTIFIED_KEEP_HOURS} hours from now (sooner if its milk runs out first) and is never frozen.`
                  : "A plain batch is good until its oldest milk's fridge time ends."}
              </p>
              <p>When she is hungry, open Bottle, tap the batch and set what she drank: only that comes out of it.</p>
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
