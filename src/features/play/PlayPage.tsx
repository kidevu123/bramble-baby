import { differenceInCalendarDays, startOfDay, subDays } from 'date-fns'
import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { CheckIcon, ShuffleIcon } from '../../components/icons'
import { TopBar } from '../../components/nav/TopBar'
import { About } from '../../components/ui/About'
import { useChildren } from '../../hooks/useChildren'
import { useChildSettings } from '../../hooks/useChildSettings'
import { ck, useCompanionEvents } from '../../hooks/useCompanionEvents'
import { rangeDays, useChildEvents } from '../../hooks/useEvents'
import { useNow } from '../../hooks/useNow'
import { briefly } from '../../lib/query-client'
import { describeApiError } from '../../lib/api/client'
import { companion, type Activity } from '../../lib/api/companion'
import { withCaregiverTag } from '../../lib/caregiver'
import { isExpecting } from '../../lib/child'
import { areaLabel, dayKey, doneOn, ideaTag, nextStage, PLAY_AREAS, PLAY_SOURCES, stageFor, todaysIdeas, tummyGuide, TUMMY_FULL_FROM_DAYS, TUMMY_FULL_MINUTES, TUMMY_UNTIL_MONTHS, weekIdeas, type PlayIdea, type PlaySourceId } from '../../lib/play'
import { ageBasis, ageHold, judgedMonths, normsFrom } from '../../lib/preterm'
import { formatDurationShort, formatTime, parseDate, secondsBetween } from '../../lib/time'
import { LogSheet, type LogRequest } from '../log/LogSheet'
import { artOf } from './art'
import { dayWord, toneOfArea } from './play-ui'
import { IdeaSheet } from './IdeaSheet'
import { PlayArt } from './PlayArt'
import './play.css'

/**
 * Play: things to do with the child at their age. Three for today as big tiles with a drawing (a different area each,
 * changing daily), tummy time against the AAP's figure while it applies, a shelf of what was done this week, and every
 * idea for the age. A tap opens the idea (IdeaSheet): what to do, why, and Did it, so its words (some are about safety)
 * are read before it is marked. "Did it" logs an ordinary Play activity tagged with the idea, so it is on the timeline and in History like any
 * other; nothing is scored. The ideas and their sources live in `src/lib/play.ts`.
 */
export function PlayPage() {
  const { child } = useChildren()
  const { settings } = useChildSettings(child?.id ?? null)
  // The day, not the minute: left open overnight the page moves on to the new day by itself.
  const minute = useNow(30_000)
  const day = dayKey(minute)
  const now = useMemo(() => minute, [day]) // eslint-disable-line react-hooks/exhaustive-deps
  const since = useMemo(() => startOfDay(subDays(now, 6)).toISOString(), [now])
  const logged = useCompanionEvents(child?.id ?? null, since)
  const todayRange = useMemo(() => rangeDays(1, now), [now])
  const events = useChildEvents(child?.id ?? null, todayRange)
  const qc = useQueryClient()
  const acting = useRef(false)
  const [turn, setTurn] = useState(0)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<PlayIdea | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [request, setRequest] = useState<LogRequest | null>(null)
  if (!child) return null

  if (isExpecting(child, now)) {
    return (
      <>
        <TopBar title="Play" />
        <main className="page">
          <p className="card card-pad">Play ideas start the day {child.first_name} is born.</p>
        </main>
      </>
    )
  }

  const basis = ageBasis(child, settings)
  const hold = ageHold(basis, now)
  const months = judgedMonths(basis, now) // corrected age for a baby born early
  const ageDays = differenceInCalendarDays(now, parseDate(normsFrom(basis, now)))
  const stage = stageFor(months)
  const coming = nextStage(stage)
  const today = dayKey(now)
  const picks = todaysIdeas(stage, today, child.id, 3, turn)
  const plays = logged.activities.filter((a) => a.type === 'play')
  const done = doneOn(plays, today)
  const week = weekIdeas(plays, now)
  const weekTotal = week.reduce((n, w) => n + w.times, 0)
  const all = PLAY_AREAS.flatMap((a) => stage.ideas.filter((i) => i.area === a.id))
  const tummySeconds = events.tummy.reduce((sum, t) => sum + Math.max(0, secondsBetween(t.start, t.end)), 0)
  const tummyMinutes = Math.floor(tummySeconds / 60)

  const act = async (fn: () => Promise<unknown>) => {
    // One at a time, and busy until the list has been read again: the card still said "Did it" between the save and
    // the refetch, so a second tap on a slow connection logged the same idea twice.
    if (acting.current) return false
    acting.current = true
    setBusy(true)
    setError(null)
    try {
      await fn()
      await briefly(qc.invalidateQueries({ queryKey: ck.all(child.id) }))
      return true
    } catch (err) {
      setError(describeApiError(err))
      return false
    } finally {
      acting.current = false
      setBusy(false)
    }
  }
  const show = (idea: PlayIdea) => {
    setError(null)
    setOpen(idea)
  }
  const did = async (idea: PlayIdea) => {
    const saved = await act(() => companion.activities.create(withCaregiverTag({ child: child.id, type: 'play', start: new Date().toISOString(), end: null, notes: idea.title, tags: [ideaTag(idea.id)] }) as Omit<Activity, 'id'>))
    if (saved) setOpen(null)
  }
  const undo = (entry: Activity) => act(() => companion.activities.remove(entry.id))

  const openEntry = open ? done.get(open.id) : undefined
  const sources = [...new Set(stage.ideas.flatMap((i) => i.src))] as PlaySourceId[]

  return (
    <>
      <TopBar title="Play" />
      <main className="page play-page">
        {hold ? (
          <section className="card card-pad stack" data-testid="play-hold">
            <h2>Play with {child.first_name}</h2>
            <p>
              {hold === 'nicu'
                ? `While ${child.first_name} is in the NICU, the team there is the guide to what is right for each day: ask the nurses what you can do together. The ideas by age start once the stay is marked as over in Settings.`
                : `The ideas by age count from ${child.first_name}'s due date, so they start then. Until that day, ask the pediatrician what is right for a baby born early.`}
            </p>
          </section>
        ) : (
          <>
            <section className="play-today" aria-label={`Today with ${child.first_name}`}>
              <div className="play-head">
                <div className="grow">
                  <h2>Today with {child.first_name}</h2>
                  <p className="small muted" data-testid="play-stage">
                    {stage.label}
                  </p>
                </div>
                {stage.ideas.length > 3 ? (
                  <button type="button" className="play-others" data-testid="play-others" onClick={() => setTurn(turn + 1)}>
                    <ShuffleIcon aria-hidden /> Three others
                  </button>
                ) : null}
              </div>
              {picks.map((idea) => {
                const entry = done.get(idea.id)
                return (
                  <button key={idea.id} type="button" className="play-tile" data-tone={toneOfArea(idea.area)} data-testid="play-today" onClick={() => show(idea)}>
                    <span className="play-tile-text">
                      <span className="play-area">{areaLabel(idea.area)}</span>
                      <span className="play-title">{idea.title}</span>
                      {entry ? (
                        <span className="play-done" data-testid="play-done">
                          <CheckIcon aria-hidden /> Done {formatTime(entry.start)}
                        </span>
                      ) : null}
                    </span>
                    <PlayArt name={artOf(idea.id)} />
                  </button>
                )
              })}
            </section>

            {months < TUMMY_UNTIL_MONTHS ? (
              <button type="button" className="play-tummy" data-tone="activity" data-testid="play-tummy" onClick={() => setRequest({ kind: 'tummy' })}>
                <span className="play-tummy-line">
                  <span className="strong">Tummy time</span>
                  <span className="play-tummy-n">{tummyMinutes > 0 ? `${formatDurationShort(tummySeconds)} today` : 'none yet today'}</span>
                </span>
                {ageDays >= TUMMY_FULL_FROM_DAYS ? (
                  <span className="play-tummy-bar" aria-hidden>
                    <span className="play-tummy-band" />
                    <span className="play-tummy-fill" style={{ width: `${Math.min(100, (tummyMinutes / TUMMY_FULL_MINUTES[1]) * 100)}%` }} />
                  </span>
                ) : null}
                <span className="small play-tummy-guide">{tummyGuide(ageDays)} Always awake and watched.</span>
              </button>
            ) : null}

            {week.length > 0 ? (
              <section className="card card-pad stack" data-testid="play-week">
                <div className="play-week-head">
                  <h3 className="grow">The last 7 days</h3>
                  <span className="small muted">{weekTotal === 1 ? '1 idea done' : `${weekTotal} ideas done`}</span>
                </div>
                <div className="play-shelf">
                  {week.map((w) => (
                    <button key={w.idea.id} type="button" className="play-sticker" data-tone={toneOfArea(w.idea.area)} data-testid="play-sticker" aria-label={`${w.idea.title}, ${dayWord(w.last, now)}${w.times > 1 ? `, ${w.times} times` : ''}`} onClick={() => show(w.idea)}>
                      <span className="play-sticker-art">
                        <PlayArt name={artOf(w.idea.id)} />
                        {w.times > 1 ? <span className="play-times">×{w.times}</span> : null}
                      </span>
                      <span className="small muted">{dayWord(w.last, now)}</span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            <section className="stack" data-testid="play-all">
              <h3 className="play-all-title">
                All {all.length} ideas for {stage.label.toLowerCase()}
              </h3>
              <div className="play-grid">
                {all.map((idea) => (
                  <button key={idea.id} type="button" className="play-card" data-tone={toneOfArea(idea.area)} data-testid="play-row" onClick={() => show(idea)}>
                    <span className="play-card-art">
                      <PlayArt name={artOf(idea.id)} />
                      {done.has(idea.id) ? (
                        <span className="play-card-done" role="img" aria-label="Done today">
                          <CheckIcon aria-hidden />
                        </span>
                      ) : null}
                    </span>
                    <span className="play-card-text">
                      <span className="play-card-area">{areaLabel(idea.area)}</span>
                      <span className="play-card-title">{idea.title}</span>
                    </span>
                  </button>
                ))}
              </div>
            </section>

            {coming ? (
              <details className="card play-group" data-testid="play-next">
                <summary className="play-group-head">
                  <span className="grow">
                    <span className="strong">Coming next: {coming.label.toLowerCase()}</span>
                    <span className="xs muted play-group-about">
                      {coming.ideas.length} ideas, from {coming.from === 24 ? '2 years' : coming.from >= 36 ? `${coming.from / 12} years` : `${coming.from} months`}
                    </span>
                  </span>
                </summary>
                <ul className="play-next-list">
                  {coming.ideas.map((i) => (
                    <li key={i.id}>{i.title}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </>
        )}

        <About label="About these ideas" testId="play-about">
          <p>
            Three things to try each day, a different kind each, in any order or not at all: nothing here is scored. The four kinds are CDC's: {PLAY_AREAS.map((a) => `${a.label.toLowerCase()} (${a.about.charAt(0).toLowerCase()}${a.about.slice(1)})`).join(', ')}. Did it logs the idea
            on the timeline as Play.
          </p>
          <p>
            From 2 months, each idea is one of CDC's own "What you can do" tips for the age, in CDC's words with only "he" and "she" made neutral. Before 2 months CDC has no list, so the ideas are written from the NHS's pages for babies from
            birth and the AAP's page on tummy time. The tips CDC gives about feeding, sleep, safety and behaviour are not play and are left to What to expect (Settings, Profile & growth).
          </p>
          <p>
            These are things to enjoy together, not a programme to finish. Bramble counts what you marked and judges nothing; whether {child.first_name} is developing as expected is what the milestone checklist and the pediatrician are for.
          </p>
          <p>For a baby born early, the age is counted from the due date. CDC's lists say screen time is not recommended under 2, other than video calls with loved ones: babies learn by talking, playing and interacting with others.</p>
          <ul className="play-sources">
            {sources.map((id) => (
              <li key={id}>
                <a href={PLAY_SOURCES[id].url} target="_blank" rel="noreferrer">
                  {PLAY_SOURCES[id].label}
                </a>
              </li>
            ))}
          </ul>
          <p className="xs muted">
            CDC's material is in the public domain and free at cdc.gov; its use here does not mean CDC or the U.S. government endorses Bramble. Contains public sector information licensed under the Open Government Licence v3.0. Not medical advice.
          </p>
        </About>
      </main>
      <IdeaSheet idea={open} doneAt={openEntry?.start ?? null} busy={busy} error={error} onClose={() => setOpen(null)} onDid={() => open && void did(open)} onUndo={() => openEntry && void undo(openEntry)} />
      <LogSheet request={request} child={child} onClose={() => setRequest(null)} />
    </>
  )
}
