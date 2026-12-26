import { describe, expect, it } from 'vitest'
import source from '../../widget/bramble-widget.js?raw'
import { widgetScript } from './widget-script'

describe('widgetScript', () => {
  it('fills in the address of the Bramble it is copied from, and nothing else', () => {
    const out = widgetScript(source, 'https://baby.example.org')
    expect(out).toContain("const ADDRESS = 'https://baby.example.org'")
    expect(out.replace("'https://baby.example.org'", "''")).toBe(source)
  })
  it('leaves it to be typed where there is no https address', () => {
    expect(widgetScript(source, 'http://localhost:5173')).toBe(source)
    expect(widgetScript(source, "https://x'; evil(")).toBe(source)
  })
  it('keeps Scriptable’s own lines at the very top', () => {
    expect(source.startsWith('// Variables used by Scriptable.')).toBe(true)
  })
})
