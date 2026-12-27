import { useState } from 'react'
import { MicIcon } from '../../components/icons'
import { About } from '../../components/ui/About'
import { Button } from '../../components/ui/Button'
import { Sheet } from '../../components/ui/Sheet'
import { useVoice } from '../../hooks/useVoice'
import { describeApiError } from '../../lib/api/client'
import { COMPANION, type VoiceStatus } from '../../lib/api/companion'
import { heard, voiceAddress } from '../../lib/voice'
import './connection.css'
import './widget.css'
import './voice.css'

type Voice = ReturnType<typeof useVoice>

/**
 * Settings › Integrations › Voice: the one address an assistant in the house needs to log bottles and diapers here
 * (server/voice.py). Home Assistant's steps are spelled out, since an Echo made into a voice satellite talks through it.
 */
export function VoiceSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const voice = useVoice(open)
  const { status } = voice
  return (
    <Sheet open={open} title="Voice" onClose={onClose}>
      <div className="stack conn-sheet" data-voice-view={!status ? 'loading' : status.on ? 'on' : 'off'}>
        {status ? <Band status={status} /> : <p className="small muted">{voice.error ? describeApiError(voice.error) : 'Checking…'}</p>}
        {status && (!status.on || status.problem) ? (
          <Button size="lg" block onClick={() => voice.on.mutate()} loading={voice.on.isPending}>
            {status.on ? 'Switch on again' : 'Switch on'}
          </Button>
        ) : null}
        {voice.on.isError || voice.off.isError ? (
          <p className="small conn-error" role="alert">
            {describeApiError(voice.on.error ?? voice.off.error)}
          </p>
        ) : null}
        <ul className="voice-lines" aria-label="What you can say">
          <li>“Log a 90 mL bottle from the batch.”</li>
          <li>“Log bottle two.”</li>
          <li>“Log a wet diaper, ten minutes ago.”</li>
          <li>“When was the last feed?”</li>
          <li>“Undo that.”</li>
        </ul>
        {status?.on && !status.problem ? <Steps status={status} /> : null}
        <p className="small">Speakers mishear: listen for the amount it says back. “Undo that” takes the last one out, milk included.</p>
        <About label="About voice">
          <p>For a speaker whose assistant can use MCP tools, such as Home Assistant with an AI agent and an Echo turned into its satellite. An ordinary Alexa cannot use this.</p>
          <p>It logs bottles and diapers, nothing else. Medicine is left out on purpose: a misheard dose must not look like a record.</p>
          <p>When only one batch or one premade bottle is ready, the milk comes from it. Otherwise it asks which. It also asks when an amount is far from the usual or a bottle was logged minutes ago.</p>
          <p>A speaker does not know who is talking, so the timeline says Voice. Notifications › When the other person logs tells every phone.</p>
          <p>Your words go to the AI your assistant uses, with the answers from Bramble. Anyone with the address can log here: switching off and on makes a new one.</p>
        </About>
        {status?.on ? <SwitchOff voice={voice} /> : null}
      </div>
    </Sheet>
  )
}

function Band({ status }: { status: VoiceStatus }) {
  const tone = !status.on ? 'idle' : status.problem ? 'warn' : 'on'
  const title = !status.on ? 'Log a bottle by saying so' : status.problem ? 'Switch it on again' : 'Voice is on'
  const line = !status.on ? 'Off' : status.problem ? 'The sign-in it used has run out. The assistant needs the new address.' : heard(status)
  return (
    <div className={`conn-band ${tone}`}>
      <span className="conn-band-icon">
        <MicIcon />
      </span>
      <span className="grow">
        <span className="conn-band-title">{title}</span>
        <span className="small conn-band-line">{line}</span>
      </span>
    </div>
  )
}

function Steps({ status }: { status: VoiceStatus }) {
  const address = voiceAddress(location.origin, COMPANION, status)
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  async function copy() {
    try {
      await navigator.clipboard.writeText(address)
      setState('copied')
    } catch {
      setState('failed')
    }
  }
  return (
    <ol className="widget-steps">
      <li>
        <span className="strong">Copy the address</span>
        <Button onClick={() => void copy()}>{state === 'copied' ? 'Copied' : 'Copy address'}</Button>
        <span className="small" role="status">
          {state === 'failed' ? 'Could not copy. Press and hold the address below.' : ''}
        </span>
        {state === 'failed' ? <textarea className="text-input widget-text" readOnly value={address} aria-label="The address" rows={3} /> : null}
      </li>
      <li>
        <span className="strong">Give it to Home Assistant</span>
        <span className="small">Settings, Devices &amp; services, Add integration, Model Context Protocol Client. Paste the address.</span>
      </li>
      <li>
        <span className="strong">Let the AI agent use it</span>
        <span className="small">On the same page open your AI agent (Claude, Gemini, ChatGPT…), tap its cogwheel and tick Bramble under AI tools.</span>
      </li>
      <li>
        <span className="strong">Say it</span>
        <span className="small">Try “log a wet diaper”, then “undo that”.</span>
      </li>
    </ol>
  )
}

function SwitchOff({ voice }: { voice: Voice }) {
  const [confirming, setConfirming] = useState(false)
  return (
    <div className="conn-disconnect">
      {confirming ? (
        <div className="conn-confirm" role="group" aria-label="Switch voice off">
          <p className="small">Switch voice off? The address stops working. What was logged stays.</p>
          <div className="row">
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Keep
            </Button>
            <Button variant="danger" onClick={() => voice.off.mutate(undefined, { onSettled: () => setConfirming(false) })} loading={voice.off.isPending}>
              Switch off
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="ghost" className="conn-disconnect-btn" onClick={() => setConfirming(true)}>
          Switch off
        </Button>
      )}
    </div>
  )
}
