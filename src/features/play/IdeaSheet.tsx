import { CheckIcon } from '../../components/icons'
import { Button } from '../../components/ui/Button'
import { Sheet } from '../../components/ui/Sheet'
import { areaLabel, PLAY_SOURCES, type PlayIdea, type PlaySourceId } from '../../lib/play'
import { formatTime } from '../../lib/time'
import { artOf } from './art'
import { PlayArt } from './PlayArt'
import { toneOfArea } from './play-ui'

/** One idea, opened from its tile: the drawing, what to do in the source's words, why, the page it is from, and Did it. */
export function IdeaSheet({ idea, doneAt, busy, error, onClose, onDid, onUndo }: { idea: PlayIdea | null; doneAt: string | null; busy: boolean; error: string | null; onClose: () => void; onDid: () => void; onUndo: () => void }) {
  return (
    <Sheet
      open={idea !== null}
      title={idea ? areaLabel(idea.area) : 'Play'}
      tone={idea ? toneOfArea(idea.area) : null}
      onClose={onClose}
      footer={
        idea ? (
          <div className="stack">
            {error ? (
              <p className="log-error" role="alert">
                {error}
              </p>
            ) : null}
            {doneAt ? (
              <div className="idea-done">
                <span className="idea-done-at grow">
                  <CheckIcon aria-hidden /> Done {formatTime(doneAt)}
                </span>
                <Button variant="outline" onClick={onUndo} loading={busy}>
                  Undo
                </Button>
              </div>
            ) : (
              <Button block onClick={onDid} loading={busy}>
                Did it
              </Button>
            )}
          </div>
        ) : null
      }
    >
      {idea ? (
        <>
          <div className="idea-hero">
            <PlayArt name={artOf(idea.id)} />
            <h3 className="idea-title">{idea.title}</h3>
          </div>
          <p className="idea-text">{idea.text}</p>
          {idea.why ? <p className="muted idea-why">{idea.why}</p> : null}
          <p className="small muted idea-src">
            {(idea.src as PlaySourceId[]).map((id) => (
              <a key={id} href={PLAY_SOURCES[id].url} target="_blank" rel="noreferrer">
                {PLAY_SOURCES[id].label}
              </a>
            ))}
          </p>
        </>
      ) : null}
    </Sheet>
  )
}
