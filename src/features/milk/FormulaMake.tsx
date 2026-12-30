import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { About } from '../../components/ui/About'
import { Button } from '../../components/ui/Button'
import { Segmented } from '../../components/ui/Segmented'
import { useInvalidateMilk } from '../../hooks/useMilk'
import { describeApiError } from '../../lib/api/client'
import { companion } from '../../lib/api/companion'
import type { Id } from '../../lib/api/types'
import { gramsText } from '../../lib/fortify'
import { FORMULA_KEEP_HOURS, formulaMix, formulaProblem, formulaRecipe, mixText, scoopsText, wholeScoops, type FormulaMix, type FormulaSettings } from '../../lib/formula'
import { bagStamp, formatMl, newClientKey, toMl } from '../../lib/milk'
import { convertVolume, volumeLabel, type VolumeUnit } from '../../lib/units'
import { FormulaSheet } from '../more/FormulaSheet'
import { AmountStepper, JugPic, MakingShelf, StepPic, Tag } from './MilkKit'

/** What the two sheets that make milk ahead need to know to offer formula. */
export interface FormulaKitchen {
  /** The household feeds formula: it is set up in Settings, or a formula bottle was logged lately. */
  offered: boolean
  settings: FormulaSettings | null
  /** What it mixes formula to (20 unless the doctor gave a stronger recipe). */
  kcal: number
  /** Under 2 months or born early: CDC has the powder mixed with water that has just boiled. */
  careful: boolean
  /** A usual formula bottle, mL, and a day of them. */
  typicalMl: number | null
  dayMl: number | null
}

/** Never broken between the number and its unit. */
const grams = (g: number) => gramsText(g).replace(' ', '\u00a0')

/**
 * Formula made ahead with water, inside Make premade bottles and Make a batch: the water first, then whole level scoops,
 * both worked out for all of it at once or for each bottle, and kept a day from now. Nothing leaves the stash. The amount
 * typed is water, because that is what is measured; what it comes to with the powder in is what is kept and fed.
 * Returns the sheet's body and its button, so the sheet around it stays one sheet when the family switches.
 */
export function useFormulaMake({ kind, open, child, unit, now, spots, kitchen, onClose }: { kind: 'bottles' | 'batch'; open: boolean; child: Id; unit: VolumeUnit; now: Date; spots: number[]; kitchen: FormulaKitchen; onClose: () => void }): { body: ReactNode; footer: ReactNode } {
  const invalidate = useInvalidateMilk()
  const mix = formulaMix(kitchen.settings, kitchen.kcal)
  const batch = kind === 'batch'
  const [text, setText] = useState('')
  const [count, setCount] = useState(1)
  const [how, setHow] = useState<'together' | 'each'>('together')
  const [choosing, setChoosing] = useState(false)
  const keys = useRef<Map<number, string>>(new Map())
  /** An amount in the phone's unit, as round as it can be with the scoops still whole: a label's 60 mL is 2 oz, not 2.03. */
  const shown = (ml: number, m: FormulaMix, of: number) => {
    if (unit === 'ml') return String(Math.round(ml))
    const oz = [2, 10, 100].map((steps) => Math.round(convertVolume(ml, 'ml', 'oz') * steps) / steps)
    return String(oz.find((v) => m.ready || (v > 0 && formulaRecipe(toMl(v, 'oz') * of, m).scoops)) ?? oz[2])
  }
  // Set up when it opens, and again when the formula is chosen from inside it: a usual bottle in whole scoops.
  const setup = mix ? `${mix.name}/${mix.waterMl}` : ''
  useEffect(() => {
    if (!open || !mix) return
    const usual = batch ? (kitchen.dayMl ?? 480) : (kitchen.typicalMl ?? 120)
    setText(shown(mix.ready ? usual : wholeScoops(usual, 1, mix).eachMl, mix, 1))
    setCount(Math.max(1, spots.length))
    setHow('together')
    keys.current = new Map()
  }, [open, setup]) // eslint-disable-line react-hooks/exhaustive-deps

  const n = batch ? 1 : Math.min(count, spots.length)
  const each = toMl(Number(text) || 0, unit)
  const together = !batch && n > 1 && how === 'together' && !mix?.ready
  /** What is measured in one go: everything, or one bottle's. */
  const recipe = mix && each > 0 ? formulaRecipe(together ? each * n : each, mix) : null
  const perMl = recipe ? Math.round(together ? recipe.ml / n : recipe.ml) : 0
  const measured = recipe !== null && n > 0 && (mix!.ready || recipe.scoops !== null || recipe.grams !== null)
  const fit = mix && !mix.ready && recipe && recipe.scoops === null ? wholeScoops(each, together ? n : 1, mix) : null
  const fitText = fit ? shown(fit.eachMl, mix!, together ? n : 1) : ''
  const until = new Date(now.getTime() + FORMULA_KEEP_HOURS * 3_600_000)

  const make = useMutation({
    mutationFn: async () => {
      const key = (i: number) => {
        if (!keys.current.has(i)) keys.current.set(i, newClientKey())
        return keys.current.get(i)!
      }
      const what = { formula_ml: perMl, mix: mixText(each, mix!, unit), ...(mix!.kcalPerOz > 20 ? { kcal_per_oz: mix!.kcalPerOz } : {}) }
      if (batch) await companion.milk.makeBatch({ child, client_key: key(0), ...what })
      else await companion.milk.makeBottles({ child, bottles: spots.slice(0, n).map((spot, i) => ({ spot, client_key: key(i), ...what })) })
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

  const settings = <FormulaSheet open={choosing} onClose={() => setChoosing(false)} />
  if (!mix) {
    return {
      footer: (
        <Button size="lg" block onClick={() => setChoosing(true)}>
          Choose your formula
        </Button>
      ),
      body: (
        <>
          <p className="small" data-testid="formula-unset">
            {kitchen.settings ? formulaProblem(kitchen.settings, kitchen.kcal) : 'Say which formula you use once, and Bramble works out the water and the scoops for any number of bottles.'}
          </p>
          {settings}
        </>
      ),
    }
  }

  const over = batch && kitchen.dayMl !== null && perMl > kitchen.dayMl * 1.25
  return {
    footer: (
      <Button size="lg" block onClick={() => make.mutate()} loading={make.isPending} disabled={!measured}>
        {batch ? `Make the batch${measured ? ` · ${formatMl(perMl, unit)}` : ''}` : `Make ${n} bottle${n === 1 ? '' : 's'}`}
      </Button>
    ),
    body: (
      <>
        <section className={`make-card${batch ? ' is-batch' : ''}`} aria-label={batch ? 'The batch' : 'The bottles'}>
          {batch ? <JugPic ml={perMl} fullMl={Math.max(perMl * 1.1, 1)} className="make-jug" /> : <MakingShelf spots={spots} count={n} fills={spots.slice(0, n).map(() => perMl)} unit={unit} onCount={setCount} />}
          <AmountStepper
            label={mix.ready ? (batch ? 'Formula in the batch' : 'Each bottle') : batch ? 'Water in the batch' : 'Water in each bottle'}
            unit={unit}
            step={mix.ready ? (unit === 'oz' ? 0.5 : 10) : Number(shown(mix.waterMl, mix, 1))}
            value={text}
            onChange={setText}
          />
          <div className="milk-tags">
            <Tag clock testId="formula-until">
              Good until {bagStamp(until, now, { today: '' })}
            </Tag>
            {mix.kcalPerOz > 20 ? <Tag>{mix.kcalPerOz} kcal/oz</Tag> : null}
          </div>
        </section>
        {!batch && n > 1 && !mix.ready ? (
          <div className="mix-choices">
            <Segmented
              label="How to mix them"
              options={[
                { value: 'together', label: 'All together' },
                { value: 'each', label: 'Bottle by bottle' },
              ]}
              value={how}
              onChange={setHow}
            />
          </div>
        ) : null}
        {kitchen.careful && !mix.ready ? (
          <p className="small strong text-pumping" data-testid="formula-careful">
            Under 2 months or born early, CDC says: boil the water, wait about 5 minutes, then mix, and let it cool before it is fed.
          </p>
        ) : null}
        {!recipe ? (
          <p className="small text-health" role="alert">
            Enter how much {mix.ready ? 'formula' : 'water'} goes in {batch ? 'the batch' : 'each bottle'}.
          </p>
        ) : mix.ready ? null : (
          <ol className="batch-steps" aria-label="How to mix it" data-testid="formula-steps">
            <Step n={1} pic="pour" say={together || batch ? 'Measure the water first' : 'Water first, in each bottle'} big={formatMl(together ? each * n : each, unit)} testId="formula-water" />
            <Step
              n={2}
              pic="scoop"
              say={`Then the ${mix.name}${!together && n > 1 ? ', in each' : ''}`}
              big={recipe.scoops ? scoopsText(recipe.scoops) : recipe.grams ? grams(recipe.grams) : 'Not whole scoops'}
              testId="formula-add"
            >
              <span className="small muted">{recipe.scoops ? `The scoop from this can${recipe.grams ? `, or ${grams(recipe.grams)} on a scale` : ''}.` : recipe.grams ? 'On a kitchen scale.' : 'Never part of a scoop.'}</span>
              {fit ? (
                <span className="batch-fit">
                  <span className="small" data-testid="formula-fit">
                    {fitText} {volumeLabel(unit)} of water{together ? ' in each' : ''} takes exactly {scoopsText(fit.scoops)}.
                  </span>
                  <button type="button" className="link-btn" onClick={() => setText(fitText)}>
                    Make it {fitText} {volumeLabel(unit)}
                  </button>
                </span>
              ) : null}
            </Step>
            <Step n={3} pic="shake" say={mix.mixNote ?? 'Shake or stir until no powder is left on the bottom.'} />
            {together ? (
              <Step n={4} pic="bottles" say={`Pour into each of the ${n} bottles, then the fridge`} big={formatMl(perMl, unit)} testId="formula-pour" />
            ) : (
              <Step n={4} pic="fridge" say={n > 1 ? 'Into the fridge. Each comes to' : 'Into the fridge. It comes to'} big={formatMl(perMl, unit)} testId="formula-pour" />
            )}
          </ol>
        )}
        {mix.ready ? (
          <p className="small">Pour it as it is. Check the container for how long it keeps once open: if that is sooner, it wins.</p>
        ) : (
          <p className="small muted" data-testid="formula-rule">
            Always the can&apos;s own measure: more water underfeeds, less is hard on a baby&apos;s kidneys.
          </p>
        )}
        {over ? (
          <p className="small text-pumping" role="status">
            That is more than a usual day of formula (about {formatMl(kitchen.dayMl!, unit)}). What is left after {FORMULA_KEEP_HOURS} hours is thrown away.
          </p>
        ) : null}
        <div className="sheet-folds">
          <About label="About formula made ahead">
            <p>
              CDC: use it within 2 hours of mixing, or put it in the fridge at once and use it within {FORMULA_KEEP_HOURS} hours. Once a feed begins, use it within an hour and throw away what is
              left in the bottle. Never warm it in a microwave.
            </p>
            <p>
              Powder is not sterile. For a baby under 2 months, born early or with a weak immune system, CDC says to mix it with water that boiled about 5 minutes ago and to let it
              cool.
            </p>
            <p>It is logged as formula, and never shares a bottle with breast milk. For formula stirred into breast milk, turn on Fortifying in Settings › Calories &amp; fortifying.</p>
          </About>
          <button type="button" className="link-btn" onClick={() => setChoosing(true)}>
            Change the formula
          </button>
        </div>
        {make.isError ? (
          <p className="log-error" role="alert">
            {describeApiError(make.error)}
          </p>
        ) : null}
        {settings}
      </>
    ),
  }
}

function Step({ n, pic, say, big, testId, children }: { n: number; pic: Parameters<typeof StepPic>[0]['of']; say: string; big?: string; testId?: string; children?: ReactNode }) {
  return (
    <li className="batch-step">
      <span className="batch-n" aria-hidden>
        {n}
      </span>
      <span className="batch-main">
        <span className="batch-do">{say}</span>
        {big ? (
          <span className="batch-big" data-testid={testId}>
            {big}
          </span>
        ) : null}
        {children}
      </span>
      <StepPic of={pic} />
    </li>
  )
}
