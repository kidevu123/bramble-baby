import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { About } from '../../components/ui/About'
import { Button } from '../../components/ui/Button'
import { Sheet } from '../../components/ui/Sheet'
import { describeApiError } from '../../lib/api/client'
import { companion } from '../../lib/api/companion'
import { SCRIPTABLE_URL, widgetCanSignIn, widgetScript } from '../../lib/widget-script'
import './widget.css'

/**
 * Settings › Home Screen widget: how anyone in the household puts the widget on their own iPhone. The script is the
 * one this build ships with, so it always matches this Bramble, and it is copied with this Bramble's address
 * and a one-time sign-in code in it: nobody types a password on a phone that is already signed in.
 */
export function WidgetSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} title="Home Screen widget" onClose={onClose}>
      {open ? <WidgetSteps /> : null}
    </Sheet>
  )
}

/** The copied script signs in once, within half an hour (WIDGET_CODE_TTL on the companion): a new code well before that. */
const NEW_CODE_MS = 10 * 60_000

function WidgetSteps() {
  // Read when the sheet opens, not on the tap: iOS refuses a copy that waits for something after the tap.
  const https = widgetCanSignIn(location.origin)
  const script = useQuery({
    queryKey: ['widget-script'],
    queryFn: async () => {
      const [source, { code }] = await Promise.all([import('../../../widget/bramble-widget.js?raw'), companion.widgetCode()])
      return widgetScript(source.default, location.origin, code)
    },
    enabled: https,
    refetchInterval: NEW_CODE_MS,
    refetchOnWindowFocus: 'always',
    staleTime: 0,
    gcTime: 0,
  })
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  async function copy() {
    if (!script.data) return
    try {
      await navigator.clipboard.writeText(script.data)
      setState('copied')
      void script.refetch() // this one's code is spoken for: a second tap copies another
    } catch {
      setState('failed')
    }
  }
  const said = !https
    ? 'The widget needs a Bramble that opens at an https:// address.'
    : script.isError
      ? describeApiError(script.error)
      : state === 'copied'
        ? 'Now open Scriptable. This copy works once, for half an hour.'
        : state === 'failed'
          ? 'Could not copy. Press and hold the text below, then Select All and Copy.'
          : ''
  return (
    <div className="stack">
      <div className="widget-stage">
        <img src="/widget-preview.png" width={338} height={158} alt="The widget: how long since the last bottle, diaper and pumping, and the milk in the fridge" />
      </div>
      <p className="small muted">For iPhone, set up once on each phone.</p>
      <ol className="widget-steps">
        <li>
          <span className="strong">Get Scriptable</span>
          <span className="small">A free app that can show the widget.</span>
          <a className="btn btn-secondary btn-md" href={SCRIPTABLE_URL} target="_blank" rel="noreferrer">
            Open the App Store
          </a>
        </li>
        <li>
          <span className="strong">Copy the script</span>
          <Button onClick={() => void copy()} disabled={!script.data}>
            {state === 'copied' ? 'Copied' : 'Copy script'}
          </Button>
          <span className="small" role="status">
            {said}
          </span>
          {state === 'failed' && script.data ? <textarea className="text-input widget-text" readOnly value={script.data} aria-label="The widget’s script" rows={5} /> : null}
        </li>
        <li>
          <span className="strong">Paste and run it</span>
          <span className="small">In Scriptable tap +, paste, name it Bramble and run it. It signs in by itself, as you: no password.</span>
        </li>
        <li>
          <span className="strong">Add the widget</span>
          <span className="small">Hold the Home Screen, tap Edit, Add Widget, Scriptable: small or medium. Then hold the widget, tap Edit Widget and pick Bramble as the script. It also fits the Lock Screen: the rectangle or the circle.</span>
        </li>
        <li>
          <span className="strong">Or your calendar</span>
          <span className="small">Add another widget the same way and type calendar as its Parameter in Edit Widget. It shows the date and what comes next. Small, medium, large or on the Lock Screen. Optional.</span>
        </li>
        <li>
          <span className="strong">For Liquid Glass</span>
          <span className="small">Hold the Home Screen, tap Edit, Customize, then Clear. Your wallpaper shows through the widget. iOS makes every icon clear with it. Optional.</span>
        </li>
      </ol>
      <p className="small">Check the “As of” time before you feed: iOS refreshes a widget every 15 to 60 minutes, so it can be behind. To know at once, turn on Notifications › When the other person logs.</p>
      <About label="About the widget">
        <p>The clocks tick by themselves: 55:04 is 55 minutes, 2:12:08 a little over two hours. The rest changes when iOS refreshes it.</p>
        <p>The ring fills over the usual time between feeds, worked out from the last three days. An open mouth means that time has passed. It is a pattern, not hunger.</p>
        <p>It only reads; nothing can be logged from it. A tap opens Safari, not the app on your Home Screen, so you sign in there once.</p>
        <p>Your sign-in is kept in Scriptable, where any other script you run can read it. Run only scripts you trust. On the Lock Screen, anyone who sees the phone can read the widget.</p>
        <p>“Not reached” means this iPhone could not get to Bramble. Run the script in Scriptable and tap Check the connection to see why. After two hours the times stand still, because something has probably been logged since.</p>
        <p>It updates itself from this Bramble. A widget copied before Bramble 2.7 cannot yet: copy the script once more.</p>
        <p>If it says “Sign in again”, copy the script again, paste it over the old one and run it. The copy signs in as you, so do not send it to anyone: they copy their own here.</p>
      </About>
    </div>
  )
}
