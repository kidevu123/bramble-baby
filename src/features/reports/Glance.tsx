import { BottleTiltIcon, ChevronRightIcon, DiaperIcon, MoonIcon, PillIcon, PlayBlocksIcon, PumpIcon, RulerIcon, ScaleIcon, SpoonIcon, ThermoIcon, TummyIcon } from '../../components/icons'
import type { TimelineItem } from '../../lib/events'
import type { EventKind } from '../../lib/api/types'
import type { DayLogGroup, DayLogKey, ExtraKey, ExtraStat, GlanceKey, GlanceStat, GlanceStatus, OverviewRow } from '../../lib/reports'
import { formatDurationShort, formatTime } from '../../lib/time'
import { KIND_MARK } from '../../components/icons/kinds'
import { caregiverName } from '../../lib/caregiver'
import { logLine } from '../../lib/reports'
import '../home/timeline.css'
import { Spark } from './charts'
import './glance.css'

const ICON: Record<GlanceKey, typeof MoonIcon> = { sleep: MoonIcon, feeds: BottleTiltIcon, diapers: DiaperIcon, pumping: PumpIcon }
const TONE: Record<GlanceKey, string> = { sleep: 'sleep', feeds: 'feeding', diapers: 'diaper', pumping: 'pumping' }
const SPARK: Record<GlanceKey, string> = { sleep: 'var(--teal)', feeds: 'var(--orange)', diapers: 'var(--yellow)', pumping: 'var(--purple)' }

function statusWord(status: GlanceStatus): string | null {
  return status === 'typical' ? 'typical for age' : status === 'low' ? 'below typical' : status === 'high' ? 'above typical' : null
}

/**
 * The Day view's first screen: four tiles with the day's totals, each against the child's own week
 * ("usual 9h 10m") and the age-typical range. A tap opens that category in Trends.
 */
export function DayGlance({ stats, onOpen }: { stats: GlanceStat[]; onOpen: (key: GlanceKey) => void }) {
  if (!stats.length) return null
  return (
    <ul className="glance-grid" aria-label="At a glance">
      {stats.map((s) => {
        const Icon = ICON[s.key]
        const word = statusWord(s.status)
        return (
          <li key={s.key} className="glance-cell">
          <button type="button" className={`glance-tile soft-${TONE[s.key]} status-${s.status}`} onClick={() => onOpen(s.key)} aria-label={`${s.label}: ${s.value}, ${s.detail}${s.usual ? `, usual ${s.usual}` : ''}${word ? `, ${word}` : ''}`}>
            <span className="glance-head">
              <span className={`icon-circle sm tone-${TONE[s.key]}`} aria-hidden>
                <Icon />
              </span>
              <span className="glance-label">{s.label}</span>
            </span>
            <span className="glance-figure">
              <span className="glance-value">{s.value}</span>
              <span className="glance-detail">{s.detail}</span>
            </span>
            <span className="glance-foot">
              {s.usual ? <span className="glance-usual">usual {s.usual}</span> : <span className="glance-usual">no week to compare yet</span>}
              {word ? (
                <span className="glance-status">
                  <i className="glance-dot" aria-hidden /> {word}
                </span>
              ) : null}
            </span>
          </button>
          </li>
        )
      })}
    </ul>
  )
}

/** The Trends overview: one row per category with its daily average, a sparkline of the range and where it sits for the age. */
export function Overview({ rows, onOpen }: { rows: OverviewRow[]; onOpen: (key: GlanceKey) => void }) {
  return (
    <section className="card overview" aria-label="Overview">
      {rows.map((r) => {
        const Icon = ICON[r.key]
        return (
          <button key={r.key} type="button" className={`overview-row status-${r.status}`} onClick={() => onOpen(r.key)}>
            <span className={`icon-circle sm tone-${TONE[r.key]}`} aria-hidden>
              <Icon />
            </span>
            <span className="overview-main">
              <span className="overview-top">
                <span className="overview-label">{r.label}</span>
                <Spark values={r.series} color={SPARK[r.key]} />
              </span>
              <span className="overview-figure">
                <span className="overview-avg">{r.average}</span>
                <span className="overview-unit">{r.unit}</span>
              </span>
              <span className="overview-note">
                {r.status !== 'none' ? <i className="glance-dot" aria-hidden /> : null}
                {r.note}
              </span>
            </span>
            <ChevronRightIcon className="chev" aria-hidden />
          </button>
        )
      })}
    </section>
  )
}

const EXTRA_ICON: Record<ExtraKey, typeof MoonIcon> = { calories: BottleTiltIcon, weight: ScaleIcon, height: RulerIcon, head: RulerIcon, temperature: ThermoIcon, medicine: PillIcon, tummy: TummyIcon, solids: SpoonIcon, activity: PlayBlocksIcon }
const EXTRA_TONE: Record<ExtraKey, string> = { calories: 'feeding', weight: 'growth', height: 'growth', head: 'growth', temperature: 'temperature', medicine: 'medicine', tummy: 'activity', solids: 'solids', activity: 'activity' }

/** Under the strip: what the day's entries below do not say themselves, its calories and what was measured. Each opens its category in Trends. */
export function DayExtras({ rows, onOpen }: { rows: ExtraStat[]; onOpen: (cat: ExtraStat['cat']) => void }) {
  if (!rows.length) return null
  return (
    <section className="card overview" aria-label="More for this day">
      {rows.map((r) => {
        const Icon = EXTRA_ICON[r.key]
        return (
          <button key={r.key} type="button" className="overview-row extra-row" onClick={() => onOpen(r.cat)} data-testid={`extra-${r.key}`}>
            <span className={`icon-circle sm tone-${EXTRA_TONE[r.key]}`} aria-hidden>
              <Icon />
            </span>
            <span className="overview-main">
              <span className="overview-figure">
                <span className="overview-label">{r.label}</span>
                <span className="overview-avg extra-value">{r.value}</span>
              </span>
              <span className="overview-note">{r.detail}</span>
            </span>
            <ChevronRightIcon className="chev" aria-hidden />
          </button>
        )
      })}
    </section>
  )
}

/** The kind whose colour and drawing a group's heading wears. */
const LOG_KIND: Record<Exclude<DayLogKey, 'other'>, EventKind> = { feeds: 'bottle', diapers: 'diaper', sleep: 'sleep', pumping: 'pumping', solids: 'solids', temperature: 'temperature', medicine: 'medicine', tummy: 'tummy', activity: 'activity' }

/**
 * Everything logged that day, by kind, oldest first, so a family can check nothing was missed. The tiles above hold the
 * counts; a heading here adds only what they do not say: the longest gap between feeds or diapers, whether a temperature
 * was normal. Every row opens the entry to edit, like the timeline on Home.
 */
export function DayLog({ groups, notes, onEdit, names }: { groups: DayLogGroup[]; notes: ExtraStat[]; onEdit: (item: TimelineItem) => void; names?: Record<string, string> }) {
  return (
    <section className="day-log stack" aria-label="Everything logged" data-testid="day-log">
      <h3>Everything logged</h3>
      {groups.length === 0 ? <p className="small muted day-log-empty">No feeds, diapers, sleep or pumping logged this day.</p> : null}
      {groups.map((g) => {
        const note = notes.find((n) => n.key === g.key)?.note
        const Icon = g.key === 'other' ? null : KIND_MARK[LOG_KIND[g.key]]
        return (
          <div key={g.key} className="day-log-group" data-testid={`day-log-${g.key}`}>
            <div className="day-log-title">
              <span className="day-log-name">
                {Icon && g.key !== 'other' ? (
                  <span className={`icon-circle sm tone-${LOG_KIND[g.key]}`} aria-hidden>
                    <Icon />
                  </span>
                ) : null}
                {g.title}
              </span>
              {g.longestGap && g.items.length > 1 ? (
                <span className="small muted day-log-gap">
                  Longest gap {formatDurationShort(g.longestGap.seconds)}, {formatTime(g.longestGap.from)} – {formatTime(g.longestGap.to)}
                </span>
              ) : note ? (
                <span className="small muted">{note}</span>
              ) : null}
            </div>
            <ul className="tl-list card">
              {g.items.map((item) => {
                const by = caregiverName(item.by ?? null, names)
                const line = logLine(item, g.key)
                return (
                  <li key={item.key}>
                    <button type="button" className="tl-row day-row" onClick={() => onEdit(item)}>
                      <span className="tl-time">{line.when}</span>
                      <span className="grow day-line">{line.text.replace(/(\dh) (\d+m)/, '$1\u00a0$2').replaceAll(' · ', '\u00a0· ')}</span>
                      {by ? <span className="tl-by">{by}</span> : null}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </section>
  )
}
