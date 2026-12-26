/** Scriptable, the free app that shows the widget (widget/bramble-widget.js, docs/WIDGET.md). */
export const SCRIPTABLE_URL = 'https://apps.apple.com/app/scriptable/id1405459188'

const EMPTY = "const ADDRESS = ''"

/** The script with this Bramble's address in it, so nobody has to type one. The widget only signs in over https. */
export function widgetScript(source: string, origin: string): string {
  return /^https:\/\/[a-z0-9.:-]+$/i.test(origin) ? source.replace(EMPTY, `const ADDRESS = '${origin}'`) : source
}
