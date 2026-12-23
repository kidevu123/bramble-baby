import type { CSSProperties } from 'react'

/** How full a premade bottle is drawn: against the fullest one on the shelf, which stops short of the brim. */
export function bottleLevel(ml: number, fullestMl: number): CSSProperties {
  const share = fullestMl > 0 ? Math.min(1, Math.max(0, ml / fullestMl)) : 0
  return { '--level': `${Math.round(12 + share * 70)}%` } as CSSProperties
}
