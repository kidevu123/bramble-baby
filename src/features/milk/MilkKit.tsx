import type { CSSProperties, ReactNode } from 'react'
import { CalendarClockIcon, CheckIcon, ChevronRightIcon } from '../../components/icons'
import { formatMl, NIGHT_SPOTS } from '../../lib/milk'
import { volumeLabel, type VolumeUnit } from '../../lib/units'
import { bottleLevel } from './bottle-level'
import './milk.css'

/**
 * The pieces the milk sheets are built from (a bag, a batch, a premade bottle, and the sheets that make them), so
 * they look like one family with the shelf on the Stash tab: a picture of the container filled to what it holds,
 * the amount large with − and + beside it, rows to pick from, and rows to act with.
 */

const share = (ml: number, fullMl: number) => (fullMl > 0 ? Math.min(1, Math.max(0, ml / fullMl)) : 0)

/** A measuring jug filled to its share. */
export function JugPic({ ml, fullMl, className = '' }: { ml: number; fullMl: number; className?: string }) {
  const top = 88 - share(ml, fullMl) * 66
  return (
    <svg className={`milk-pic ${className}`} viewBox="0 0 96 96" aria-hidden>
      <path className="pic-line" d="M70 32h8a10 10 0 0 1 10 10v16a10 10 0 0 1-10 10h-8" strokeWidth={6} />
      <path className="pic-glass" d="M8 10h64v70a10 10 0 0 1-10 10H26a10 10 0 0 1-10-10V24Z" />
      <clipPath id={`jug-${Math.round(top * 10)}`}>
        <path d="M8 10h64v70a10 10 0 0 1-10 10H26a10 10 0 0 1-10-10V24Z" />
      </clipPath>
      {ml >= 1 ? <rect className="pic-milk" x="6" y={top} width="68" height="90" clipPath={`url(#jug-${Math.round(top * 10)})`} /> : null}
      <path className="pic-mark" d="M60 30h12M64 44h8M60 58h12M64 72h8" />
    </svg>
  )
}

/** A milk bag, zip at the top, filled to what is left in it. */
export function BagPic({ ml, fullMl, className = '' }: { ml: number; fullMl: number; className?: string }) {
  const top = 88 - share(ml, fullMl) * 50
  const body = 'M20 4h56v18l-3 3 3 3v52a12 12 0 0 1-12 12H32a12 12 0 0 1-12-12V28l3-3-3-3Z'
  return (
    <svg className={`milk-pic ${className}`} viewBox="0 0 96 96" aria-hidden>
      <path className="pic-glass" d={body} />
      <clipPath id={`bag-${Math.round(top * 10)}`}>
        <path d={body} />
      </clipPath>
      {ml >= 1 ? <rect className="pic-milk" x="14" y={top} width="68" height="90" clipPath={`url(#bag-${Math.round(top * 10)})`} /> : null}
      <path className="pic-zip" d="M27 12h42M27 19h42" />
    </svg>
  )
}

/** One bottle off the shelf, as the Stash tab draws it: its spot on it, filled to its level. */
export function BottlePic({ spot, level, state = 'ok' }: { spot: number | null; level: CSSProperties; state?: string }) {
  return (
    <span className={`spot is-filled is-pic state-${state}`} style={level} aria-hidden>
      {spot ? <span className="spot-num">{spot}</span> : null}
    </span>
  )
}

/** The fridge shelf while bottles are being made: tap the bottles for how many, and they stand filled to what each will hold. */
export function MakingShelf({ spots, count, fills, full = 0, unit, onCount }: { /** The free spots, in order. */ spots: number[]; count: number; /** What each bottle will hold, mL, in the order of the spots. */ fills: number[]; /** What a full one holds, when the last is short. */ full?: number; unit: VolumeUnit; onCount: (n: number) => void }) {
  const fullest = Math.max(full, ...fills)
  return (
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
            onClick={() => onCount(n)}
          >
            <span className="spot-num">{spot}</span>
            <span className="spot-vol">{ml === undefined ? 'tap' : formatMl(ml, unit)}</span>
          </button>
        )
      })}
    </div>
  )
}

/** The small drawings beside the steps of a recipe. */
export function StepPic({ of }: { of: 'pour' | 'scoop' | 'shake' | 'bottles' | 'fridge' }) {
  if (of === 'pour') return <JugPic ml={6} fullMl={10} className="step-pic" />
  return (
    <svg className="milk-pic step-pic" viewBox="0 0 96 96" aria-hidden>
      {of === 'scoop' ? (
        <>
          <path className="pic-line" d="M58 58 86 78" strokeWidth={9} />
          <path className="pic-milk" d="M12 46c4-14 14-10 18-18 6-10 18-2 20 6 8 0 10 6 12 12Z" />
          <path className="pic-glass" d="M8 46h58a29 29 0 0 1-58 0Z" />
        </>
      ) : of === 'shake' ? (
        <>
          <g transform="rotate(18 48 50)">
            <rect className="pic-cap" x="37" y="10" width="22" height="11" rx="4" />
            <rect className="pic-glass" x="30" y="21" width="36" height="62" rx="10" />
            <path className="pic-milk" d="M31.5 44q8-7 16.5 0t16.5 0v29a8.5 8.5 0 0 1-8.5 8.5H40a8.5 8.5 0 0 1-8.5-8.5Z" />
          </g>
          <path className="pic-mark" d="M16 30q-7 12-1 25M82 44q6 13-2 25" strokeWidth={4} />
        </>
      ) : of === 'fridge' ? (
        <>
          <rect className="pic-glass" x="20" y="6" width="56" height="84" rx="10" />
          <path className="pic-mark" d="M20 36h56M30 16v10M30 46v18" strokeWidth={4} />
          <rect className="pic-milk" x="44" y="52" width="20" height="28" rx="5" />
          <rect className="pic-cap" x="48" y="45" width="12" height="7" rx="2.5" />
        </>
      ) : (
        [4, 36, 68].map((x) => (
          <g key={x}>
            <rect className="pic-cap" x={x + 5} y="22" width="14" height="8" rx="3" />
            <rect className="pic-glass" x={x} y="30" width="24" height="48" rx="7" />
            <path className="pic-milk" d={`M${x + 1.5} 46h21v24a6 6 0 0 1-6 6h-9a6 6 0 0 1-6-6Z`} />
          </g>
        ))
      )}
    </svg>
  )
}

/** A short fact on a tag. `clock` marks a deadline. */
export function Tag({ children, clock = false, tone, testId }: { children: ReactNode; clock?: boolean; tone?: 'soon' | 'expired'; testId?: string }) {
  return (
    <span className={`milk-tag${tone ? ` is-${tone}` : ''}`} data-testid={testId}>
      {clock ? <CalendarClockIcon /> : null}
      {children}
    </span>
  )
}

/** The amount a sheet turns on, large, typed or nudged a step at a time. */
export function AmountStepper({ label, unit, step, value, onChange }: { label: string; unit: VolumeUnit; step: number; value: string; onChange: (v: string) => void }) {
  const n = Number(value) || 0
  // A nudge lands on the round amounts: 92.1 goes to 95 or 90.
  const nudge = (by: 1 | -1) => {
    const next = by > 0 ? Math.floor(n / step + 1e-6) * step + step : Math.ceil(n / step - 1e-6) * step - step
    onChange(String(Math.max(0, Math.round(next * 100) / 100)))
  }
  return (
    <div className="amount-stepper">
      <button type="button" className="amount-nudge" onClick={() => nudge(-1)} disabled={n <= 0} aria-label={`${label}: ${step} ${volumeLabel(unit)} less`}>
        <span aria-hidden>−</span>
      </button>
      <label className="amount-main">
        <span className="muted amount-label" aria-hidden>
          {label}
        </span>
        <span className="amount-row">
          <input className="amount-input" type="number" inputMode="decimal" min={0} step="any" aria-label={`${label} in ${volumeLabel(unit)}`} placeholder="0" value={value} style={{ width: `${Math.max(1, value.length) + 0.4}ch` }} onChange={(e) => onChange(e.target.value)} />
          <span className="amount-unit" aria-hidden>
            {volumeLabel(unit)}
          </span>
        </span>
      </label>
      <button type="button" className="amount-nudge" onClick={() => nudge(1)} aria-label={`${label}: ${step} ${volumeLabel(unit)} more`}>
        <span aria-hidden>+</span>
      </button>
    </div>
  )
}

/** A row that is in or out with a tap: the amount, where it is from, and what is taken or how long it keeps. */
export function PickRow({ on, onToggle, name, title, sub, end }: { on: boolean; onToggle: () => void; name: string; title: ReactNode; sub: ReactNode; end: ReactNode }) {
  return (
    <li>
      <button type="button" className={`night-source${on ? '' : ' is-out'}`} aria-pressed={on} aria-label={name} onClick={onToggle}>
        <span className={`bag-check${on ? ' on' : ''}`} aria-hidden>
          {on ? <CheckIcon /> : null}
        </span>
        <span className="grow night-source-main">
          <span className="night-source-title">{title}</span>
          <span className="xs muted">{sub}</span>
        </span>
        <span className="xs night-source-use">{end}</span>
      </button>
    </li>
  )
}

/** What can be done with it, one row each; `opens` marks the ones that ask or show something first. */
export function ActionRow({ icon, tone = '', opens = false, danger = false, onClick, disabled, children, testId }: { icon: ReactNode; /** A place's own colour (the key on the Stash tab). */ tone?: string; opens?: boolean; danger?: boolean; onClick: () => void; disabled?: boolean; children: ReactNode; testId?: string }) {
  return (
    <button type="button" className={`act-row${danger ? ' is-danger' : ''}`} onClick={onClick} disabled={disabled} data-testid={testId}>
      <span className={`act-icon ${tone}`} aria-hidden>
        {icon}
      </span>
      <span className="grow">{children}</span>
      {opens ? <ChevronRightIcon className="act-chev" aria-hidden /> : null}
    </button>
  )
}

/** A line of what is known about it: the word on the left, the fact on the right. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="fact">
      <span className="muted">{label}</span>
      <span className="fact-value">{children}</span>
    </div>
  )
}

/** The companion's note on something made ahead: what it was poured from, and anything set by hand after. */
export function madeFrom(notes: string | null | undefined): { from: string[]; rest: string[] } {
  const lines = (notes ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
  const first = lines.find((l) => l.startsWith('From '))
  return {
    from: first ? first.slice(5).split(/, (?=[\d.]+ m?[lLoz])/).map((l) => l.replace(' of bag ', ' · ')) : [],
    // The strength is said beside the amount.
    rest: lines.filter((l) => l !== first && !/^Fortified to /.test(l)),
  }
}
