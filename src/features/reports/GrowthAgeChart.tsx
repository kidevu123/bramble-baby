import { valueAtPercentile, type GrowthMetric, type Sex } from '../../lib/science'
import type { PointText } from './charts'
import { ageTicks, ageWindowEnd, fullWindow } from './age-chart'
import { PercentileChart, type ChartLine } from './PercentileChart'

const MONTH_MS = 30.4375 * 86_400_000
/**
 * The lines on the WHO charts as CDC prints them for children under 2: the outer two are 2 SD from the median
 * (the 2.3rd and 97.7th percentiles), labelled 2 and 98, and they are the cut-offs for low and high.
 */
const AGE_CHART_LINES: ChartLine[] = [
  { p: 2.3, label: '2', strong: true },
  { p: 5, label: '5', strong: false },
  { p: 10, label: '10', strong: false },
  { p: 25, label: '25', strong: true },
  { p: 50, label: '50', strong: true },
  { p: 75, label: '75', strong: true },
  { p: 90, label: '90', strong: false },
  { p: 95, label: '95', strong: false },
  { p: 97.7, label: '98', strong: true },
]

export interface AgePoint {
  x: Date
  y: number
}

/**
 * The WHO standard as a growth chart (`PercentileChart`): age along the bottom from birth (from the due date for a
 * baby born early), the 2nd to the 98th percentile with 25th–75th as the green band. It opens on the whole chart
 * (birth to 3, 6, 12 or 24 months), like the card at the doctor's; zoomed in, the age runs a little past the latest one.
 */
export function GrowthAgeChart({
  points,
  birth,
  startLabel = 'Birth',
  sex,
  metric,
  fromMetric,
  formatY,
  steps,
  describe,
  noun,
}: {
  points: AgePoint[]
  birth: Date
  /** The first tick: 'Due' when the chart counts from the due date (Settings › Born early). */
  startLabel?: string
  sex: Sex
  metric: GrowthMetric
  /** kg or cm → the phone's unit. */
  fromMetric: (v: number) => number
  formatY: (v: number) => string
  steps?: number[]
  describe: (i: number) => PointText
  noun: string
}) {
  const ageOf = (d: Date) => (d.getTime() - birth.getTime()) / MONTH_MS
  const shown = points.map((p, i) => ({ i, x: ageOf(p.x), y: p.y })).filter((p) => p.x >= 0 && p.x <= 24)
  const lastAge = Math.max(ageOf(new Date()), ...shown.map((p) => p.x), 0)
  return (
    <PercentileChart
      testId="age"
      label="the growth chart"
      lines={AGE_CHART_LINES}
      mid={[25, 75]}
      points={shown}
      view={(zoom) => {
        const win = zoom ? ageWindowEnd(lastAge) : fullWindow(lastAge)
        // The WHO table has one row a month: the curves pass through those exact values and are drawn smooth between
        // them (straight joins put a visible corner at every month), on past the window's end and clipped there.
        return { x0: 0, x1: win, samples: Array.from({ length: Math.ceil(win) + 1 }, (_, m) => m), ticks: ageTicks(win, !zoom, startLabel).map((t) => ({ x: t.m, label: t.label })) }
      }}
      valueAt={(k, m) => fromMetric(valueAtPercentile(metric, sex, m, AGE_CHART_LINES[k].p))}
      formatY={formatY}
      steps={steps}
      describe={describe}
      noun={noun}
    />
  )
}
