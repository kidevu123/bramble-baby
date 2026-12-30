import { BackButton } from '../../components/nav/BackButton'
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { BellIcon, BottleIcon, ChartIcon, FaceIcon, HeartIcon, JugIcon, Logo, MoonIcon, PlugIcon, PumpIcon, ScaleIcon, SleepZIcon, SlidersIcon, SunIcon, TagIcon, WidgetIcon } from '../../components/icons'
import { Button } from '../../components/ui/Button'
import { Segmented } from '../../components/ui/Segmented'
import { Sheet } from '../../components/ui/Sheet'
import { useChildren } from '../../hooks/useChildren'
import { useGoBack } from '../../hooks/useGoBack'
import { useIntegrations } from '../../hooks/useIntegrations'
import { rangeDays, rangeRead, useChildEvents, useGrowth } from '../../hooks/useEvents'
import { usePrinterStatus } from '../../hooks/useMilk'
import { usePeople } from '../../hooks/usePeople'
import { usePrefs } from '../../hooks/usePrefs'
import { useOutbox } from '../../hooks/useOutbox'
import { fetchProfile, logout } from '../../lib/api/auth'
import { companion, type ChildSettings, type NudgeKind, type NudgeSettings as NudgeSettingsValue, type PrinterStatus } from '../../lib/api/companion'
import { qk } from '../../lib/api/keys'
import { downloadText, timelineToCsv } from '../../lib/csv'
import { buildTimeline } from '../../lib/events'
import foodCredits from '../../lib/food-credits.json'
import { integrationsSummary } from '../../lib/integrations'
import { labelSize } from '../../lib/labels'
import { capitalise, peopleSummary } from '../../lib/people'
import { parseDate } from '../../lib/time'
import type { Theme } from '../../lib/prefs'
import { volumeLabel } from '../../lib/units'
import { applyUpdate, BUILD, onUpdateReady } from '../../lib/update'
import { releasesUpTo } from '../../lib/whats-new'
import { WhatsNewSheet } from '../whats-new/WhatsNew'
import { NotificationStatus } from '../notifications/NotificationStatus'
import { PushContact } from '../notifications/PushContact'
import { TimeZoneLine } from '../notifications/TimeZoneLine'
import { NudgeSettings } from '../notifications/NudgeSettings'
import { useNotifications, type PushState } from '../notifications/useNotifications'
import { useNudges } from '../notifications/useNudges'
import { clockLabel } from '../../lib/nudges'
import { IntegrationsSheet } from './IntegrationsSheet'
import { SettingsRow } from './SettingsRow'
import { LabelSettingsSheet } from './LabelSettingsSheet'
import { PeopleSheet } from './PeopleSheet'
import { PretermSheet } from './PretermSheet'
import { WeighingSheet } from './WeighingSheet'
import { WidgetSheet } from './WidgetSheet'
import { WeightGoalSheet } from './WeightGoalSheet'
import { DayNightSheet } from './DayNightSheet'
import { NapSettingsSheet } from './NapSettingsSheet'
import { diaperText } from '../../lib/growth-note'
import { CaloriesSheet } from './CaloriesSheet'
import { FormulaSheet } from './FormulaSheet'
import { formulaProblem, formulaSummary } from '../../lib/formula'
import { FORMULA_KCAL_PER_OZ, powderOf } from '../../lib/fortify'
import { calorieTracking, type CalorieTracking } from '../../lib/calories'
import { PumpsSheet } from './PumpsSheet'
import { useChildSettings } from '../../hooks/useChildSettings'
import { ageBasis, pretermState } from '../../lib/preterm'
import { DEFAULT_PUMPS } from '../../lib/pumps'
import './more.css'

type Section = 'units' | 'notifications' | 'labels' | 'integrations' | 'people' | 'export' | 'pumps' | 'preterm' | 'calories' | 'formula' | 'weighing' | 'goal' | 'daynight' | 'nap' | 'widget'

/**
 * Settings: every configuration the app has, grouped, each row opening a focused sheet. A daily-use
 * screen that needs one of these sheets renders the same shared sheet in place (the milk label sheet
 * opens LabelSettingsSheet) instead of carrying its own settings or sending the user here.
 *
 * A header that stays put: Back, the person's name, and two round buttons on the other side (Appearance,
 * Sign out). Under it one card a subject: reminders and units first, then the child, the milk, the household.
 * Each row says its state in a few words, in orange when it needs a person, and its icon carries the colour of
 * what it is about (tones.css). The version line is under the cards. The list slides in from the right
 * (settings-in); the header does not move.
 */
export function MorePage() {
  const { prefs, update } = usePrefs()
  const { child } = useChildren()
  const navigate = useNavigate()
  const goBack = useGoBack()
  const [open, setOpen] = useState<Section | null>(null)
  const [news, setNews] = useState(false)

  const profile = useQuery({ queryKey: qk.profile, queryFn: fetchProfile, staleTime: Infinity })
  const username = profile.data?.user.username ?? null
  const people = usePeople()
  // The heading: who this phone is signed in as, the way the household knows them (their name, else
  // their role, else the login), so the page reads as theirs.
  const me = people.people?.find((p) => p.you) ?? null
  const heading = me?.name.trim() || me?.label || (username ? capitalise(username) : 'Settings')

  const notifications = useNotifications(child?.id ?? null)
  const nudges = useNudges(child?.id ?? null, open === 'notifications')
  const printer = usePrinterStatus()
  const integrations = useIntegrations()
  const notified = notificationSummary(notifications.state, nudges.settings)
  const { settings: childSettings } = useChildSettings(child?.id ?? null)
  const pumpNames = (childSettings.pumps ?? DEFAULT_PUMPS).map((p) => p.name)
  const health = useQuery({ queryKey: ['companion-health'], queryFn: () => companion.health().catch(() => null), staleTime: 60_000 })
  const [updateReady, setUpdateReady] = useState(false)
  useEffect(() => onUpdateReady(setUpdateReady), [])

  const [exportDays, setExportDays] = useState<'30' | '90' | '365'>('90')
  const exportRange = rangeDays(Number(exportDays))
  const events = useChildEvents(open === 'export' && child ? child.id : null, exportRange)
  const growth = useGrowth(open === 'export' && child ? child.id : null)
  // Everything means everything: weights, heights and head sizes ride along, and a list that failed to
  // load stops the download rather than handing over a file with a hole in it.
  const qc = useQueryClient()
  const reading = useIsFetching({ queryKey: ['events', child?.id ?? 0] }) + useIsFetching({ queryKey: ['growth', child?.id ?? 0] }) > 0
  const exportLoading = open === 'export' && (events.isLoading || growth.isLoading || reading)
  const exportFailed = open === 'export' && !exportLoading && Boolean(child) && !rangeRead(qc, child!.id, exportRange)
  function doExport() {
    if (!child || exportLoading || exportFailed) return
    const from = exportRange.from.getTime()
    const items = buildTimeline({ ...events, growth: growth.data }, prefs.units).filter((t) => t.at.getTime() >= from)
    downloadText(`${child.first_name.toLowerCase()}-bramble-${new Date().toISOString().slice(0, 10)}.csv`, timelineToCsv(items, child))
  }

  const units = prefs.units
  const setUnit = <K extends keyof typeof units>(k: K, v: (typeof units)[K]) => update({ units: { ...units, [k]: v } })
  const unitSummary = `${volumeLabel(units.volume)} · ${units.weight} · °${units.temp.toUpperCase()} · ${units.length}`
  const goalDays = childSettings.stashGoalDays ?? null
  const formulaKcal = calorieTracking(childSettings)?.formulaKcal ?? FORMULA_KCAL_PER_OZ
  const pretermSummary = child ? pretermState(ageBasis(child, childSettings)) : 'Off'
  const pumpSummary = pumpNames.length ? `${pumpNames.join(', ')}${goalDays ? ` · goal ${goalDays} days` : ''}` : 'Add your pumps to compare them'

  // Sign out is a round button in the header beside Appearance; a stray tap must not end the session,
  // so it asks once in a small card under the header.
  const [confirmOut, setConfirmOut] = useState(false)
  function signOut() {
    logout()
    // The sign-in page clears the cache when it mounts, after Settings has gone (its queries would refetch with no token).
    navigate('/signin', { replace: true })
  }
  const adminUrl = `${location.protocol}//${location.hostname}:8000/`
  const close = () => setOpen(null)

  // Appearance is one round button: each tap moves Auto -> Light -> Dark -> Auto. The icon shows the
  // current mode; a short line under it says what it is now and what the next tap does.
  const theme = prefs.theme
  const nextTheme = THEME_NEXT[theme]
  const [themeNote, setThemeNote] = useState(0)
  useEffect(() => {
    if (!themeNote) return
    const t = window.setTimeout(() => setThemeNote(0), 2000)
    return () => window.clearTimeout(t)
  }, [themeNote])
  function cycleTheme() {
    update({ theme: nextTheme })
    setConfirmOut(false)
    setThemeNote((n) => n + 1)
  }

  // The header stays at the top with the page's own background (Back, Appearance and Sign out always in
  // reach); a hairline appears under it once the list scrolls beneath it. Being opaque also keeps iOS from
  // drawing its soft blurred edge over the name, which it does to page content under the status bar.
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 2)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // "Dad" fits between Back and the two buttons at full size; "Grandma Josephine" does not, and squeezing
  // it there broke it mid-word. A name wider than that gap gets its own line under the buttons instead.
  const headRef = useRef<HTMLElement>(null)
  const nameRef = useRef<HTMLHeadingElement>(null)
  const [longName, setLongName] = useState(false)
  useLayoutEffect(() => {
    const head = headRef.current
    const name = nameRef.current
    if (!head || !name) return
    const measure = () => setLongName(nameTooWide(head, name))
    measure()
    void document.fonts?.ready.then(measure)
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [heading])
  const headClass = ['settings-head', scrolled ? 'scrolled' : '', longName ? 'long' : ''].filter(Boolean).join(' ')

  return (
    <>
      <main className="page settings-page">
        <header ref={headRef} className={headClass}>
          <BackButton onClick={goBack} />
          <span className="settings-head-text">
            <h1 ref={nameRef} className="settings-name">
              {heading}
            </h1>
            <span className="small muted">Settings</span>
          </span>
          <span className="settings-head-actions">
            <button type="button" className="settings-head-btn" onClick={cycleTheme} aria-label={`Appearance: ${THEME_NAME[theme]}. Tap for ${THEME_NAME[nextTheme]}`}>
              {theme === 'light' ? <SunIcon /> : theme === 'dark' ? <MoonIcon /> : <ThemeIcon />}
            </button>
            <button type="button" className={confirmOut ? 'settings-head-btn on' : 'settings-head-btn'} onClick={() => { setThemeNote(0); setConfirmOut((v) => !v) }} aria-label="Sign out" aria-expanded={confirmOut}>
              <SignOutIcon />
            </button>
          </span>
          {themeNote ? (
            <span key={themeNote} className="settings-pop settings-theme-note" role="status">
              <span className="strong">{THEME_NAME[theme]}</span> · tap again for {THEME_NAME[nextTheme]}
            </span>
          ) : null}
          {confirmOut ? <SignOutConfirm username={username} onCancel={() => setConfirmOut(false)} onConfirm={signOut} /> : null}
        </header>

        {/* What a parent comes here for most, with no heading: the reminders and the units this phone reads in. */}
        <SettingsGroup label="Reminders and units">
          <SettingsRow icon={<BellIcon />} title="Notifications" value={notified.text} attention={notified.attention} onClick={() => setOpen('notifications')} />
          <SettingsRow icon={<SlidersIcon />} title="Units" value={unitSummary} onClick={() => setOpen('units')} />
          <SettingsRow icon={<WidgetIcon />} title="Home Screen widget" value="The last feed at a glance, on an iPhone" onClick={() => setOpen('widget')} />
        </SettingsGroup>

        {/* The child: their page, then facts set once if at all: weight, then the shape of the day, then an early birth. */}
        <SettingsGroup label={child?.first_name ?? 'Your child'} heading>
          {/* The one way in to the child's own page: growth, what to expect at this age, the nap window, the profile. */}
          <SettingsRow tone="milestones" icon={<FaceIcon />} title="Profile & growth" value="Measurements, what to expect, naps" onClick={() => navigate('/child')} />
          <SettingsRow tone="growth" icon={<ChartIcon />} title="Weight gain goal" value={goalSummary(childSettings.weightGoalGPerDay ?? null, childSettings.weightGoalSince ?? null)} onClick={() => setOpen('goal')} />
          <SettingsRow tone="growth" icon={<ScaleIcon />} title="Weighing" value={childSettings.diaperGrams ? `Dry diaper ${diaperText(childSettings.diaperGrams, prefs.units.weight)}` : 'Take a dry diaper off a weighing'} onClick={() => setOpen('weighing')} />
          <SettingsRow tone="sleep" icon={<SunIcon />} title="Day and night" value={`Day is ${shortClock(childSettings.dayStart)} to ${shortClock(childSettings.dayEnd)}`} onClick={() => setOpen('daynight')} />
          <SettingsRow tone="sleep" icon={<SleepZIcon />} title="Nap window" value={napSummary(childSettings.napWindow)} onClick={() => setOpen('nap')} />
          {/* The one way in to the sleep plan: optional, so it sits here and not among the tabs. */}
          <SettingsRow tone="sleep" icon={<MoonIcon />} title="Sleep plan" value={childSettings.sleepPlanAnswers ? 'Built from the questionnaire' : 'Optional · a short questionnaire'} onClick={() => navigate('/plans')} />
          <SettingsRow icon={<HeartIcon />} title="Born early" value={pretermSummary === 'Off' ? 'Corrected age and the NICU stay' : pretermSummary} onClick={() => setOpen('preterm')} />
        </SettingsGroup>

        <SettingsGroup label="Milk" heading>
          <SettingsRow tone="pumping" icon={<TagIcon />} title="Milk labels & printer" value={labelSummary(labelSize(prefs.labels.size).label, printer.data, prefs.labels.autoPrint)} onClick={() => setOpen('labels')} />
          <SettingsRow tone="pumping" icon={<PumpIcon />} title="Pumps" value={pumpSummary} onClick={() => setOpen('pumps')} />
          <SettingsRow tone="feed" icon={<BottleIcon />} title="Calories & fortifying" value={calorieSummary(calorieTracking(childSettings))} onClick={() => setOpen('calories')} />
          <SettingsRow tone="feed" icon={<JugIcon />} title="Formula" attention={Boolean(childSettings.formula && formulaProblem(childSettings.formula, formulaKcal))} value={formulaSummary(childSettings.formula, formulaKcal, prefs.units.volume)} onClick={() => setOpen('formula')} />
        </SettingsGroup>

        <SettingsGroup label="Household" heading>
          <SettingsRow icon={<PeopleIcon />} title="People" value={peopleSummary(people.people)} onClick={() => setOpen('people')} />
          <SettingsRow icon={<PlugIcon />} title="Integrations" value={integrationsSummary(integrations)} attention={integrations.some((i) => i.state === 'attention')} onClick={() => setOpen('integrations')} />
          <SettingsRow icon={<DownloadIcon />} title="Export CSV" value={`Everything logged for ${child?.first_name ?? 'your child'}`} onClick={() => setOpen('export')} />
          <SettingsRow icon={<DatabaseIcon />} title="Baby Buddy admin" value="Raw data, children, site settings" href={adminUrl} />
        </SettingsGroup>

        <footer className="settings-foot">
          <Logo width={40} height={40} aria-hidden />
          <p className="xs muted version-line" data-testid="version">
            App {BUILD.version} · build {BUILD.sha} ({BUILD.date}) · server {health.data?.version ?? '…'}
            {updateReady ? (
              <>
                {' · '}
                <button type="button" className="link-btn" onClick={() => void applyUpdate()}>
                  update ready — tap to install
                </button>
              </>
            ) : null}
          </p>
          <div className="settings-foot-links">
            <button type="button" className="settings-news" onClick={() => setNews(true)}>
              What’s new in {BUILD.version}
            </button>
            <details className="credits">
              <summary>About · photo credits</summary>
              <p className="xs muted">Bramble · self-hosted · no subscriptions, no ads, no upsells.</p>
              <p className="xs muted">Food photos are public domain / CC0 from rawpixel and Wikimedia Commons via Openverse.</p>
              <ul className="credits-list">
                {Object.entries(foodCredits as unknown as Record<string, { title: string | null; creator: string | null; license: string; source: string; url: string }>).map(([id, c]) => (
                  <li key={id} className="xs muted">
                    <a href={c.url} target="_blank" rel="noreferrer">
                      {id}
                    </a>
                    {c.creator ? ` · ${c.creator}` : ''} · {c.license} · {c.source}
                  </li>
                ))}
              </ul>
            </details>
          </div>
        </footer>
      </main>

      <Sheet open={open === 'units'} title="Units" onClose={close}>
        <div className="stack">
          <p className="small muted">Your choice for this phone. Every entry is converted on the fly, so switching never changes what was logged, and each caregiver can pick their own.</p>
          <div className="unit-row">
            <span>Volume</span>
            <Segmented label="Volume unit" options={[{ value: 'oz', label: 'oz' }, { value: 'ml', label: 'mL' }]} value={units.volume} onChange={(v) => setUnit('volume', v)} />
          </div>
          <div className="unit-row">
            <span>Weight</span>
            <Segmented label="Weight unit" options={[{ value: 'lb', label: 'lb' }, { value: 'kg', label: 'kg' }]} value={units.weight} onChange={(v) => setUnit('weight', v)} />
          </div>
          <div className="unit-row">
            <span>Temperature</span>
            <Segmented label="Temperature unit" options={[{ value: 'f', label: '°F' }, { value: 'c', label: '°C' }]} value={units.temp} onChange={(v) => setUnit('temp', v)} />
          </div>
          <div className="unit-row">
            <span>Length</span>
            <Segmented label="Length unit" options={[{ value: 'in', label: 'in' }, { value: 'cm', label: 'cm' }]} value={units.length} onChange={(v) => setUnit('length', v)} />
          </div>
        </div>
      </Sheet>

      <Sheet open={open === 'notifications'} title="Notifications" onClose={close}>
        <div className="stack notif-sheet">
          <NotificationStatus child={child?.id ?? null} />
          <PushContact />
          <TimeZoneLine />
          <NudgeSettings child={child?.id ?? null} childName={child?.first_name ?? 'your child'} />
        </div>
      </Sheet>

      <LabelSettingsSheet open={open === 'labels'} onClose={close} />

      <IntegrationsSheet open={open === 'integrations'} items={integrations} onClose={close} />

      <PeopleSheet open={open === 'people'} onClose={close} />
      <PumpsSheet open={open === 'pumps'} onClose={close} />
      <PretermSheet open={open === 'preterm'} onClose={close} />
      <WeighingSheet open={open === 'weighing'} onClose={close} />
      <WidgetSheet open={open === 'widget'} onClose={close} />
      <CaloriesSheet open={open === 'calories'} onClose={close} />
      <FormulaSheet open={open === 'formula'} onClose={close} />
      {child ? (
        <>
          <WeightGoalSheet open={open === 'goal'} child={child} onClose={close} />
          <DayNightSheet open={open === 'daynight'} child={child} onClose={close} />
          <NapSettingsSheet open={open === 'nap'} child={child} onClose={close} />
        </>
      ) : null}
      <WhatsNewSheet open={news} releases={releasesUpTo(BUILD.version)} onClose={() => setNews(false)} />

      <Sheet open={open === 'export'} title="Export CSV" onClose={close}>
        <div className="stack">
          <p className="small muted">
            Your data is yours. One CSV for {child?.first_name ?? 'your child'}: sleep, feeds, diapers, pumping, tummy time and activities, temperatures, medicine, notes, milestones, and weights, heights and head sizes.
          </p>
          <Segmented label="Export range" options={[{ value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '365', label: '1 year' }]} value={exportDays} onChange={setExportDays} />
          {exportFailed ? (
            <p className="small log-error" role="alert">
              Part of the log did not load, so the file would be missing entries. Check the connection to Baby Buddy and try again.
            </p>
          ) : null}
          <Button variant="primary" block onClick={doExport} disabled={exportLoading || exportFailed || !child} loading={exportLoading}>
            Download CSV
          </Button>
        </div>
      </Sheet>
    </>
  )
}

/** "10:00 PM" -> "10 PM": the row has room for a few words, not for zeros. */
const shortClock = (hhmm: string) => clockLabel(hhmm).replace(':00', '')

/** The Weight gain goal row: "20 g a day since Oct 9". */
function goalSummary(goal: number | null, since: string | null): string {
  if (goal === null) return 'None · the typical range is used'
  return since ? `${goal} g a day since ${format(parseDate(since), 'MMM d')}` : `${goal} g a day · no start day yet`
}

/** The Nap window row: whether it leads Home, and its alerts when it does. */
function napSummary(nap: ChildSettings['napWindow']): string {
  if (!nap.onHome) return 'Not on Home, no alerts'
  return nap.notify ? `On Home · alert ${nap.leadMinutes} min before` : 'On Home, no alerts'
}

const NUDGE_KINDS: NudgeKind[] = ['feed', 'pump', 'diaper', 'summary', 'weight', 'supply', 'activity']

/**
 * The Notifications row: whether this phone gets them, and if so how many reminders and the quiet hours.
 * `attention` is for reminders that are meant to arrive and cannot; off is a choice and stays quiet.
 */
function notificationSummary(state: PushState | undefined, nudges: NudgeSettingsValue): { text: string; attention?: boolean } {
  if (!state) return { text: 'Checking…' }
  if (state.permission === 'denied') return { text: 'Blocked in the iPhone’s Settings', attention: true }
  if (state.support === 'ios-needs-install') return { text: 'Off · needs the Home Screen app' }
  if (state.support !== 'ok') return { text: 'Not available in this browser' }
  if (!state.subscribed || state.permission !== 'granted') return { text: 'Off on this phone' }
  if (state.serverReachable === false || state.serverPush === false || state.registered === false) return { text: 'On · needs attention', attention: true }
  const on = NUDGE_KINDS.filter((k) => nudges[k]).length + (nudges.milk ? 1 : 0)
  return { text: `${on} reminder${on === 1 ? '' : 's'} · quiet ${shortClock(nudges.quietStart)}–${shortClock(nudges.quietEnd)}` }
}

const PRINTER_NAMES: Record<string, string> = { zebra: 'Zebra', brother_ql: 'Brother QL', niimbot: 'Niimbot', bridge: 'Bluetooth printer', file: 'File printer' }

/** The Milk labels row: the stock size, the printer, and whether a saved pumping prints by itself. */
function labelSummary(size: string, printer: PrinterStatus | undefined, autoPrint: boolean): string {
  if (!printer) return size
  if (!printer.configured) return `${size} · share / AirPrint`
  const name = (printer.kind && PRINTER_NAMES[printer.kind]) || (printer.kind ? capitalise(printer.kind) : 'Server printer')
  return `${size} · ${name}${autoPrint ? ' · prints on save' : ''}`
}

/** Rows about one thing, on one card. The first group has no heading: `label` then only names it for a screen reader. */
function SettingsGroup({ label, heading = false, children }: { label: string; heading?: boolean; children: ReactNode }) {
  return (
    <section className="settings-group" aria-label={label}>
      {heading ? <h2 className="settings-group-title">{label}</h2> : null}
      <div className="settings-list card">{children}</div>
    </section>
  )
}

/**
 * Whether the name, on one line at its full size, is wider than the gap the header leaves it between Back
 * and the two buttons. Measured with the heading's own font, so it holds for any name and screen width.
 */
function nameTooWide(head: HTMLElement, name: HTMLElement): boolean {
  const text = name.textContent ?? ''
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return false
  const cs = getComputedStyle(name)
  ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
  const spacing = parseFloat(cs.letterSpacing) || 0
  const need = ctx.measureText(text).width + spacing * text.length
  const hs = getComputedStyle(head)
  const gap = parseFloat(hs.columnGap) || 0
  const fixed = [...head.children].filter((el) => !el.contains(name) && getComputedStyle(el).position !== 'absolute' && getComputedStyle(el).position !== 'fixed')
  const taken = fixed.reduce((sum, el) => sum + (el as HTMLElement).offsetWidth, 0) + gap * fixed.length
  const avail = head.clientWidth - parseFloat(hs.paddingLeft) - parseFloat(hs.paddingRight) - taken
  return need > avail
}

const THEME_NAME: Record<Theme, string> = { system: 'Auto', light: 'Light', dark: 'Dark' }
const THEME_NEXT: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system' }

/**
 * The one question before signing out, in a small card under the header's Sign out button. Escape or a
 * tap anywhere else closes it; focus starts on Cancel so a second stray tap does nothing.
 */
function SignOutConfirm({ username, onCancel, onConfirm }: { username: string | null; onCancel: () => void; onConfirm: () => void }) {
  const waiting = useOutbox().length
  const ref = useRef<HTMLDivElement>(null)
  const cancel = useRef(onCancel)
  useEffect(() => {
    cancel.current = onCancel
  })
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && cancel.current()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  return (
    <>
      {/* A tap outside only closes the card; it never lands on the row underneath. */}
      <div className="settings-scrim" onClick={onCancel} aria-hidden />
      <div ref={ref} className="settings-pop settings-confirm" role="group" aria-label="Sign out of this phone">
        <p className="settings-confirm-text">
          Sign out{username ? <strong> {username}</strong> : null} on this phone?
          {waiting ? ` ${waiting === 1 ? '1 entry has' : `${waiting} entries have`} not been sent yet: ${waiting === 1 ? 'it stays' : 'they stay'} here and ${waiting === 1 ? 'goes' : 'go'} out when ${username ?? 'you'} ${username ? 'signs' : 'sign'} in on this phone again.` : ''}
        </p>
        <div className="settings-confirm-actions">
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="danger" onClick={onConfirm}>
            Sign out
          </Button>
        </div>
      </div>
    </>
  )
}

/** "24 kcal/oz · Similac · goal 120 kcal/kg", or Off. */
function calorieSummary(tracking: CalorieTracking | null): string {
  if (!tracking) return 'Off · for babies who need more calories'
  const parts: string[] = []
  if (tracking.fortify) parts.push(`${tracking.fortify.kcalPerOz} kcal/oz · ${tracking.fortify.with === 'concentrate' ? 'concentrate' : powderOf(tracking.fortify).name}`)
  if (tracking.goal) parts.push(`goal ${tracking.goal} kcal/kg`)
  return parts.length ? parts.join(' · ') : 'On'
}

/* Small marks only this page uses, drawn like the shared set (24 grid, 1.8 stroke, round caps). */
function Glyph({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  )
}
function ThemeIcon() {
  return (
    <Glyph>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" />
    </Glyph>
  )
}
function SignOutIcon() {
  return (
    <Glyph>
      <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
      <path d="M10 8l-4 4 4 4M6 12h10" />
    </Glyph>
  )
}
/** The adults who log, not the baby's face of the profile. */
function PeopleIcon() {
  return (
    <Glyph>
      <circle cx="9" cy="8.5" r="3.5" />
      <path d="M2.5 19.5a6.5 6.5 0 0 1 13 0" />
      <path d="M15.5 5.3a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.3" />
    </Glyph>
  )
}
function DownloadIcon() {
  return (
    <Glyph>
      <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" />
      <path d="M4.5 19.5h15" />
    </Glyph>
  )
}
function DatabaseIcon() {
  return (
    <Glyph>
      <ellipse cx="12" cy="6" rx="7.5" ry="2.8" />
      <path d="M4.5 6v12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6" />
      <path d="M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8" />
    </Glyph>
  )
}
