import { describe, expect, it } from 'vitest'
import source from '../../widget/bramble-widget.js?raw'
import { membersOf, STICKERS } from './calendar'
import { widgetCanSignIn, widgetScript } from './widget-script'

describe('widgetScript', () => {
  it('fills in the address and the code, and nothing else', () => {
    const out = widgetScript(source, 'https://baby.example.org', 'a_B-9')
    expect(out).toContain("const ADDRESS = 'https://baby.example.org'")
    expect(out).toContain("const CODE = 'a_B-9'")
    expect(out.replace("'https://baby.example.org'", "''").replace("'a_B-9'", "''")).toBe(source)
  })
  it('refuses what cannot sign in, or could break out of the quotes', () => {
    expect(widgetCanSignIn('http://192.0.2.10')).toBe(false)
    expect(() => widgetScript(source, 'http://192.0.2.10', 'abc')).toThrow()
    expect(() => widgetScript(source, "https://x'; evil(", 'abc')).toThrow()
    expect(() => widgetScript(source, 'https://baby.example.org', "'; evil('")).toThrow()
  })
  it('keeps Scriptable’s own lines at the very top', () => {
    expect(source.startsWith('// Variables used by Scriptable.')).toBe(true)
  })
  // The widget cannot import the app: the colour that says who, and what there is a drawing for, are held to the app's here.
  it('gives everyone on the calendar the colour the app gives them', () => {
    const list = (name: string) => JSON.parse(new RegExp(`const ${name} = (\\[.*\\])`).exec(source)![1].replace(/'/g, '"')) as string[]
    const kids = [1, 2, 3].map((id) => ({ id, first_name: `C${id}` }))
    const adults = 'abcdef'.split('').map((u) => ({ username: u, label: u, active: true }))
    const members = membersOf(kids, adults)
    expect(members.filter((m) => m.id.startsWith('child:')).map((m) => m.tone)).toEqual(list('CHILD_TONES'))
    expect(members.filter((m) => m.id.startsWith('user:')).map((m) => m.tone)).toEqual(list('ADULT_TONES'))
    const tones = /const TONES = \{(.*)\}/.exec(source)![1]
    for (const m of members) expect(tones).toContain(`${m.tone}: '#`)
    const symbols = /const SYMBOLS = \{([^}]*)\}/.exec(source)![1]
    for (const s of STICKERS) expect(symbols).toMatch(new RegExp(`\\b${s.id}: '`))
  })
  // A script that does not run cannot take the next one, so every phone would need a copy and paste again.
  it('runs, and is one that the scripts already on phones accept as an update', () => {
    const AsyncFunction = (async () => {}).constructor as new (source: string) => unknown
    expect(() => new AsyncFunction(source)).not.toThrow()
    expect(source.split('/*\n * Bramble on the iPhone')).toHaveLength(2)
    expect(source.trimEnd().endsWith('Script.complete()')).toBe(true)
    expect(source).toContain('/widget.js`')
  })
})
