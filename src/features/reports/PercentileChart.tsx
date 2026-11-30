import { useEffect, useId, useRef, useState } from 'react'
import type { PointText } from './charts'
import { CollapseIcon, ExpandIcon } from '../../components/icons'
import { linesAround } from './age-chart'
import { lineDomain } from './format'

export interface ChartLine {
  /** The percentile the line is drawn at. */
  p: number
  /** What it is called in the margin ("2" for the 2.3rd). */
  label: string
  strong: boolean
}

/** What a chart shows at one zoom: the stretch of x in view, where the curves are sampled, the ticks. */
export interface ChartView {
  x0: number
  x1: number
  /** The x at which each curve has a point: drawn smooth between them, on past the view and clipped. */
  samples: number[]
  ticks: { x: number; label: string }[]
  /** A dashed upright line (term, on the preterm chart). */
  marker?: number
}

/**
 * A growth chart the way the pediatrician's card draws it: percentile curves for the child's sex with the bands
 * between them shaded (the middle band green, out to the outer lines yellow, beyond them red), and the child's
 * measurements as dots on top. A tap reads a dot, a slide and the arrow keys move it. It opens on the whole chart;
 * the arrows button at its top zooms in to the child: as tall as the measurements and the lines around them
 * (`linesAround`), so a month of ounces is not lost in the whole chart's box.
 *
 * What runs along the bottom (months of age on the WHO standard, weeks of pregnancy on the preterm chart) and which
 * lines are drawn belong to the chart that uses this: `GrowthAgeChart`, `FentonChart`.
 */
export function PercentileChart({
  testId,
  label,
  lines,
  mid,
  points,
  view,
  valueAt,
  formatY,
  steps,
  describe,
  noun,
}: {
  /** `<testId>-chart` on the chart, `<testId>-zoom` on its button. */
  testId: string
  /** For a screen reader: "the growth chart". */
  label: string
  /** Low to high. */
  lines: ChartLine[]
  /** The two lines the green band lies between, by their `p`. */
  mid: [number, number]
  /** The measurements in view, already placed along x; `i` is what `describe` is asked for. */
  points: { i: number; x: number; y: number }[]
  view: (zoom: boolean) => ChartView
  /** The value on line `k` at `x`, in the phone's unit. */
  valueAt: (k: number, x: number) => number
  formatY: (v: number) => string
  steps?: number[]
  describe: (i: number) => PointText
  noun: string
}) {
  const [sel, setSel] = useState<number | null>(null)
  const [zoom, setZoom] = useState(false)
  const svgRef = useRef<SVGSVGElement>(null)
  const dragging = useRef(false)
  const clipId = `pc-clip-${useId().replace(/:/g, '')}`
  useEffect(() => {
    if (sel === null) return
    const away = (e: PointerEvent) => {
      if (!svgRef.current?.contains(e.target as Node)) setSel(null)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [sel])

  const shown = points
  const { x0, x1, samples, ticks, marker } = view(zoom)
  const span = x1 - x0
  const lineAt = valueAt
  const curves = lines.map((l, k) => ({ ...l, pts: samples.map((m) => ({ m, v: lineAt(k, m) })) }))
  const low = curves[0].pts
  const high = curves[curves.length - 1].pts
  const fitted = linesAround(
    shown.map((p) => p.y),
    (k, i) => lineAt(k, shown[i].x),
    curves.length,
  )
  const across = Array.from({ length: 9 }, (_, j) => x0 + (span * j) / 8)
  const ys = zoom ? [...shown.map((p) => p.y), ...fitted.flatMap((k) => across.map((m) => lineAt(k, m)))] : [lineAt(0, x0), lineAt(curves.length - 1, x1), ...shown.map((p) => p.y)]
  const dom = lineDomain(ys, 0, steps, 6)

  const W = 320
  const H = 230
  const top = 8
  const padB = 22
  const padR = 22
  const innerH = H - top - padB
  const padL = Math.max(40, Math.max(...dom.ticks.map((t) => formatY(t).length)) * 5.6 + 10)
  const innerW = W - padL - padR
  const sx = (m: number) => padL + ((m - x0) / span) * innerW
  const sy = (v: number) => top + innerH - ((v - dom.min) / (dom.max - dom.min)) * innerH
  const xy = (q: { m: number; v: number }) => `${sx(q.m).toFixed(1)},${sy(q.v).toFixed(1)}`
  // Catmull-Rom through the points as cubic Béziers (the segments after the first point's M).
  const smooth = (pts: { m: number; v: number }[]) =>
    pts
      .slice(1)
      .map((q, k) => {
        const p0 = pts[Math.max(0, k - 1)]
        const p1 = pts[k]
        const p2 = q
        const p3 = pts[Math.min(pts.length - 1, k + 2)]
        const c1 = { m: p1.m + (p2.m - p0.m) / 6, v: p1.v + (p2.v - p0.v) / 6 }
        const c2 = { m: p2.m - (p3.m - p1.m) / 6, v: p2.v - (p3.v - p1.v) / 6 }
        return `C${xy(c1)} ${xy(c2)} ${xy(p2)}`
      })
      .join(' ')
  const line = (pts: { m: number; v: number }[]) => `M${xy(pts[0])} ${smooth(pts)}`
  // A band between two curves: along the lower one, back along the upper one.
  const band = (a: { m: number; v: number }[], b: { m: number; v: number }[]) => {
    const back = [...b].reverse()
    return `${line(a)} L${xy(back[0])} ${smooth(back)} Z`
  }
  const floor = low.map((q) => ({ m: q.m, v: dom.min }))
  const ceil = high.map((q) => ({ m: q.m, v: dom.max }))
  const at = (p: number) => curves.find((c) => c.p === p)!.pts
  // Labels: in the right margin for a line still in view at the end, from the bottom up, skipping one that would
  // sit on the last; a line that leaves through the top is labelled just under the top edge where it leaves.
  const labels: { label: string; x: number; y: number; inside: boolean }[] = []
  curves.forEach((c, k) => {
    const end = lineAt(k, x1)
    if (end >= dom.min && end <= dom.max) {
      const y = sy(end)
      const last = labels.filter((l) => !l.inside).at(-1)
      if (!last || Math.abs(last.y - y) >= 9) labels.push({ label: c.label, x: W - padR + 4, y, inside: false })
      return
    }
    if (end < dom.min) return
    // Leaves through the top: the last x at which it is still in view.
    let m = -1
    for (let j = 60; j >= 0; j--) {
      const a = x0 + (span * j) / 60
      if (lineAt(k, a) <= dom.max) {
        m = a
        break
      }
    }
    if (m < 0) return
    const x = Math.min(W - padR - 12, sx(m) + 2)
    if (labels.some((l) => l.inside && Math.abs(l.x - x) < 14)) return
    labels.push({ label: c.label, x, y: top + 9, inside: true })
  })

  const picked = sel !== null && shown.some((p) => p.i === sel) ? sel : null
  const pickAt = (clientX: number, toggle = false) => {
    const box = svgRef.current?.getBoundingClientRect()
    if (!box || box.width === 0 || shown.length === 0) return
    const vx = ((clientX - box.left) / box.width) * W
    let best = shown[0]
    for (const p of shown) if (Math.abs(sx(p.x) - vx) < Math.abs(sx(best.x) - vx)) best = p
    setSel((was) => (toggle && was === best.i ? null : best.i))
  }
  const pk = picked !== null ? shown.find((p) => p.i === picked)! : null
  const text = pk ? describe(pk.i) : null
  const px = pk ? sx(pk.x) : 0
  const py = pk ? sy(pk.y) : 0
  const side = px < W * 0.3 ? 'left' : px > W * 0.7 ? 'right' : 'mid'
  const below = py < H * 0.4
  const order = shown.map((p) => p.i)
  const pos = picked === null ? -1 : order.indexOf(picked)

  return (
    <div className="line-chart age-chart" data-testid={`${testId}-chart`}>
      <div className="ga-tools">
        <button type="button" className="ga-zoom" aria-pressed={zoom} onClick={() => setZoom((z) => !z)} data-testid={`${testId}-zoom`}>
          {zoom ? <CollapseIcon /> : <ExpandIcon />}
          {zoom ? 'Whole chart' : 'Zoom in'}
        </button>
      </div>
      <svg
        ref={svgRef}
        className="bars lc-live"
        viewBox={`0 0 ${W} ${H}`}
        role="slider"
        tabIndex={0}
        aria-label={`Pick a ${noun} on ${label}`}
        aria-valuemin={1}
        aria-valuemax={Math.max(1, shown.length)}
        aria-valuenow={(pos >= 0 ? pos : shown.length - 1) + 1}
        aria-valuetext={text ? `${text.value}, ${text.when}${text.change ? `, ${text.change}` : ''}` : `${shown.length} ${noun}s`}
        onPointerDown={(e) => {
          e.preventDefault()
          dragging.current = true
          pickAt(e.clientX, true)
        }}
        onPointerMove={(e) => {
          if (dragging.current) pickAt(e.clientX)
        }}
        onPointerUp={() => {
          dragging.current = false
        }}
        onPointerCancel={() => {
          dragging.current = false
        }}
        onKeyDown={(e) => {
          if (!order.length) return
          const at = pos < 0 ? order.length : pos
          if (e.key === 'ArrowLeft') setSel(order[Math.max(0, at - 1)])
          else if (e.key === 'ArrowRight') setSel(order[pos < 0 ? order.length - 1 : Math.min(order.length - 1, at + 1)])
          else if (e.key === 'Home') setSel(order[0])
          else if (e.key === 'End') setSel(order[order.length - 1])
          else if (e.key === 'Escape') setSel(null)
          else return
          e.preventDefault()
        }}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={padL} y={top} width={innerW} height={innerH} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <path d={band(floor, low)} className="ga-band ga-out" />
          <path d={band(low, at(mid[0]))} className="ga-band ga-edge" />
          <path d={band(at(mid[0]), at(mid[1]))} className="ga-band ga-mid" />
          <path d={band(at(mid[1]), high)} className="ga-band ga-edge" />
          <path d={band(high, ceil)} className="ga-band ga-out" />
          {curves.map((c) => (
            <path key={c.p} d={line(c.pts)} fill="none" className={c.p === 50 ? 'ga-line ga-line-50' : c.strong ? 'ga-line ga-line-strong' : 'ga-line'} />
          ))}
          {marker !== undefined && marker > x0 && marker < x1 ? <line x1={sx(marker)} x2={sx(marker)} y1={top} y2={top + innerH} className="ga-marker" /> : null}
        </g>
        {dom.ticks.map((t) => (
          <text key={t} x={padL - 6} y={sy(t) + 3} className="bars-tick" textAnchor="end">
            {formatY(t)}
          </text>
        ))}
        {labels.map((l) => (
          <text key={l.label} x={l.x} y={l.y + 3} className={`bars-tick ga-label${l.inside ? ' ga-label-in' : ''}`}>
            {l.label}
          </text>
        ))}
        {ticks.map((t, k) => (
          <text key={t.label} x={sx(t.x)} y={H - 6} className="bars-tick" textAnchor={k === 0 ? 'start' : k === ticks.length - 1 && sx(t.x) > W - padR - 20 ? 'end' : 'middle'}>
            {t.label}
          </text>
        ))}
        {pk ? <line x1={px} x2={px} y1={top} y2={top + innerH} className="lc-cursor" /> : null}
        {shown.length > 1 ? <path d={shown.map((p, k) => `${k ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ')} fill="none" className="ga-child-line" /> : null}
        {shown.map((p) => (
          <circle key={p.i} cx={sx(p.x)} cy={sy(p.y)} r={p.i === picked ? 6 : 3.5} className={`ga-dot${p.i === picked ? ' lc-dot-on' : ''}`} />
        ))}
      </svg>
      {text ? (
        <div className={`lc-tip lc-tip-${side}${below ? ' lc-tip-below' : ''}`} style={{ left: `${(px / W) * 100}%`, top: `${(py / H) * 100}%` }} role="status" data-testid="chart-tip">
          <span className="lc-tip-value">{text.value}</span>
          <span className="lc-tip-when">{text.when}</span>
          {text.change ? <span className="lc-tip-change">{text.change}</span> : null}
        </div>
      ) : null}
    </div>
  )
}
