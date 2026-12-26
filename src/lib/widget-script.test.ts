import { describe, expect, it } from 'vitest'
import source from '../../widget/bramble-widget.js?raw'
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
  // A script that does not run cannot take the next one, so every phone would need a copy and paste again.
  it('runs, and is one that the scripts already on phones accept as an update', () => {
    const AsyncFunction = (async () => {}).constructor as new (source: string) => unknown
    expect(() => new AsyncFunction(source)).not.toThrow()
    expect(source.split('/*\n * Bramble on the iPhone')).toHaveLength(2)
    expect(source.trimEnd().endsWith('Script.complete()')).toBe(true)
    expect(source).toContain('/widget.js`')
  })
})
