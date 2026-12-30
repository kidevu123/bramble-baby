import { useState } from 'react'
import { About } from '../../components/ui/About'
import { Button } from '../../components/ui/Button'
import { FieldGroup, PillChoice, TextField } from '../../components/ui/Field'
import { Sheet } from '../../components/ui/Sheet'
import { useChildren } from '../../hooks/useChildren'
import { useChildSettings } from '../../hooks/useChildSettings'
import { usePrefs } from '../../hooks/usePrefs'
import { calorieTracking } from '../../lib/calories'
import { FORMULA_KCAL_PER_OZ } from '../../lib/fortify'
import { formulaMix, formulaProblem, NAMED_FORMULAS, type FormulaSettings } from '../../lib/formula'
import { formatMl, toMl } from '../../lib/milk'
import { convertVolume, volumeLabel } from '../../lib/units'

/** Settings › Formula: which formula the household mixes, for bottles and batches made ahead with it. Opened in place from those sheets too. */
export function FormulaSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { child } = useChildren()
  const { settings, update } = useChildSettings(child?.id ?? null)
  if (!child) return null
  return (
    <Sheet open={open} title="Formula" kind="bottle" onClose={onClose}>
      <FormulaEditor
        saved={settings.formula ?? null}
        kcal={calorieTracking(settings)?.formulaKcal ?? FORMULA_KCAL_PER_OZ}
        onSave={(formula) => {
          update({ formula })
          onClose()
        }}
      />
    </Sheet>
  )
}

const OPTIONS = [...NAMED_FORMULAS.map((p) => ({ value: p.id, label: p.name })), { value: 'can', label: 'Another can' }, { value: 'ready', label: 'Ready to feed' }]

function FormulaEditor({ saved, kcal, onSave }: { saved: FormulaSettings | null; kcal: number; onSave: (f: FormulaSettings | null) => void }) {
  const unit = usePrefs().prefs.units.volume
  const [kind, setKind] = useState(saved?.kind ?? '')
  // The water of another strength is not offered again: it has to be read off the recipe for this one.
  const [water, setWater] = useState(saved?.waterMl && (saved.waterKcal ?? FORMULA_KCAL_PER_OZ) === kcal ? String(Math.round(convertVolume(saved.waterMl, 'ml', unit) * (unit === 'oz' ? 100 : 1)) / (unit === 'oz' ? 100 : 1)) : '')
  const [grams, setGrams] = useState(saved?.scoopG ? String(saved.scoopG) : '')
  const draft: FormulaSettings | null = kind ? { kind, ...(kind === 'can' ? { waterMl: water ? toMl(Number(water), unit) : null, waterKcal: kcal, scoopG: Number(grams) || null } : {}) } : null
  const problem = draft ? formulaProblem(draft, kcal) : null
  const mix = formulaMix(draft, kcal)
  const stronger = kcal > FORMULA_KCAL_PER_OZ
  return (
    <div className="stack">
      <FieldGroup title="Which formula">
        <PillChoice label="Which formula" value={kind} onChange={setKind} options={OPTIONS} />
      </FieldGroup>
      {kind === 'can' ? (
        <FieldGroup title="From the can" hint={stronger ? `Your formula is mixed to ${kcal} kcal/oz (Settings › Calories & fortifying), so take the water from the doctor's recipe, not the can.` : 'The mixing table on the can says it.'}>
          <div className="value-pair">
            <TextField label={`Water for 1 scoop (${volumeLabel(unit)})`} type="number" inputMode="decimal" min={0} step="any" value={water} onChange={(e) => setWater(e.target.value)} />
            <TextField label="Grams in 1 scoop" type="number" inputMode="decimal" min={0} step="any" value={grams} placeholder="optional" onChange={(e) => setGrams(e.target.value)} />
          </div>
        </FieldGroup>
      ) : null}
      {mix && !mix.ready ? (
        <p className="small" data-testid="formula-measure">
          <span className="strong">1 level scoop to {formatMl(mix.waterMl, unit)} of water</span>
          {stronger ? `, for ${kcal} kcal/oz. Check it against the doctor's recipe before the first bottle.` : kind === 'can' ? '.' : '. Check it against your can: if the can says something else, pick Another can and type what it says.'}
        </p>
      ) : null}
      {kind === 'ready' ? <p className="small">Nothing to mix: Bramble keeps count of the bottles and their 24 hours.</p> : null}
      {problem ? (
        <p className="small text-health" role="status">
          {problem}
        </p>
      ) : null}
      <About label="About the formula">
        <p>
          It is for bottles and batches made ahead with formula alone, on the Stash tab. The formulas by name are the ones whose maker&apos;s own sheets Bramble was checked against; any other
          can is typed in, because some take a scoop to 30 mL and some to 60.
        </p>
        <p>Formula is never mixed weaker to make it last, or stronger without the doctor.</p>
      </About>
      <Button size="lg" block disabled={!draft || problem !== null} onClick={() => onSave(draft)}>
        Save
      </Button>
      {saved ? (
        <Button variant="ghost" block onClick={() => onSave(null)}>
          We don&apos;t use formula
        </Button>
      ) : null}
    </div>
  )
}
