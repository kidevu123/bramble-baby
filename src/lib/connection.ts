/**
 * Is the family's server there? `navigator.onLine` only knows about the phone's own link: on a hotel Wi-Fi, or away
 * from the VPN, the phone is online and Bramble is not. So this goes by what answers: every call to the companion
 * says "up", a call nobody answers says "down", and while it is not up a small question is asked every few seconds.
 */
export type Link = 'checking' | 'up' | 'down'

const HEALTH = '/bramble/health'
const PING_TIMEOUT_MS = 6_000
const PING_EVERY_MS = 15_000

let link: Link = 'checking'
let pinging: Promise<void> | null = null
const listeners = new Set<() => void>()
const onUp = new Set<(from: Link) => void>()

export const currentLink = (): Link => link

export function subscribeLink(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Runs each time the server is there again, and once when it is first reached (`from` says which). */
export function whenUp(fn: (from: Link) => void): () => void {
  onUp.add(fn)
  return () => onUp.delete(fn)
}

function set(next: Link) {
  if (link === next) return
  const from = link
  link = next
  for (const l of listeners) l()
  if (next === 'up') for (const f of onUp) f(from)
}

export const reportUp = () => set('up')
export const reportDown = () => set('down')

/** Ask the server once whether it is there. Several askers share one question. */
export function ping(): Promise<void> {
  pinging ??= (async () => {
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), PING_TIMEOUT_MS)
    try {
      const res = await fetch(HEALTH, { cache: 'no-store', credentials: 'omit', signal: ctl.signal })
      const body = (await res.json()) as { ok?: boolean }
      set(res.ok && body?.ok ? 'up' : 'down')
    } catch {
      set('down')
    } finally {
      clearTimeout(t)
      pinging = null
    }
  })()
  return pinging
}

/** Started once by main.tsx: the phone's own signals, the app coming to the front, and the steady question while down. */
export function startConnectionWatch(): void {
  window.addEventListener('offline', reportDown)
  window.addEventListener('online', () => void ping())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void ping()
  })
  setInterval(() => {
    if (link !== 'up' && document.visibilityState === 'visible') void ping()
  }, PING_EVERY_MS)
  if (navigator.onLine === false) reportDown()
  else void ping()
}

/** Test support. */
export function resetConnection(to: Link = 'checking') {
  link = to
  pinging = null
  listeners.clear()
  onUp.clear()
}
