import { addDays, format, isSameDay, startOfDay } from 'date-fns'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRightIcon, ClipboardIcon } from '../../components/icons'
import { Segmented } from '../../components/ui/Segmented'
import { usePrefs } from '../../hooks/usePrefs'
import { rangeDays, useChildEvents, useGrowth } from '../../hooks/useEvents'
import type { Child } from '../../lib/api/types'
import { formatAge } from '../../lib/time'
import { RiseBedtime } from './RiseBedtime'
import { useAgeBasis } from '../../hooks/useAgeBasis'
import { useChildSettings } from '../../hooks/useChildSettings'
import { ageHold, describeWeeks, holdNote, judgedAge, judgedMonths, normsFrom, postmenstrualDays, type AgeBasis, type AgeHold } from '../../lib/preterm'
import { describePlaced, percentileAt, referenceAt, type GrowthRef } from '../../lib/growth-reference'
import { ENERGY_SPREAD_KCAL, FENTON, SOURCES, diaperNormFor, expectedWeightGain, feedingByWeight, feedingNormFor, feverStatus, judgeByWeight, fToC, sleepNormFor, type GrowthMetric, type NormStatus, type Sex } from '../../lib/science'
import { convertLength, convertVolume, convertWeight, type UnitPrefs } from '../../lib/units'
import { ACTIVITY_LABEL } from '../../lib/events'
import { isPotty, summarizeDay, type EventSets } from '../../lib/events'
import type { DiaperChange, Weight } from '../../lib/api/types'
import { parseDate, parseDuration, formatDurationShort } from '../../lib/time'
import { doseText, formatLength, formatTemp, formatVolume, formatWeight, volumeLabel } from '../../lib/units'
import { FOOD_BY_LABEL, decodeSolidsNotes, foodsTried } from '../../lib/foods'
import '../log/solids.css'
import type { Tone } from '../../lib/tone'
import { ChartKey, LineChart, StackedBars, type BarDay, type PointText } from './charts'
import { GrowthAgeChart } from './GrowthAgeChart'
import { FentonChart } from './FentonChart'
import { About } from '../../components/ui/About'
import { Overview } from './Glance'
import { bandStatus, growthAt, growthPercentile, rangeOverview, tidyVolume } from '../../lib/reports'
import { growthEntryTime } from '../../lib/growth-note'
import { CAT_OF_GLANCE, type Cat } from './categories'
import { comparePumps, pumpOf } from '../../lib/pumps'
import { SUPPLY_SPAN, supplyTrend, supplyVerdict, supplyWindowLine } from '../../lib/supply'
import { checkDetail, checkRate, checkTally, DAY_TO_DAY_SWING_G, formatGrams, formatPerDay, gainVerdict, MISSES_IN_A_ROW, stepCompares, stepNoiseNote, weekBesideGoal, weightChecks, weightGain } from '../../lib/weight-gain'
import { PumpChart } from './PumpChart'
import { milestoneItem } from './MilestoneChecklist'
import type { LogRequest } from '../log/LogSheet'
import { calorieTracking, dayCalories, judgeCalories, mlForGoal, averageKcal, needFor, needKcal, weightForDay, type CalorieTracking, type DailyNeed } from '../../lib/calories'
import { MILK_KCAL_PER_OZ, strengthText, type FortifySettings } from '../../lib/fortify'
import { ML_PER_OZ } from '../../lib/units'
import { nicuPumping } from '../../lib/nicu-pumping'
import { averagedDays, diaperSplit, fullDayAverage, hoursTick, keepToRange, LB_STEPS, ozRange, ozText, volumeRange, weightTick } from './format'
import '../more/pumps.css'
import './summary.css'

type Span = 7 | 14 | 30 | 90 | 365

/** The milestone sheet's own words for its categories ("motor" was logged as Movement). */
const MILESTONE_CATEGORY: Record<string, string> = { motor: 'Movement', social: 'Social', language: 'Language', cognitive: 'Thinking', feeding: 'Feeding', other: 'Other' }

const CATS: { key: Cat; label: string; filter: string }[] = [
  { key: 'overview', label: 'Overview', filter: '' },
  { key: 'sleep', label: 'Sleep', filter: 'sleep' },
  { key: 'feed', label: 'Feeding', filter: 'feeding' },
  { key: 'diaper', label: 'Diapers', filter: 'diaper' },
  { key: 'pump', label: 'Pumping', filter: 'pumping' },
  { key: 'growth', label: 'Growth', filter: 'growth' },
  { key: 'solids', label: 'Solids', filter: 'solids' },
  { key: 'activity', label: 'Activities', filter: 'activity' },
  { key: 'temperature', label: 'Temperature', filter: 'temperature' },
  { key: 'medicine', label: 'Medicine', filter: 'medicine' },
  { key: 'milestones', label: 'Milestones', filter: 'milestones' },
]

/** Solids get a tab from this age (CDC: about 6 months, not before 4), or sooner once a meal is logged. */
const SOLIDS_FROM_MONTHS = 4

/** The open category's colour: its tab, its range and its choices (tones.css). */
const CAT_TONE: Partial<Record<Cat, Tone>> = { sleep: 'sleep', feed: 'feed', solids: 'solids', diaper: 'diaper', pump: 'pumping', activity: 'activity', medicine: 'medicine', growth: 'growth', temperature: 'temperature', milestones: 'milestones' }

const TEAL = 'var(--teal)'
const TEAL_LIGHT = 'var(--teal-light)'

export function SummaryView({ events, child, now, span, onSpan, filters, cat, onCat, onLog, loading = false }: { loading?: boolean; events: EventSets; child: Child; now: Date; span: Span; onSpan: (s: Span) => void; filters: Record<string, boolean>; cat: Cat; onCat: (c: Cat) => void; /** Opens a log sheet (the milestone checklist marks items through it). */ onLog: (request: LogRequest) => void }) {
  const { prefs } = usePrefs()
  const childId = child.id
  const { settings } = useChildSettings(childId)
  // Settings › Born early: corrected age, and no verdicts by age in the NICU or before the due date.
  const age = useAgeBasis(child)
  const ctx = judgedAge(age, now)
  // Feeding reads the latest weight too: how much milk her weight suggests.
  const growth = useGrowth(cat === 'growth' || cat === 'feed' ? childId : null)
  const solidsYet = judgedMonths(age, now) >= SOLIDS_FROM_MONTHS || events.feedings.some((f) => f.type === 'solid food')
  const cats = CATS.filter((c) => (!c.filter || filters[c.filter] !== false) && (c.key !== 'solids' || solidsYet))
  // A hidden category must not stay selected (its tab is gone).
  const activeCat = cats.some((c) => c.key === cat) ? cat : (cats[0]?.key ?? cat)
  // While a wider range loads, the tabs and pills stay and the numbers wait (never a flash of zeros).
  const shown: Cat | null = loading ? null : activeCat
  // The open category is always whole in its row, whichever way it was opened (a tile, a row, a tap at the edge).
  const tabs = useRef<HTMLElement>(null)
  useEffect(() => {
    const row = tabs.current
    const tab = row?.querySelector<HTMLElement>('.cat-tab.active')
    if (row && tab) row.scrollTo?.({ left: tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2 })
  }, [activeCat])

  const days = Array.from({ length: span }, (_, i) => startOfDay(addDays(now, -(span - 1 - i))))
  const summaries = days.map((d) => summarizeDay(events, d))
  // The events cover more than the range (the Day view may be paged back); lists and counts keep to it.
  const since = days[0].getTime()
  const ranged = keepToRange(events, since)
  // Overview averages count full days only; today joins once it is over (unless it is all there is).
  const today = startOfDay(now).getTime()
  const pastDays = days.filter((d) => d.getTime() < today)
  const anyPast = days.some((d, i) => d.getTime() < today && (summaries[i].sleepSeconds || summaries[i].feedCount || summaries[i].diaperCount || summaries[i].pumpVolume))
  const overviewDays = anyPast ? pastDays : days
  const label = (d: Date) => (span > 30 ? (d.getDate() === 1 ? format(d, 'MMM') : '') : span > 14 ? (d.getDate() % 5 === 1 ? format(d, 'd') : '') : format(d, span === 7 ? 'EEEEE' : 'd'))

  return (
    <div className="stack summary" data-tone={CAT_TONE[activeCat] ?? 'default'}>
      <nav ref={tabs} className="cat-tabs" aria-label="Category">
        {cats.map((c) => (
          <button key={c.key} type="button" className={c.key === activeCat ? 'cat-tab active' : 'cat-tab'} aria-pressed={c.key === activeCat} onClick={() => onCat(c.key)}>
            {c.label}
          </button>
        ))}
      </nav>

      {activeCat !== 'growth' && activeCat !== 'milestones' ? (
        <div className="range-pills" role="group" aria-label="Range">
          {([7, 14, 30, 90, 365] as Span[]).map((s) => (
            <button key={s} type="button" aria-pressed={span === s} className={span === s ? 'range-pill active' : 'range-pill'} onClick={() => onSpan(s)}>
              {s === 365 ? '1Y' : `${s}D`}
            </button>
          ))}
        </div>
      ) : null}

      {loading ? (
        <div className="card card-pad reports-loading" role="status" aria-busy="true">
          Loading…
        </div>
      ) : null}
      {shown === 'overview' ? (
        <>
          <Overview rows={rangeOverview(events, child, prefs.units, overviewDays, now, age)} onOpen={(k) => onCat(CAT_OF_GLANCE[k])} />
          <Link to="/report" className="card card-pad doctor-link" data-testid="doctor-report-link">
            <span className="icon-circle sm tone-growth" aria-hidden>
              <ClipboardIcon />
            </span>
            <span className="grow">
              <span className="strong">Report for the pediatrician</span>
              <span className="small muted doctor-link-sub">One page since the last visit, to print or share</span>
            </span>
            <ChevronRightIcon className="chev" aria-hidden />
          </Link>
          <About label="About these numbers">
            <p>Daily averages over the full days of the range; today joins once it is over.</p>
          </About>
        </>
      ) : null}
      {shown === 'sleep' ? (
        <>
          <SleepSummary days={days} summaries={summaries} events={events} label={label} ageMonths={ctx.ageMonths} hold={ctx.hold} now={now} />
          <RiseBedtime sleeps={events.sleep} days={days} now={now} ageMonths={judgedMonths(age, now)} hold={ctx.hold} />
        </>
      ) : null}
      {shown === 'solids' ? <SolidsSummary events={ranged} /> : null}
      {shown === 'activity' ? <ActivitySummary days={days} events={ranged} label={label} now={now} /> : null}
      {shown === 'medicine' ? <ListSummary title="Medicine" rows={ranged.medication.map((m) => ({ id: m.id, when: m.time, text: `${m.name} · ${doseText(m.dosage, m.dosage_unit)}` }))} /> : null}
      {shown === 'temperature' ? <TemperatureSummary events={ranged} unit={prefs.units.temp} ageMonths={ctx.ageMonths} age={age} /> : null}
      {shown === 'milestones' ? (
        <>
          <ListSummary
            title="Milestones logged"
            empty="No milestones logged yet."
            rows={events.milestones.map((m) => ({ id: m.id, when: m.date, text: `${m.title}${m.category ? ` · ${MILESTONE_CATEGORY[m.category] ?? m.category}` : ''}` }))}
            onOpen={(id) => {
              const m = events.milestones.find((x) => x.id === id)
              if (m) onLog({ kind: 'milestones', editing: milestoneItem(m) })
            }}
          />
          {/* The checklist and the guide have one home; this says where, without being a second way in. */}
          <p className="small muted" data-testid="milestones-pointer">
            What to expect at each age, and the checklist to mark, are in Settings, Profile &amp; growth.
          </p>
        </>
      ) : null}
      {shown === 'feed' ? <FeedSummary days={days} events={events} label={label} unit={prefs.units.volume} ageMonths={ctx.ageMonths} dayOfLife={ctx.dayOfLife} hold={ctx.hold} now={now} weights={growth.data?.weights ?? []} name={child.first_name} tracking={calorieTracking(settings)} age={age} sex={settings.sex ?? null} /> : null}
      {shown === 'diaper' ? <DiaperSummary days={days} summaries={summaries} changes={events.changes} label={label} dayOfLife={ctx.dayOfLife} hold={ctx.hold} now={now} /> : null}
      {shown === 'pump' ? <PumpSummary days={days} summaries={summaries} label={label} unit={prefs.units.volume} events={events} child={child} now={now} age={age} /> : null}
      {shown === 'growth' ? <GrowthSummary data={growth.data} loading={growth.isLoading} child={child} sex={settings.sex ?? null} age={age} /> : null}
    </div>
  )
}

function SleepSummary({ days, summaries, events, label, ageMonths, hold, now }: { days: Date[]; summaries: ReturnType<typeof summarizeDay>[]; events: EventSets; label: (d: Date) => string; ageMonths: number; hold: AgeHold; now: Date }) {
  const norm = sleepNormFor(ageMonths)
  const bars: BarDay[] = days.map((d, i) => {
    const napSecs = events.sleep.filter((s) => s.nap && startOfDay(parseDate(s.start)).getTime() === d.getTime()).reduce((sum, s) => sum + parseDuration(s.duration), 0)
    const total = summaries[i].sleepSeconds
    const night = Math.max(0, total - napSecs)
    return { label: label(d), date: d, parts: [{ value: night / 3600, color: TEAL, name: 'Night' }, { value: Math.min(napSecs, total) / 3600, color: TEAL_LIGHT, name: 'Naps' }] }
  })
  // Full days only: today's unfinished night would drag the average down.
  const used = averagedDays(summaries.map((x) => x.sleepSeconds), days, now)
  const avgTotal = used.length ? used.reduce((s, i) => s + summaries[i].sleepSeconds, 0) / used.length : 0
  const avgNap = used.length ? (used.reduce((s, i) => s + bars[i].parts[1].value, 0) * 3600) / used.length : 0
  const avgNight = Math.max(0, avgTotal - avgNap)
  const napDays = used.map((i) => summaries[i].napCount)
  const napsPerDay = napDays.length ? napDays.reduce((x, n) => x + n, 0) / napDays.length : 0
  const status = !hold && avgTotal > 0 ? bandStatus(avgTotal / 3600, norm.totalHours, 0.5) : null
  const naps = norm.napsPerDay[0] === norm.napsPerDay[1] ? `${norm.napsPerDay[0]}` : `${norm.napsPerDay[0]}–${norm.napsPerDay[1]}`
  return (
    <section className="card card-pad stack">
      <h3>Sleep</h3>
      {/* The figures are the chart's key too: each part of a bar has its colour beside its average. */}
      <div className="stat-grid of-three">
        <Stat name="Sleep / day" value={avgTotal ? formatDurationShort(avgTotal) : '—'} detail={hold ? null : againstBand(status, `${norm.totalHours[0]}–${norm.totalHours[1]}h`)} status={status} testId="sleep-per-day" />
        <Stat name="At night" value={avgTotal ? formatDurationShort(avgNight) || '0m' : '—'} swatch={TEAL} />
        <Stat name="Naps" value={avgTotal ? formatDurationShort(avgNap) || '0m' : '—'} swatch={TEAL_LIGHT} detail={avgTotal ? `${Math.round(napsPerDay * 10) / 10} a day${hold ? '' : ` · typical ${naps}`}` : null} />
      </div>
      <StackedBars days={bars} unit="hours" formatTick={hoursTick} average={avgTotal / 3600} valueText={(h) => formatDurationShort(h * 3600) || '0m'} />
      {hold ? <TypicalLine text={holdNote(hold)} /> : null}
    </section>
  )
}

/** "within the typical 14–17h", "below the typical 14–17h", or the range alone while there is nothing to judge. */
function againstBand(status: NormStatus | null, range: string): string {
  return status === null ? `typical ${range}` : `${status === 'typical' ? 'within' : status === 'low' ? 'below' : 'above'} the typical ${range}`
}

function TypicalLine({ text, low = false, testId }: { text: string | null; /** Under what is typical: an orange edge, not green. */ low?: boolean; testId?: string }) {
  if (!text) return null
  return (
    <p className={low ? 'typical-line is-low' : 'typical-line'} data-testid={testId}>
      {text}
    </p>
  )
}

type FeedMetric = 'kcal' | 'bottle' | 'count'

function FeedSummary({ days, events, label, unit, ageMonths, dayOfLife, hold, now, weights, name, tracking, age, sex }: { days: Date[]; events: EventSets; label: (d: Date) => string; unit: 'ml' | 'oz'; ageMonths: number; dayOfLife: number; hold: AgeHold; now: Date; weights: Weight[]; name: string; tracking: CalorieTracking | null; age: AgeBasis; sex: Sex | null }) {
  const norm = feedingNormFor(ageMonths, dayOfLife)
  const perDay = days.map((d) => {
    const feeds = events.feedings.filter((f) => startOfDay(parseDate(f.start)).getTime() === d.getTime() && f.type !== 'solid food')
    return {
      count: feeds.length,
      bottle: feeds.reduce((s, f) => s + (f.method === 'bottle' ? f.amount ?? 0 : 0), 0),
      nursingMin: feeds.reduce((s, f) => s + (f.method !== 'bottle' ? parseDuration(f.duration) / 60 : 0), 0),
      solids: events.feedings.filter((f) => startOfDay(parseDate(f.start)).getTime() === d.getTime() && f.type === 'solid food').length,
    }
  })
  const used = averagedDays(perDay.map((p) => p.count), days, now)
  const avg = (k: 'count' | 'bottle' | 'nursingMin') => (used.length ? used.reduce((s, i) => s + perDay[i][k], 0) / used.length : 0)
  const { prefs } = usePrefs()
  const [chosen, setChosen] = useState<FeedMetric | null>(null)
  // Held (the NICU sets the feeds): no amount by weight and no age row, only what was logged.
  // Only today has feeds so far: a day not over yet is neither her feeds a day nor a day's intake to judge, so the
  // amount a feed is at the usual 8 feeds and the bottles are shown without a verdict (3 bottles by early afternoon
  // read as "about 135–165 mL a feed" for a 6 lb baby).
  const onlyToday = used.length > 0 && used.every((i) => days[i].getTime() === startOfDay(now).getTime())
  const bw = hold ? null : byWeightView({ weights, name, unit, weightUnit: prefs.units.weight, ageMonths, dayOfLife, bottleMl: convertVolume(avg('bottle'), unit, 'ml'), nursing: used.some((i) => perDay[i].nursingMin > 0), feedsPerDay: onlyToday ? 0 : avg('count'), days: onlyToday ? 0 : used.length })
  const byWeight = Boolean(bw && 'band' in bw)
  // Only with calories switched on (Settings › Calories & fortifying), where they lead the card.
  const calorieGoal = tracking?.goal ?? null
  const cal = tracking ? calorieView({ days, events, unit, weightUnit: prefs.units.weight, weights, now, goal: calorieGoal, fortify: tracking.fortify, hold, name, age, sex, units: prefs.units, partial: onlyToday }) : null
  const calTiles = cal ? (
    <>
      <Stat name="Calories / day" value={`${Math.round(cal.kcal)} kcal`} detail={cal.nursing ? 'bottles only' : cal.perFeed ? `about ${Math.round(cal.perFeed)} a bottle` : null} testId="kcal-per-day" />
      {cal.need ? <Stat name="Needed / day" value={`${needKcal(cal.need)} kcal`} detail={cal.need.from === 'average' ? 'average at this age and weight' : cal.need.average ? `doctor's goal · average ${averageKcal(cal.need.average)}` : "doctor's goal"} testId="kcal-needed" /> : null}
      {cal.perKg !== null ? <Stat name="kcal / kg / day" value={String(Math.round(cal.perKg))} detail={calorieGoal ? `goal ${calorieGoal}` : cal.needPerKg ? `average ${Math.round(cal.needPerKg)}` : null} tone={cal.status === 'under' ? 'missed' : cal.status === 'met' ? 'met' : undefined} testId="kcal-per-kg" /> : null}
    </>
  ) : null
  const nursed = perDay.some((p) => p.nursingMin > 0)
  const feedStatus = !hold && !onlyToday && used.length ? bandStatus(avg('count'), norm.feedsPerDay, 0.5) : null
  const typicalFeeds = `${norm.feedsPerDay[0]}–${norm.feedsPerDay[1]}`
  // One chart, and a tap changes what it shows: the same days three times over was three charts to scroll past.
  const metrics: { value: FeedMetric; label: string }[] = [
    ...(cal ? [{ value: 'kcal' as const, label: 'Calories' }] : []),
    ...(perDay.some((p) => p.bottle > 0) ? [{ value: 'bottle' as const, label: `Bottle ${volumeLabel(unit)}` }] : []),
    { value: 'count', label: 'Feeds' },
  ]
  const metric = metrics.find((m) => m.value === chosen)?.value ?? metrics[0].value
  const drawNeed = metric === 'kcal' && Boolean(cal?.needByDay.some((n) => n !== null))
  const valueOf = (i: number) => (metric === 'kcal' ? cal?.kcalByDay[i] ?? 0 : metric === 'bottle' ? perDay[i].bottle : perDay[i].count)
  const say = (v: number) => (metric === 'kcal' ? `${Math.round(v)} kcal` : metric === 'bottle' ? formatVolume(v, unit) || `0 ${volumeLabel(unit)}` : `${Math.round(v)} feed${Math.round(v) === 1 ? '' : 's'}`)
  return (
    <section className="card card-pad stack">
      <h3>Feeding</h3>
      {/* The tiles lead with the bottles beside what her weight suggests: the two numbers a parent sets side by side. */}
      <div className="stat-grid">
        {calTiles}
        {/* The age's amount assumes a typical-weight baby; with a weighing, the amount by weight replaces it. */}
        <Stat name="Bottle / day" value={used.length ? tidyVolume(avg('bottle'), unit) : '—'} detail={hold || byWeight || nursed || !norm.ozPerDay ? null : `typical ${ozRange(norm.ozPerDay, unit)}`} />
        {bw && 'band' in bw ? <Stat name={`${name}'s weight suggests`} value={bw.band} detail={`a day · ${bw.weighed}`} testId="by-weight-band" /> : null}
        <Stat name="Feeds / day" value={used.length ? avg('count').toFixed(1) : '—'} detail={hold ? null : `${againstBand(feedStatus, typicalFeeds)}${bw && 'band' in bw ? ` · about ${bw.perFeed} a feed` : ''}`} status={feedStatus} testId="feeds-per-day" />
        {/* Nursing and solids only when there is any: "0m" and "0" on a bottle-fed newborn say nothing. */}
        {nursed ? <Stat name="Nursing / day" value={formatDurationShort(avg('nursingMin') * 60)} /> : null}
        {perDay.some((p) => p.solids > 0) ? <Stat name="Solids meals" value={String(perDay.reduce((x, p) => x + p.solids, 0))} /> : null}
      </div>
      {cal?.caution ? <TypicalLine text={cal.caution} low testId="kcal-caution" /> : null}
      {bw && 'band' in bw ? <ByWeightVerdict view={bw} unit={unit} /> : null}
      {cal?.verdict ? <TypicalLine text={cal.verdict} low={cal.status === 'under'} testId="kcal-verdict" /> : null}
      {bw && 'note' in bw ? <TypicalLine text={bw.note} /> : null}
      {hold ? <TypicalLine text={holdNote(hold)} /> : null}
      {metrics.length > 1 ? <Segmented label="Chart" options={metrics} value={metric} onChange={setChosen} /> : <p className="small muted">Feeds a day</p>}
      <StackedBars
        key={metric}
        integer={metric === 'count'}
        days={days.map((d, i) => ({ label: label(d), date: d, parts: [{ value: valueOf(i), color: 'var(--orange)' }], extra: metric === 'kcal' ? cal?.extraByDay[i] : null }))}
        targets={drawNeed ? cal?.needByDay : undefined}
        formatTick={(v) => String(Math.round(v))}
        average={(metric === 'kcal' ? (drawNeed ? 0 : cal?.kcal) : avg(metric === 'bottle' ? 'bottle' : 'count')) || undefined}
        valueText={say}
      />
      {drawNeed ? <ChartKey items={[{ label: 'By bottle', color: 'var(--orange)', mark: 'swatch' }, { label: calorieGoal ? "Doctor's goal" : 'Needed on average', color: 'var(--text)', mark: 'line' }]} /> : null}
      <About>
        <p>Averages count full days only; today joins once it is over.</p>
        <p>{ozText(norm.notes, unit)}</p>
        <p data-testid="kcal-note">
          Calories count bottles only: breast milk and standard formula at 20 kcal/oz, fortified milk at the strength it was mixed to. Nursing has no volume, so a day with nursing
          is more than this, and so is a day with solid food. Breast milk really varies (averages of 18–20 kcal/oz in studies), so the figure is close, not exact.
        </p>
        <p data-testid="need-note">
          What a day needs is the doctor&apos;s goal at {name}&apos;s weight when one is set in Settings › Calories &amp; fortifying. Without one it is the{' '}
          <a href={SOURCES.find((s) => s.id === 'fao-energy-2004')?.url} target="_blank" rel="noreferrer">FAO/WHO average</a> for healthy babies of this age and weight, from two weeks to a year old: about 110
          kcal per kg in the first month, 95 in the third and 80 from the fourth. Babies of the same weight differed by about {ENERGY_SPREAD_KCAL} kcal a day either way, so it is a place to
          look from, not a target. It leaves out babies born early or small, who need more to catch up. The amount of milk by weight is a rougher rule that does not fall with age, so from about three months it asks for more than this.
        </p>
        <p data-testid="by-weight-note">
          By weight: about 150–180 mL per kg a day, which holds the AAP&apos;s rough rule of 2½ oz per pound inside it, and never more than about 32 oz (960 mL). It applies from two weeks to six months. Babies regulate their own intake: the AAP says a baby who is growing, gaining and content is likely taking the right amount, and a breastfed baby can level off around 750–800 mL a day from one to six months whatever they weigh. The weight checks on the Growth card are what settles it.
        </p>
      </About>
    </section>
  )
}

/**
 * How much milk a day her weight suggests (150–180 mL/kg, AAP's 2½ oz a pound inside it, at most 32 oz), and
 * where the bottles logged sit against it. Nursing has no volume, so with any nursing the bottles are shown
 * against the band but not judged: the day's total is more than they say.
 */
interface CalorieView {
  /** Average over full days with bottles, kcal a day. */
  kcal: number
  perFeed: number | null
  /** Average kcal per kg a day (each day by the weighing that applied), null with no weighing. */
  perKg: number | null
  /** Calories, and what the day needed at that day's weight and age. */
  kcalByDay: number[]
  needByDay: (number | null)[]
  extraByDay: (string | null)[]
  /** What a day needs over the same days as `kcal` (null without a weighing), and the average per kg. */
  need: DailyNeed | null
  needPerKg: number | null
  /** Said beside an average that does not cover this baby. */
  caution: string | null
  nursing: boolean
  status: ReturnType<typeof judgeCalories>
  verdict: string | null
}

/** Calories by bottle over the range: a day, a bottle, per kg against the doctor's goal. Null with no bottle volume. */
function calorieView({ days, events, unit, weightUnit, weights, now, goal, fortify, hold, name, age, sex, units, partial }: { days: Date[]; events: EventSets; unit: 'ml' | 'oz'; weightUnit: Parameters<typeof formatWeight>[1]; weights: Weight[]; now: Date; goal: number | null; fortify: FortifySettings | null; hold: AgeHold; name: string; age: AgeBasis; sex: Sex | null; units: UnitPrefs; /** Only today has bottles so far: a day not over is not judged. */ partial: boolean }): CalorieView | null {
  const byDay = days.map((d) => dayCalories(events.feedings.filter((f) => isSameDay(parseDate(f.start), d)), unit, fortify))
  const used = averagedDays(byDay.map((c) => c.kcal), days, now)
  if (!used.length) return null
  const points = weights.map((w) => ({ kg: convertWeight(w.weight, weightUnit, 'kg'), at: growthAt(w) }))
  const kgByDay = days.map((d) => weightForDay(points, addDays(d, 1)))
  const perKgByDay = kgByDay.map((kg, i) => (kg && byDay[i].kcal > 0 ? byDay[i].kcal / kg : null))
  const needs = days.map((d, i) => needFor(kgByDay[i], judgedAge(age, d), sex, goal))
  const kcal = used.reduce((s, i) => s + byDay[i].kcal, 0) / used.length
  const bottles = used.reduce((s, i) => s + byDay[i].bottles, 0) / used.length
  const kgDays = used.filter((i) => perKgByDay[i] !== null)
  const perKg = kgDays.length ? kgDays.reduce((s, i) => s + (perKgByDay[i] ?? 0), 0) / kgDays.length : null
  const nursing = used.some((i) => byDay[i].nursing)
  // Solid food is not counted either, so bottles alone cannot say whether a goal was met.
  const solids = used.some((i) => events.feedings.some((f) => f.type === 'solid food' && isSameDay(parseDate(f.start), days[i])))
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
  const over = used.flatMap((i) => (needs[i] ? [{ need: needs[i], kg: kgByDay[i]! }] : []))
  const needed = mean(over.map((n) => n.need.kcal))
  const averages = over.flatMap((n) => (n.need.average === null ? [] : [{ kcal: n.need.average, perKg: n.need.average / n.kg }]))
  const need: DailyNeed | null = needed === null ? null : { kcal: needed, from: goal ? 'doctor' : 'average', average: mean(averages.map((a) => a.kcal)) }
  const unknown = used.some((i) => byDay[i].unknown)
  const status = perKg !== null && !partial ? judgeCalories(perKg, goal, nursing || solids) : null
  const latest = latestWeight(weights)
  const kg = latest ? convertWeight(latest.weight, weightUnit, 'kg') : null
  // What the bottles averaged (breast milk, formula and fortified as logged): the volume that reaches the goal at it.
  const usedMl = used.reduce((s, i) => s + byDay[i].ml, 0)
  const strength = usedMl > 0 ? (used.reduce((s, i) => s + byDay[i].kcal, 0) / usedMl) * ML_PER_OZ : (fortify?.kcalPerOz ?? MILK_KCAL_PER_OZ)
  const vol = (ml: number) => tidyVolume(convertVolume(ml, 'ml', unit), unit)
  const parts: string[] = []
  if (goal && perKg !== null && (nursing || solids)) parts.push(`${nursing ? 'Nursing is not measured' : 'Solid food is not counted'}, so bottles alone cannot show whether ${name} reaches the doctor's ${goal} kcal/kg.`)
  else if (status === 'under' && perKg !== null) parts.push(`Under the doctor's goal.${kg && latest ? ` At ${strengthText(strength)}, ${goal} kcal/kg is about ${vol(mlForGoal(goal!, kg, strength))} a day at ${formatWeight(latest.weight, weightUnit)}.` : ''}`)
  else if (status === 'met' && perKg !== null) parts.push(`${perKg < goal! ? 'Close to' : 'On'} the doctor's goal.`)
  else if (perKg === null && goal) parts.push(`Log a weight to see kcal per kg against the doctor's ${goal}.`)
  if (unknown) parts.push('Some fortified bottles have no strength on them and count at 20 kcal/oz; set it in Settings › Calories & fortifying.')
  if (hold && !goal) parts.length = 0
  // The average is for healthy babies born at term: beside a baby it leaves out, that is said in the open.
  const place = latest ? growthPercentile(latest, age, sex, units) : NaN
  const why = age.due ? `${name} was born early` : place < 2.5 ? `${name}'s weight is under the lowest line on the growth chart` : null
  const caution = need?.from === 'average' && why ? `This average is for healthy babies born at term. ${why}, and catching up takes more: ask the doctor for a goal, then set it in Settings › Calories & fortifying.` : null
  const extraByDay = needs.map((n, i) => [n ? `${n.from === 'doctor' ? 'goal' : 'needed'} ${needKcal(n)}` : null, perKgByDay[i] !== null ? `${Math.round(perKgByDay[i]!)} kcal/kg` : null].filter(Boolean).join(' · ') || null)
  return { kcal, perFeed: bottles >= 1 ? kcal / bottles : null, perKg, kcalByDay: byDay.map((c) => c.kcal), needByDay: needs.map((n) => n?.kcal ?? null), extraByDay, need, needPerKg: mean(averages.map((a) => a.perKg)), caution, nursing: nursing || solids, status, verdict: parts.join(' ') || null }
}

const latestWeight = (weights: Weight[]): Weight | undefined => [...weights].sort((a, b) => growthAt(b).getTime() - growthAt(a).getTime())[0]

interface ByWeightView {
  /** "395–475 mL", the band a day. */
  band: string
  /** "45–55 mL", a feed at the feeds logged (8 when none). */
  perFeed: string
  /** "5 lb 13 oz on Oct 22": the weighing it comes from. */
  weighed: string
  lo: number
  hi: number
  bottleMl: number
  status: ReturnType<typeof judgeByWeight> | null
  verdict: string | null
}

/** What her weight suggests, for the Feeding tiles; a note before two weeks old, nothing from solids on. */
function byWeightView({ weights, name, unit, weightUnit, ageMonths, dayOfLife, bottleMl, nursing, feedsPerDay, days }: { weights: Weight[]; name: string; unit: 'ml' | 'oz'; weightUnit: Parameters<typeof formatWeight>[1]; ageMonths: number; dayOfLife: number; bottleMl: number; nursing: boolean; feedsPerDay: number; days: number }): ByWeightView | { note: string } | null {
  const latest = latestWeight(weights)
  if (!latest) return null
  const r = feedingByWeight(convertWeight(latest.weight, weightUnit, 'kg'), ageMonths, dayOfLife)
  if (!r.applies) return r.reason === 'solids' ? null : { note: `From two weeks old, ${name}'s weight gives a daily amount; until then intake climbs day by day.` }
  const range = (a: number, b: number) => volumeRange(a, b, unit)
  const [lo, hi] = r.mlPerDay
  const feeds = feedsPerDay >= 1 ? Math.round(feedsPerDay) : 8
  const status = bottleMl > 0 && !nursing && days > 0 ? judgeByWeight(bottleMl, r.mlPerDay) : null
  // The amounts are in the tiles above it; this only says how they compare and what to make of it.
  const verdict =
    status === 'low'
      ? `Bottles are under what ${name}'s weight suggests. Worth raising if the weight checks or wet diapers are low too.`
      : status === 'high'
        ? `Bottles are over what ${name}'s weight suggests. Usually fine for a content, growing baby who is not spitting up a lot.`
        : status === 'typical'
          ? `Bottles are within what ${name}'s weight suggests.`
          : nursing && bottleMl > 0
            ? `Nursing is not measured, so the day's total is more than the bottles.`
            : nursing
              ? `Nursing is not measured in mL, so there is nothing to set against this; the weight checks show whether it is enough.`
              : null
  return { band: range(lo, hi), perFeed: range(lo / feeds, hi / feeds), weighed: `${formatWeight(latest.weight, weightUnit)} on ${format(growthAt(latest), 'MMM d')}`, lo, hi, bottleMl, status, verdict }
}

/** Under the tiles: where the bottles sit in the band, and what that means. */
function ByWeightVerdict({ view, unit }: { view: ByWeightView; unit: 'ml' | 'oz' }) {
  const { lo, hi, bottleMl, status } = view
  const top = Math.max(hi * 1.35, bottleMl * 1.1)
  const pct = (ml: number) => `${Math.min(100, (ml / top) * 100)}%`
  return (
    <div className="stack by-weight" data-testid="by-weight">
      {bottleMl > 0 ? (
        <div className="bw-gauge" role="img" aria-label={`Bottles ${formatVolume(convertVolume(bottleMl, 'ml', unit), unit)} a day against ${view.band}`}>
          <span className="bw-band" style={{ left: pct(lo), width: `calc(${pct(hi)} - ${pct(lo)})` }} />
          <span className={`bw-mark is-${status ?? 'open'}`} style={{ left: pct(bottleMl) }} />
        </div>
      ) : null}
      <TypicalLine text={view.verdict} low={status === 'low'} />
    </div>
  )
}

function DiaperSummary({ days, summaries, changes, label, dayOfLife, hold, now }: { days: Date[]; changes: DiaperChange[]; summaries: ReturnType<typeof summarizeDay>[]; label: (d: Date) => string; dayOfLife: number; hold: AgeHold; now: Date }) {
  const norm = diaperNormFor(dayOfLife)
  const avg = fullDayAverage(summaries.map((x) => x.diaperCount), days, now)
  // Wet diapers are the hydration sign: their average against the age's typical count leads the card.
  // Over every day with a diaper logged (a day of only dirty ones counts as zero wet, never drops out).
  const diaperDays = averagedDays(summaries.map((x) => x.diaperCount), days, now)
  const counted = diaperDays.length
  const wetAvg = counted ? diaperDays.reduce((sum, i) => sum + summaries[i].wetCount, 0) / counted : 0
  const [wetLo, wetHi] = norm.wetPerDay
  // One logged day is not a pattern (a day of forgotten diapers would cry wolf): judged from two days on.
  const wetLow = !hold && counted >= 2 && wetAvg < wetLo
  const wetStatus = !hold && counted >= 2 ? (wetLow ? 'low' : wetAvg > wetHi ? 'high' : 'typical') : null
  // Said only when there is something to say: in the typical range the tile already does.
  const wetVerdict = hold
    ? holdNote(hold)
    : counted === 1
      ? 'Only one full day logged so far, so this is not judged yet.'
      : wetLow
        ? 'Wet diapers are under what is typical at this age. Offer feeds, and mention it to your pediatrician if it continues.'
        : null
  const pooAvg = counted ? diaperDays.reduce((sum, i) => sum + summaries[i].solidCount, 0) / counted : 0
  const split = days.map((d) => diaperSplit(changes.filter((c) => !isPotty(c) && isSameDay(parseDate(c.time), d))))
  const n = days.length
  return (
    <section className="card card-pad stack">
      <h3>Diapers</h3>
      <div className="stat-grid of-three">
        <Stat name="Wet / day" value={counted ? wetAvg.toFixed(1) : '—'} detail={hold ? null : againstBand(wetStatus, `${wetLo}–${wetHi}`)} status={wetStatus} testId="wet-per-day" />
        <Stat name="Poo / day" value={counted ? pooAvg.toFixed(1) : '—'} detail={hold ? null : `typical ${norm.dirtyPerDay[0]}–${norm.dirtyPerDay[1]}`} testId="poo-per-day" />
        <Stat name="Changes / day" value={counted ? avg.toFixed(1) : '—'} detail={`${summaries.reduce((x, d) => x + d.diaperCount, 0)} in ${n} days`} />
      </div>
      <TypicalLine text={wetVerdict} low={wetLow} testId="wet-verdict" />
      <StackedBars
        integer
        days={days.map((d, i) => ({
          label: label(d),
          date: d,
          parts: [
            { value: split[i].wet, color: 'var(--yellow)', name: 'Wet' },
            { value: split[i].mixed, color: 'var(--orange)', name: 'Wet and poo' },
            { value: split[i].poo, color: 'var(--brown)', name: 'Poo' },
          ],
        }))}
        formatTick={(v) => String(Math.round(v))}
        valueText={(v) => `${Math.round(v)} diaper${Math.round(v) === 1 ? '' : 's'}`}
        partText={(v) => String(Math.round(v))}
      />
      <div className="cal-legend chart-legend" data-testid="diaper-legend">
        <span>
          <i style={{ background: 'var(--yellow)' }} /> Wet
        </span>
        <span>
          <i style={{ background: 'var(--orange)' }} /> Wet and poo
        </span>
        <span>
          <i style={{ background: 'var(--brown)' }} /> Poo
        </span>
      </div>
      <About>
        <p>{norm.notes}</p>
      </About>
    </section>
  )
}

function PumpSummary({ days, summaries, label, unit, events, child, now, age }: { days: Date[]; summaries: ReturnType<typeof summarizeDay>[]; label: (d: Date) => string; unit: 'ml' | 'oz'; events: EventSets; child: Child; now: Date; age: AgeBasis }) {
  const avg = fullDayAverage(summaries.map((x) => x.pumpVolume), days, now)
  const pumpDays = averagedDays(summaries.map((x) => x.pumpVolume), days, now)
  const since = days[0]?.getTime() ?? 0
  const inRange = events.pumping.filter((p) => parseDate(p.start).getTime() >= since)
  const compared = comparePumps(inRange)
  // The trend always reads the last full week against the one before, whatever range is chosen above:
  // two full weeks plus today (rangeDays counts today as a day, so 14 would cut the earliest day off).
  const dayKey = startOfDay(now).getTime()
  const twoWeeks = useMemo(() => rangeDays(2 * SUPPLY_SPAN + 1, now), [dayKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const recent = useChildEvents(child.id, twoWeeks)
  const trend = useMemo(() => supplyTrend(recent.pumping, unit, now), [recent.pumping, unit, now])
  // In the NICU or before the due date (Settings › Born early): Mom's sessions and volume against what NICU
  // lactation teams aim for, counted from the delivery, in the tiles beside the numbers they are read against.
  const nicu = ageHold(age, now) ? nicuPumping(events.pumping, days, now, child.birth_date, unit) : null
  const sessions = pumpDays.length ? pumpDays.reduce((x, i) => x + events.pumping.filter((p) => isSameDay(parseDate(p.start), days[i])).length, 0) / pumpDays.length : 0
  return (
    <>
      <section className="card card-pad stack">
        <h3>Pumping</h3>
        <div className="stat-grid of-three">
          <Stat name="Volume / day" value={tidyVolume(avg, unit)} detail={nicu?.volumeDetail} tone={nicu?.volumeTone ?? undefined} testId="pump-volume-day" />
          <Stat name="Sessions / day" value={(nicu?.sessionsPerDay ?? sessions).toFixed(1)} detail={nicu?.sessionsDetail} tone={nicu?.sessionsTone ?? undefined} testId="pump-sessions-day" />
          {/* The same full days as the average and as Overview (today joins once it is over), so the two totals agree. */}
          <Stat name={`Total · ${pumpDays.length} day${pumpDays.length === 1 ? '' : 's'}`} value={tidyVolume(pumpDays.reduce((x, i) => x + summaries[i].pumpVolume, 0), unit)} />
        </div>
        <p className={`supply-verdict ${trend.state}`} data-testid="supply-trend">
          {supplyVerdict(trend, unit)}
        </p>
        <StackedBars days={days.map((d, i) => ({ label: label(d), date: d, parts: [{ value: summaries[i].pumpVolume, color: 'var(--purple)' }] }))} formatTick={(v) => String(Math.round(v))} average={avg || undefined} valueText={(v) => `${formatVolume(v, unit) || `0 ${volumeLabel(unit)}`} pumped`} />
        <About>
          <p data-testid="supply-windows">
            The last 7 full days: {supplyWindowLine(trend.recent, unit)}. The 7 before: {supplyWindowLine(trend.prior, unit)}. A day with nothing logged is left out, not counted as zero. Settings › Notifications can warn of three low days in a row.
          </p>
          <p>The dashed line is the average on full days with pumping. Bars above it are better days.</p>
          {nicu ? (
            <p data-testid="nicu-pump-note">
              For a baby in the NICU, lactation teams aim for 8 or more sessions in 24 hours with one at night, about 500 mL a day by the end of the first week and 750 mL by the end of the second (UW Medicine; Children&apos;s Mercy NICU). In a 2023 study of 427 NICU mothers, 5 or more sessions a day by day 5 was what predicted reaching full volume. After two weeks, 750 mL or more is full supply, 350–500 mL borderline and under 350 mL low. The first two weeks are building, so the volume is never called low then. Counted from the birth, over full days with a session logged.
            </p>
          ) : null}
        </About>
      </section>
      <section className="card card-pad stack" data-testid="pump-compare">
        <h3>Which pump does best</h3>
        <PumpChart compared={compared} unit={unit} untagged={inRange.filter((p) => !pumpOf(p.tags) && p.amount !== null && p.amount !== undefined)} child={child.id} />
      </section>
    </>
  )
}

function GrowthSummary({ data, loading, child, sex, age }: { data: ReturnType<typeof useGrowth>['data']; loading: boolean; child: Child; sex: Sex | null; age: AgeBasis }) {
  const [metric, setMetric] = useState<'weight' | 'height' | 'head'>('weight')
  const [view, setView] = useState<'recent' | 'age'>('recent')
  const [chosen, setChosen] = useState<GrowthRef | null>(null)
  const { prefs } = usePrefs()
  const { settings } = useChildSettings(child.id)
  if (loading || !data) return <p className="muted small">Loading growth…</p>
  const unit = prefs.units.weight
  const gainNow = metric === 'weight' ? weightGain(data.weights, unit, age, settings.weightGoalGPerDay, undefined, settings.weightGoalSince) : null
  const verdict = gainNow ? gainVerdict(gainNow, unit) : null
  const perDay = gainNow ? (gainNow.sinceGoal ?? gainNow.week ?? gainNow.sinceLast)?.perDay : undefined
  // A baby born early is on the WHO charts by corrected age: they count from the due date, and a measurement
  // before it has no percentile (Settings › Born early).
  const chartFrom = parseDate(normsFrom(age, new Date()))
  const corrected = chartFrom.getTime() !== parseDate(child.birth_date).getTime()
  const whoMetric: GrowthMetric = metric === 'weight' ? 'weight' : metric === 'height' ? 'length' : 'head'
  const toMetricUnit = (v: number) => (metric === 'weight' ? convertWeight(v, unit, 'kg') : convertLength(v, prefs.units.length, 'cm'))
  const fromMetricUnit = (v: number) => (metric === 'weight' ? convertWeight(v, 'kg', unit) : convertLength(v, 'cm', prefs.units.length))
  const nowAge = judgedAge(age, new Date())
  const gainText = nowAge.hold ? holdNote(nowAge.hold) : expectedWeightGain(nowAge.ageMonths).text
  const points =
    metric === 'weight'
      ? data.weights.map((w) => ({ x: growthAt(w), y: w.weight, timed: growthEntryTime(w) !== null }))
      : metric === 'height'
        ? data.heights.map((h) => ({ x: growthAt(h), y: h.height, timed: growthEntryTime(h) !== null }))
        : data.heads.map((h) => ({ x: growthAt(h), y: h.head_circumference, timed: growthEntryTime(h) !== null }))
  points.sort((a, b) => a.x.getTime() - b.x.getTime())
  const fmt = (v: number) => (metric === 'weight' ? formatWeight(v, unit) : formatLength(v, prefs.units.length))
  const formatY = (v: number) => (metric === 'weight' ? weightTick(v, unit) : `${Math.round(v * 10) / 10}`)
  const latest = points[points.length - 1]
  // Where a measurement sits on its own chart: the preterm chart until 50 weeks for a baby born early, else the WHO
  // standard (growth-reference.ts), the same on the child's page and the pediatrician report.
  const placedAt = (p: { x: Date; y: number }) => percentileAt(whoMetric, sex, age, p.x, toMetricUnit(p.y))
  // "below the 1st percentile · below the typical range; worth discussing…": the place in the header, the advice in the fold.
  const [pctShort, pctAdvice] = latest ? describePlaced(placedAt(latest)).split(' · ') : ['', undefined]
  // A baby born early has two charts, and each measurement is on one: the growth chart opens on the one the latest
  // is read against, with a switch only when there are measurements on both.
  const refs = points.map((p) => referenceAt(age, p.x)?.ref ?? null)
  const onFenton = refs.includes('fenton')
  const onWho = refs.includes('who')
  const latestRef = refs[refs.length - 1] ?? null
  const chartRef: GrowthRef = onFenton && onWho ? (chosen ?? latestRef ?? 'who') : onFenton ? 'fenton' : 'who'
  // Each day's weighing is held to the rate from wherever she was at the check before: a slow start is not
  // carried into every later day (the line from the first weighing could never be reached once she was behind).
  const rate = gainNow ? checkRate(gainNow) : null
  const checks = rate && metric === 'weight' ? weightChecks(data.weights, unit, rate.gramsPerDay, gainNow?.goalStart) : []
  const tally = checks.length ? checkTally(checks) : null
  const lastCheck = checks[checks.length - 1] ?? null
  const checkAt = new Map(checks.map((c) => [c.at.getTime(), c]))
  const tones = points.map((p) => {
    const c = checkAt.get(p.x.getTime())
    return c ? (c.met ? ('met' as const) : ('missed' as const)) : null
  })
  const targets = checks.map((c) => ({ from: { x: c.since, y: c.fromY }, to: { x: c.at, y: c.targetY } }))
  // The axis fits the child's own line: a 4 oz gain must read as one, not vanish under a 12 lb 97th percentile.
  const minSpan = metric === 'weight' ? (unit === 'lb' ? 0.5 : 0.25) : prefs.units.length === 'in' ? (metric === 'head' ? 0.5 : 1) : metric === 'head' ? 1 : 2
  const steps = metric === 'weight' && unit === 'lb' ? LB_STEPS : undefined
  const grams = (v: number) => convertWeight(v, unit, 'kg') * 1000
  const valueText = (y: number) => (metric === 'weight' && unit === 'lb' ? `${fmt(y)} · ${Math.round(grams(y)).toLocaleString()} g` : fmt(y))
  const describe = (i: number): PointText => {
    const p = points[i]
    const prev = points[i - 1]
    const when = format(p.x, p.timed ? 'EEE, MMM d · h:mm a' : 'EEE, MMM d')
    const c = checkAt.get(p.x.getTime())
    const check = c ? { text: checkDetail(c), met: c.met } : null
    if (!prev) return { value: valueText(p.y), when, change: null, check }
    const since = isSameDay(prev.x, p.x) && prev.timed ? format(prev.x, 'h:mm a') : format(prev.x, 'MMM d')
    const diff = p.y - prev.y
    const change = metric === 'weight' ? formatGrams(grams(p.y) - grams(prev.y), unit) : `${diff >= 0 ? '+' : '−'}${formatLength(Math.abs(diff), prefs.units.length)}`
    return { value: valueText(p.y), when, change: `${change} since ${since}`, check }
  }
  // A dot's place is read on its own chart (growth-reference.ts): one from before 50 weeks, also drawn on the WHO view
  // of a baby born early, still says where it sits on the preterm chart, as the header and the child's page do.
  const describeAge = (i: number): PointText => {
    const p = points[i]
    return { value: valueText(p.y), when: `Age ${formatAge(normsFrom(age, p.x), p.x)}${corrected ? ' corrected' : ''} · ${format(p.x, 'MMM d')}`, change: describePlaced(placedAt(p)).split(' · ')[0] || null }
  }
  const describeFenton = (i: number): PointText => {
    const p = points[i]
    const pma = postmenstrualDays(age, p.x)
    return { value: valueText(p.y), when: `${pma !== null ? `${describeWeeks(pma)} · ` : ''}${format(p.x, 'MMM d')}`, change: describePlaced(placedAt(p)) || null }
  }
  const kids = sex === 'male' ? 'boys' : 'girls'
  const noun = metric === 'weight' ? 'weighing' : 'measurement'
  return (
    <section className="card card-pad stack">
      <Segmented label="Growth metric" size="sm" options={[{ value: 'weight', label: 'Weight' }, { value: 'height', label: 'Height' }, { value: 'head', label: 'Head' }]} value={metric} onChange={setMetric} />
      {latest ? (
        <p>
          <span className="strong" style={{ fontSize: 'var(--text-xl)' }}>
            {fmt(latest.y)}
          </span>
          <span className="small muted">
            {' '}
            · {format(latest.x, 'MMM d')}
            {pctShort ? ` · ${pctShort}` : ''}
          </span>
        </p>
      ) : null}
      {points.length ? <Segmented label="Chart" size="sm" options={[{ value: 'recent', label: 'Recent' }, { value: 'age', label: 'Growth chart' }]} value={view} onChange={setView} /> : null}
      {view === 'age' && points.length && sex && onFenton && onWho ? (
        <Segmented label="Which growth chart" size="sm" options={[{ value: 'fenton', label: 'Preterm · to 50 wk' }, { value: 'who', label: 'WHO · after' }]} value={chartRef} onChange={setChosen} />
      ) : null}
      {view === 'age' && points.length && chartRef === 'fenton' ? (
        sex ? (
          <>
            <FentonChart key={metric} points={points} age={age} sex={sex} metric={whoMetric} fromMetric={fromMetricUnit} formatY={formatY} steps={steps} describe={describeFenton} noun={noun} />
            <ChartKey
              items={[
                { label: child.first_name, mark: 'dot', color: 'var(--text-strong)' },
                { label: '10th–90th', mark: 'swatch', color: 'color-mix(in srgb, var(--green) 45%, transparent)' },
                { label: '3rd–97th', mark: 'swatch', color: 'color-mix(in srgb, var(--yellow) 50%, transparent)' },
                { label: 'Outside', mark: 'swatch', color: 'color-mix(in srgb, var(--red) 30%, transparent)' },
              ]}
            />
          </>
        ) : (
          <p className="small muted" data-testid="fenton-chart-needs-sex">
            Set boy or girl in Settings, Profile &amp; growth, to see the growth chart: the curves differ for boys and girls.
          </p>
        )
      ) : view === 'age' && points.length ? (
        sex ? (
          <>
            <GrowthAgeChart key={metric} points={points} birth={chartFrom} startLabel={corrected ? 'Due' : 'Birth'} sex={sex} metric={whoMetric} fromMetric={fromMetricUnit} formatY={formatY} steps={steps} describe={describeAge} noun={noun} />
            <ChartKey
              items={[
                { label: child.first_name, mark: 'dot', color: 'var(--text-strong)' },
                { label: '25th–75th', mark: 'swatch', color: 'color-mix(in srgb, var(--green) 45%, transparent)' },
                { label: '2nd–98th', mark: 'swatch', color: 'color-mix(in srgb, var(--yellow) 50%, transparent)' },
                { label: 'Outside', mark: 'swatch', color: 'color-mix(in srgb, var(--red) 30%, transparent)' },
              ]}
            />
          </>
        ) : (
          <p className="small muted" data-testid="age-chart-needs-sex">
            Set boy or girl in Settings, Profile &amp; growth, to see the growth chart: the WHO curves differ for boys and girls.
          </p>
        )
      ) : (
        <>
          <LineChart key={metric} points={points} formatY={formatY} color="var(--green)" minSpan={minSpan} steps={steps} describe={describe} noun={noun} targets={targets} tones={tones} />
          {points.length ? (
            <ChartKey
              items={[
                { label: child.first_name, mark: 'line', color: 'var(--green)' },
                ...(checks.length
                  ? [
                      { label: 'Met', mark: 'dot' as const, color: 'var(--green)' },
                      { label: 'Missed', mark: 'dot' as const, color: 'var(--red)' },
                      { label: `${rate!.kind === 'goal' ? 'Goal' : 'Typical'} ${rate!.gramsPerDay} g/day from each check`, mark: 'target' as const },
                    ]
                  : []),
              ]}
            />
          ) : null}
        </>
      )}
      {gainNow && (gainNow.sinceLast || gainNow.week) ? (
        <div className="stack gain" data-testid="weight-gain">
          <div className="stat-grid">
            {lastCheck ? (
              <Stat name="Last check" value={formatGrams(lastCheck.grams, unit)} detail={checkDetail(lastCheck)} tone={lastCheck.met ? 'met' : 'missed'} testId="last-check" />
            ) : gainNow.sinceLast ? (
              <Stat name={`Since ${gainNow.sinceLast.days === 1 ? 'yesterday' : format(gainNow.sinceLast.since, 'MMM d')}`} value={formatGrams(gainNow.sinceLast.grams, unit)} detail={stepCompares(gainNow)} />
            ) : null}
            {tally ? <Stat name="Checks met" value={`${tally.met} of ${tally.of}`} detail={tally.of === 1 ? 'the last check' : `the last ${tally.of} checks`} testId="checks-met" /> : null}
            {gainNow.week && weekBesideGoal(gainNow) && !(gainNow.sinceLast && sameStep(gainNow.sinceLast, gainNow.week)) ? <Stat name={`Last ${gainNow.week.days} days`} value={formatGrams(gainNow.week.grams, unit)} /> : null}
            {/* The verdict line under the tiles already leads with the rate; a Per day tile beside it would say it twice. */}
            {verdict?.includes(formatPerDay(perDay!, unit)) ? null : (
              <Stat name="Per day" value={formatGrams(perDay!, unit)} detail={gainNow.sinceGoal ? `since ${format(gainNow.sinceGoal.start, 'MMM d')} · goal ${gainNow.goal}` : `over ${(gainNow.week ?? gainNow.sinceLast)!.days} days`} />
            )}
          </div>
          {verdict ? <TypicalLine text={verdict} /> : null}
          {/* Three misses in a row is a pattern, not a weighing: the one line here a parent has to act on. */}
          {tally && tally.missedInRow >= MISSES_IN_A_ROW ? (
            <p className="small goal-start-missing" data-testid="checks-alert">
              Under the {rate!.label} at the last {tally.missedInRow} checks in a row. One weighing swings, three in a row is a pattern: worth telling the pediatrician.
            </p>
          ) : null}
          {gainNow.goal !== null && !gainNow.goalStart ? (
            <p className="small goal-start-missing" data-testid="goal-start-missing">
              Every weighing is held to the {gainNow.goal} g/day goal. Set the day the doctor gave it (Settings › Weight gain goal) and the days before it are left alone.
            </p>
          ) : null}
        </div>
      ) : metric === 'weight' ? (
        <TypicalLine text={gainText} />
      ) : null}
      <About testId="growth-about">
        <p>Tap a dot, or slide along the chart, to see each {noun}.</p>
        {view === 'recent' && checks.length ? (
          <p data-testid="checks-note">
            Each day&apos;s last weighing is a check. The dashed step starts where {child.first_name} was at the check before and rises at {rate!.kind === 'goal' ? `the doctor's ${rate!.gramsPerDay} g a day` : `${rate!.gramsPerDay} g a day, the low end of typical for this age`}: a dot on or above its end met it (green), below it missed (red). Each check starts again from the last weighing, so a slow start is never carried forward. One weighing can swing ±{DAY_TO_DAY_SWING_G} g with feeds, diapers and the time of day, so a single miss is mostly noise; three in a row is worth raising.
          </p>
        ) : null}
        {/* Without checks (no goal, first two weeks) the step tile stands alone: say what one day is worth. */}
        {view === 'recent' && !checks.length && gainNow?.sinceLast ? <p data-testid="gain-noise">{stepNoiseNote(gainNow)}</p> : null}
        {view === 'age' && sex && chartRef === 'fenton' ? (
          <p data-testid="fenton-note">
            The Fenton preterm growth chart for {kids} ({FENTON?.edition}), made for following the growth of babies born before 37 weeks. Along the bottom are weeks of pregnancy: the weeks at birth plus the time since, so {child.first_name} is plotted at the age the pregnancy would have reached. Lines: the 3rd, 10th, 50th, 90th and 97th percentiles; the dashed line is 40 weeks, the due date. The chart ends at 50 weeks, where it meets the WHO standard: measurements after that are on the WHO chart, by corrected age. The place on this chart is given as it is, without a verdict; the care team plots the same chart.
          </p>
        ) : null}
        {view === 'age' && sex && chartRef === 'who' ? (
          <p data-testid="percentile-note">
            The WHO growth standard for {kids}, the chart CDC and the AAP use from birth to 2 years. Lines: the 2nd, 5th, 10th, 25th, 50th, 75th, 90th, 95th and 98th percentiles. Doctors look closer below the 2nd or above the 98th, and when the dots cross down through lines over several weeks; following one curve matters more than which curve it is. The whole chart runs from birth to 3, 6, 12 or 24 months, like the card at the doctor's. Zoom in fits it to {child.first_name}: from birth to a little past today, as tall as the measurements and the lines either side of them, with the lines further out labelled where they leave the top.
            {pctAdvice ? ` ${pctAdvice.charAt(0).toUpperCase()}${pctAdvice.slice(1)}.` : ''}
          </p>
        ) : null}
        {view === 'age' && sex && corrected ? (
          <p data-testid="corrected-note">
            {child.first_name} was born early, so the chart counts from the due date (corrected age), the way pediatricians plot a preterm baby until two. Measurements before the due date are not on it: the WHO curves start at a term birth, and the NICU uses a preterm chart for those weeks.
          </p>
        ) : null}
        {view === 'recent' ? <p>The view is fitted to the {noun}s so a few ounces show; the Growth chart view puts them on the WHO curves by age.</p> : null}
        {gainNow ? (
          <p>
            {gainNow.goal === null
              ? 'The pediatrician gave a grams-a-day goal? Enter it in Settings › Weight gain goal and every check is held to it.'
              : gainNow.sinceGoal
                ? `Goal from Settings: ${gainNow.goal} g/day from ${format(gainNow.sinceGoal.start, 'MMM d')}. The rate in the line under the tiles runs through every weighing since then, so one heavy or light weighing moves it less.`
                : gainNow.goalStart
                  ? `Goal from Settings: ${gainNow.goal} g/day from ${format(gainNow.goalStart, 'MMM d')}.`
                  : `Goal from Settings: ${gainNow.goal} g/day, with no start day yet.`}
          </p>
        ) : null}
      </About>
    </section>
  )
}

function sameStep(a: { days: number; grams: number }, b: { days: number; grams: number }): boolean {
  return a.days === b.days && Math.round(a.grams) === Math.round(b.grams)
}


function Stat({ name, value, detail, tone, status, swatch, testId }: { name: string; value: string; /** A small line under the value. */ detail?: string | null; tone?: 'met' | 'missed'; /** Where the value sits for the age: a dot before the detail. */ status?: NormStatus | null; /** The colour this figure has in the chart below. */ swatch?: string; testId?: string }) {
  return (
    <div className={tone ? `stat is-${tone}` : 'stat'} data-testid={testId}>
      <span className="stat-name">
        {swatch ? <i className="stat-swatch" style={{ background: swatch }} aria-hidden /> : null}
        {name}
      </span>
      <span className="stat-value">{value}</span>
      {detail ? (
        <span className={status ? `stat-detail status-${status}` : 'stat-detail'}>
          {status ? <i className="glance-dot" aria-hidden /> : null}
          {detail}
        </span>
      ) : null}
    </div>
  )
}

function SolidsSummary({ events }: { events: EventSets }) {
  const solids = events.feedings.filter((f) => f.type === 'solid food')
  const tried = foodsTried(solids.map((f) => f.notes))
  const reactions = solids.map((f) => decodeSolidsNotes(f.notes))
  const loved = new Set(reactions.filter((r) => r.reaction === 'loved').flatMap((r) => r.foods))
  const disliked = new Set(reactions.filter((r) => r.reaction === 'disliked').flatMap((r) => r.foods))
  const allergic = new Set(reactions.filter((r) => r.reaction === 'allergic').flatMap((r) => r.foods))
  return (
    <section className="card card-pad stack">
      <h3>Solids</h3>
      <div className="stat-grid">
        <Stat name="Meals logged" value={String(solids.length)} />
        <Stat name="Foods tried" value={String(tried.length)} />
        <Stat name="Loved" value={String(loved.size)} />
        <Stat name="Reactions" value={String(allergic.size)} />
      </div>
      {tried.length ? (
        <div className="food-selected">
          {tried.map((t) => (
            <span key={t} className={`food-selected-chip static ${allergic.has(t) ? 'text-medicine' : disliked.has(t) ? 'muted' : ''}`}>
              {FOOD_BY_LABEL.get(t)?.emoji ?? '🍽️'} {t}
              {allergic.has(t) ? ' ⚠️' : loved.has(t) ? ' 😍' : ''}
            </span>
          ))}
        </div>
      ) : (
        <p className="muted small">No solids logged yet.</p>
      )}
    </section>
  )
}

function ActivitySummary({ days, events, label, now }: { days: Date[]; events: EventSets; label: (d: Date) => string; now: Date }) {
  const all = [...events.activities.map((a) => ({ start: a.start, end: a.end, type: a.type })), ...events.tummy.map((t) => ({ start: t.start, end: t.end, type: 'tummy' }))]
  const perDay = days.map((d) => all.filter((a) => startOfDay(parseDate(a.start)).getTime() === d.getTime()))
  const minutes = (a: { start: string; end: string | null }) => (a.end ? (parseDate(a.end).getTime() - parseDate(a.start).getTime()) / 60_000 : 0)
  const byType = new Map<string, number>()
  for (const a of all) byType.set(a.type, (byType.get(a.type) ?? 0) + 1)
  if (!all.length) return <ListSummary title="Activities" rows={[]} />
  return (
    <section className="card card-pad stack">
      <h3>Activities</h3>
      <div className="stat-grid">
        <Stat name="Sessions" value={String(all.length)} />
        <Stat name="Tummy time / day" value={`${Math.round(fullDayAverage(perDay.map((list) => list.filter((a) => a.type === 'tummy').reduce((x, a) => x + minutes(a), 0)), days, now))}m`} />
      </div>
      <StackedBars integer days={days.map((d, i) => ({ label: label(d), date: d, parts: [{ value: perDay[i].length, color: 'var(--lime)' }] }))} formatTick={(v) => String(Math.round(v))} valueText={(v) => `${Math.round(v)} activit${Math.round(v) === 1 ? 'y' : 'ies'}`} />
      <div className="food-selected">
        {[...byType.entries()].map(([t, n]) => (
          <span key={t} className="food-selected-chip static">
            {ACTIVITY_LABEL[t] ?? (t === 'tummy' ? 'Tummy time' : t)} · {n}
          </span>
        ))}
      </div>
    </section>
  )
}

function TemperatureSummary({ events, unit, ageMonths, age }: { events: EventSets; unit: 'c' | 'f'; ageMonths: number; /** A reading is judged by the age on its day. */ age: AgeBasis }) {
  const pts = [...events.temperature].sort((a, b) => parseDate(a.time).getTime() - parseDate(b.time).getTime()).map((t) => ({ x: parseDate(t.time), y: t.temperature }))
  const feverAt = unit === 'f' ? 100.4 : 38
  const latest = pts[pts.length - 1]
  const status = latest ? feverStatus(unit === 'f' ? fToC(latest.y) : latest.y, judgedAge(age, latest.x).ageMonths) : null
  if (!pts.length) return <ListSummary title="Temperature" rows={[]} />
  return (
    <section className="card card-pad stack">
      <h3>Temperature</h3>
      <div className="stat-grid">
        <Stat name="Readings" value={String(pts.length)} />
        <Stat name="Highest" value={pts.length ? formatTemp(Math.max(...pts.map((p) => p.y)), unit) : '—'} />
        <Stat name="Fever readings" value={String(pts.filter((p) => p.y >= feverAt).length)} />
      </div>
      <LineChart points={pts} formatY={(v) => v.toFixed(1)} color="var(--coral)" />
      {status ? <TypicalLine text={`Latest reading: ${status.text}`} /> : null}
      <About>
        <p>Fever is 38 °C / 100.4 °F or higher{ageMonths < 3 ? '; under 3 months any fever needs a same-day call' : ''}.</p>
      </About>
    </section>
  )
}

function ListSummary({ title, rows, empty = 'Nothing logged in this period.', onOpen }: { title: string; rows: { id: number; when: string; text: string }[]; empty?: string; /** Rows open their entry when given. */ onOpen?: (id: number) => void }) {
  const sorted = [...rows].sort((a, b) => parseDate(b.when).getTime() - parseDate(a.when).getTime())
  const cells = (r: { when: string; text: string }) => (
    <>
      <span className="muted small" style={{ minWidth: 88 }}>
        {format(parseDate(r.when), r.when.length > 10 ? 'MMM d, h:mm a' : 'MMM d, yyyy')}
      </span>
      <span className="strong">{r.text}</span>
    </>
  )
  return (
    <section className="card card-pad stack">
      <h3>{title}</h3>
      {sorted.length === 0 ? <p className="muted small">{empty}</p> : null}
      <ul className="plain-list">
        {sorted.map((r) =>
          onOpen ? (
            <li key={r.id}>
              <button type="button" className="plain-row plain-row-btn" onClick={() => onOpen(r.id)}>
                {cells(r)}
              </button>
            </li>
          ) : (
            <li key={r.id} className="plain-row">
              {cells(r)}
            </li>
          ),
        )}
      </ul>
    </section>
  )
}
