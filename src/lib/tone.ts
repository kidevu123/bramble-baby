import type { EventKind } from './api/types'

/** The colours of the app (src/styles/tones.css): each says what is being logged. 'default' is Bramble green. */
export type Tone = 'default' | 'sleep' | 'feed' | 'solids' | 'diaper' | 'pumping' | 'contractions' | 'milestones' | 'medicine' | 'activity' | 'growth' | 'temperature' | 'play-social' | 'play-language' | 'play-thinking' | 'play-movement'

const TONE_OF: Record<EventKind, Tone> = {
  sleep: 'sleep',
  nursing: 'feed',
  bottle: 'feed',
  feeding: 'feed',
  solids: 'solids',
  diaper: 'diaper',
  potty: 'diaper',
  pumping: 'pumping',
  contractions: 'contractions',
  milestones: 'milestones',
  medicine: 'medicine',
  tummy: 'activity',
  activity: 'activity',
  growth: 'growth',
  temperature: 'temperature',
  note: 'default',
}

/** The colour a kind of entry carries everywhere: its Home tile, its sheet, its Save. */
export const toneOf = (kind: EventKind): Tone => TONE_OF[kind]
