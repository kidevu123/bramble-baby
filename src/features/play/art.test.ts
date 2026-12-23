import { describe, expect, it } from 'vitest'
import { PLAY_STAGES } from '../../lib/play'
import { ART_OF } from './art'

describe('the drawings on the Play tab', () => {
  const ids = PLAY_STAGES.flatMap((s) => s.ideas.map((i) => i.id))
  it('every idea has one, and no line names an idea that is gone', () => {
    expect(ids.filter((id) => !ART_OF.has(id))).toEqual([])
    expect([...ART_OF.keys()].filter((id) => !ids.includes(id))).toEqual([])
  })
})
