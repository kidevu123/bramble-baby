/** Scriptable, the free app that shows the widget (widget/bramble-widget.js, docs/WIDGET.md). */
export const SCRIPTABLE_URL = 'https://apps.apple.com/app/scriptable/id1405459188'

/** The widget signs in over https only: the code and the sign-in it buys are never sent in the clear. */
export const widgetCanSignIn = (origin: string) => /^https:\/\/[a-z0-9.:-]+$/i.test(origin)

/** The script with this Bramble's address and a one-time sign-in code in it, so nobody types an address or a password. */
export function widgetScript(source: string, origin: string, code: string): string {
  if (!widgetCanSignIn(origin) || !/^[\w-]+$/.test(code)) throw new Error('The widget needs an https address and a code.')
  return source.replace("const ADDRESS = ''", `const ADDRESS = '${origin}'`).replace("const CODE = ''", `const CODE = '${code}'`)
}
