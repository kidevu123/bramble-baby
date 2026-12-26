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
})
