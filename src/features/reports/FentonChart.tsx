import { FENTON, fentonValueAtPercentile, type GrowthMetric, type Sex } from '../../lib/science'
import { postmenstrualDays, type AgeBasis } from '../../lib/preterm'
import type { PointText } from './charts'
import { pretermTicks, pretermWindow } from './age-chart'
import type { AgePoint } from './GrowthAgeChart'
import { PercentileChart, type ChartLine } from './PercentileChart'

/** The five lines the Fenton chart prints. */
const FENTON_CHART_LINES: ChartLine[] = [
  { p: 3, label: '3', strong: true },
  { p: 10, label: '10', strong: true },
  { p: 50, label: '50', strong: true },
  { p: 90, label: '90', strong: true },
  { p: 97, label: '97', strong: true },
]

/**
 * The Fenton preterm chart as a growth chart (`PercentileChart`), for a baby born early: weeks of pregnancy along
 * the bottom (the weeks at birth plus the days since), the 3rd to the 97th percentile with 10th–90th as the green
 * band, and a dashed line at 40 weeks, the due date. Measurements from the chart's first day to 50 weeks are on it;
 * later ones are on the WHO chart (`growth-reference.ts`).
 */
export function FentonChart({
  points,
  age,
  sex,
  metric,
  fromMetric,
  formatY,
  steps,
  describe,
  noun,
}: {
  points: AgePoint[]
  /** A baby born early: `bornAtDays` is set. */
  age: AgeBasis
  sex: Sex
  metric: GrowthMetric
  /** kg or cm → the phone's unit. */
  fromMetric: (v: number) => number
  formatY: (v: number) => string
  steps?: number[]
  describe: (i: number) => PointText
  noun: string
}) {
  const table = FENTON
  if (!table) return null
  const first = table.minDays[metric]
  const shown = points
    .map((p, i) => ({ i, days: postmenstrualDays(age, p.x) ?? -1, y: p.y }))
    .filter((p) => p.days >= first && p.days <= table.maxDays)
    .map((p) => ({ i: p.i, x: p.days / 7, y: p.y }))
  const bornWeeks = (age.bornAtDays ?? first) / 7
  const firstWeek = shown.length ? Math.min(...shown.map((p) => p.x)) : bornWeeks
  const lastWeek = Math.max(bornWeeks, ...shown.map((p) => p.x))
  return (
    <PercentileChart
      testId="fenton"
      label="the preterm growth chart"
      lines={FENTON_CHART_LINES}
      mid={[10, 90]}
      points={shown}
      view={(zoom) => {
        const { from, to } = pretermWindow(bornWeeks, firstWeek, lastWeek, zoom, Math.ceil(first / 7), table.maxDays / 7)
        return { x0: from, x1: to, samples: Array.from({ length: to - from + 1 }, (_, j) => from + j), ticks: pretermTicks(from, to), marker: 40 }
      }}
      valueAt={(k, week) => fromMetric(fentonValueAtPercentile(metric, sex, Math.max(first, Math.min(table.maxDays, week * 7)), FENTON_CHART_LINES[k].p))}
      formatY={formatY}
      steps={steps}
      describe={describe}
      noun={noun}
    />
  )
}
