import { useEffect, useState } from 'react'
import { About } from '../../components/ui/About'
import { Button } from '../../components/ui/Button'
import { Sheet } from '../../components/ui/Sheet'
import { SCRIPTABLE_URL, widgetScript } from '../../lib/widget-script'
import './widget.css'

/**
 * Settings › Home Screen widget: how anyone in the household puts the widget on their own iPhone. The script is the
 * one this build ships with, so it always matches this Bramble, and it is copied with this Bramble's address in it.
 */
export function WidgetSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} title="Home Screen widget" onClose={onClose}>
      {open ? <WidgetSteps /> : null}
    </Sheet>
  )
}

function WidgetSteps() {
  // Read when the sheet opens, not on the tap: iOS refuses a copy that waits for something after the tap.
  const [script, setScript] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  useEffect(() => {
    let on = true
    import('../../../widget/bramble-widget.js?raw').then(
      (m) => on && setScript(widgetScript(m.default, location.origin)),
      () => on && setState('failed'),
    )
    return () => {
      on = false
    }
  }, [])
  async function copy() {
    if (!script) return
    try {
      await navigator.clipboard.writeText(script)
      setState('copied')
    } catch {
      setState('failed')
    }
  }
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
          <Button onClick={() => void copy()} disabled={!script}>
            {state === 'copied' ? 'Copied' : 'Copy script'}
          </Button>
          <span className="small" role="status">
            {state === 'copied' ? 'Now open Scriptable.' : state === 'failed' ? (script ? 'Could not copy. Press and hold the text below, then Select All and Copy.' : 'The script did not load. Close this and open it again.') : ''}
          </span>
          {state === 'failed' && script ? <textarea className="text-input widget-text" readOnly value={script} aria-label="The widget’s script" rows={5} /> : null}
        </li>
        <li>
          <span className="strong">Paste and run it</span>
          <span className="small">In Scriptable tap +, paste, name it Bramble and run it. Sign in as you do here, and close that page when you see Home.</span>
        </li>
        <li>
          <span className="strong">Add the widget</span>
          <span className="small">Hold the Home Screen, tap Edit, Add Widget, Scriptable: small or medium. Then hold the widget, tap Edit Widget and pick Bramble as the script.</span>
        </li>
      </ol>
      <p className="small">Check the “As of” time before you feed: iOS decides when it refreshes, so it can be behind.</p>
      <About label="About the widget">
        <p>The clocks tick by themselves: 55:04 is 55 minutes, 2:12:08 a little over two hours. The rest changes when iOS refreshes it.</p>
        <p>The ring fills over the usual time between feeds, worked out from the last three days. An open mouth means that time has passed. It is a pattern, not hunger.</p>
        <p>It only reads; nothing can be logged from it. A tap opens Safari, not the app on your Home Screen, so you sign in there once.</p>
        <p>Your sign-in is kept in Scriptable, where any other script you run can read it. Run only scripts you trust. On the Lock Screen, anyone who sees the phone can read the widget.</p>
        <p>To update it, copy the script again and paste it over the old one. You stay signed in.</p>
      </About>
    </div>
  )
}
