import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { companion, DEFAULT_CHILD_SETTINGS, type ChildSettings } from '../lib/api/companion'
import type { Id } from '../lib/api/types'

const key = (child: Id) => ['child-settings', child] as const
const LOCAL_KEY = (child: Id) => `bramble.child-settings.${child}`
/** Changes this phone made that the companion did not take (offline, a restart during a deploy): sent again on
 *  the next good read, so a refetch never quietly undoes them. */
const PENDING_KEY = (child: Id) => `bramble.child-settings-pending.${child}`

/** A change waiting to go out, with what this phone last knew the shared value of each key to be when it was made. */
type Pending = { patch: Partial<ChildSettings>; base: Partial<ChildSettings> | null }

function readPending(child: Id): Pending | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY(child))
    if (!raw) return null
    const parsed = JSON.parse(raw) as { v?: number; patch?: Partial<ChildSettings>; base?: Partial<ChildSettings> } & Partial<ChildSettings>
    // Before 1.82.2 the patch was stored bare, with no record of what it replaced.
    return parsed.v === 2 && parsed.patch ? { patch: parsed.patch, base: parsed.base ?? {} } : { patch: parsed, base: null }
  } catch {
    return null
  }
}

function writePending(child: Id, pending: Pending | null) {
  try {
    if (pending && Object.keys(pending.patch).length) localStorage.setItem(PENDING_KEY(child), JSON.stringify({ v: 2, patch: pending.patch, base: pending.base ?? {} }))
    else localStorage.removeItem(PENDING_KEY(child))
  } catch {
    /* ignore */
  }
}

/** The same value whatever order its keys were written in. */
function same(a: unknown, b: unknown): boolean {
  const flat = (v: unknown): string =>
    v === undefined || v === null
      ? 'null'
      : Array.isArray(v)
        ? `[${v.map(flat).join(',')}]`
        : typeof v === 'object'
          ? `{${Object.keys(v as object).sort().map((k) => `${k}:${flat((v as Record<string, unknown>)[k])}`).join(',')}}`
          : JSON.stringify(v)
  return flat(a) === flat(b)
}

/**
 * What of a waiting change may still go out, given the shared copy as it is now. A key the shared copy still holds
 * as this phone last knew it (or already as the change wants it) goes; one that has changed since was changed on
 * another phone after this one lost its connection, and that newer change stands (a strength set to 22 offline must
 * not come back hours later over the doctor's 24).
 */
export function stillWanted(pending: Pending, shared: ChildSettings): Partial<ChildSettings> {
  if (!pending.base) return pending.patch
  const base = pending.base as Record<string, unknown>
  const now = shared as unknown as Record<string, unknown>
  return Object.fromEntries(Object.entries(pending.patch).filter(([k, v]) => same(now[k], base[k]) || same(now[k], v))) as Partial<ChildSettings>
}

function readLocal(child: Id): ChildSettings {
  try {
    const raw = localStorage.getItem(LOCAL_KEY(child))
    if (!raw) return DEFAULT_CHILD_SETTINGS
    const parsed = JSON.parse(raw) as Partial<ChildSettings>
    return { ...DEFAULT_CHILD_SETTINGS, ...parsed, napWindow: { ...DEFAULT_CHILD_SETTINGS.napWindow, ...(parsed.napWindow ?? {}) } }
  } catch {
    return DEFAULT_CHILD_SETTINGS
  }
}

/** Children whose shared copy the companion has answered for this session (the local copy is a fallback, not an answer). */
const consulted = new Set<Id>()

async function fetchSettings(id: Id): Promise<ChildSettings> {
  try {
    let shared = await companion.settings.get(id)
    if (typeof shared !== 'object' || Array.isArray(shared)) throw new Error('bad settings')
    const pending = readPending(id)
    if (pending) {
      const patch = stillWanted(pending, shared)
      if (Object.keys(patch).length) {
        try {
          await companion.settings.put(id, patch)
          writePending(id, null)
        } catch {
          /* still not taken: keep showing it and try again on the next read */
          writePending(id, { patch, base: pending.base })
        }
        shared = { ...shared, ...patch }
      } else writePending(id, null)
    }
    consulted.add(id)
    writeLocal(id, shared)
    return shared
  } catch {
    // The local copy is a stand-in, not the shared copy: nothing may decide from what is absent in it.
    consulted.delete(id)
    return readLocal(id)
  }
}

function writeLocal(child: Id, s: ChildSettings) {
  try {
    localStorage.setItem(LOCAL_KEY(child), JSON.stringify(s))
  } catch {
    /* ignore */
  }
}

/**
 * Per-child settings shared by every caregiver (stored by the companion service).
 * Falls back to a local copy when the companion service is unreachable so the app keeps working.
 */
export function useChildSettings(child: Id | null) {
  const qc = useQueryClient()
  const id = child ?? 0
  const query = useQuery({
    queryKey: key(id),
    enabled: child !== null,
    staleTime: 60_000,
    queryFn: () => fetchSettings(id),
    placeholderData: () => readLocal(id),
  })

  // The cache holds the latest settings this phone knows, optimistic patches included; each patch is laid
  // on top of it (never on a `settings` captured at render), so two quick updates both land.
  const current = useCallback((): ChildSettings => qc.getQueryData<ChildSettings>(key(id)) ?? readLocal(id), [qc, id])
  const save = useMutation({
    mutationFn: async (patch: Partial<ChildSettings>) => {
      // The local copy still holds what this phone knew before this change: what the change replaces.
      const before = readLocal(id) as unknown as Record<string, unknown>
      writeLocal(id, current())
      const without = (o: Partial<ChildSettings> | null) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => !(k in patch))) as Partial<ChildSettings>
      try {
        // Only what changed: the companion merges it over the shared copy.
        await companion.settings.put(id, patch)
        // An older change to the same keys that never went out is overtaken: sent later, it would undo this one.
        const waiting = readPending(id)
        if (waiting) writePending(id, { patch: without(waiting.patch), base: waiting.base ? without(waiting.base) : null })
      } catch {
        // Offline or the companion restarting: the change stays on this phone and goes out on the next good read,
        // unless the shared copy has moved on by then (stillWanted). A key changed twice keeps its first "before".
        const waiting = readPending(id)
        const replaced = Object.fromEntries(Object.keys(patch).map((k) => [k, before[k] ?? null])) as Partial<ChildSettings>
        writePending(id, { patch: { ...(waiting?.patch ?? {}), ...patch }, base: waiting && !waiting.base ? null : { ...replaced, ...(waiting?.base ?? {}) } })
      }
      return patch
    },
    onMutate: async (patch) => {
      // A read already on its way would land after this and put the old value back.
      await qc.cancelQueries({ queryKey: key(id) })
      qc.setQueryData<ChildSettings>(key(id), (prev) => ({ ...(prev ?? readLocal(id)), ...patch }))
    },
  })

  const settings = query.data ?? DEFAULT_CHILD_SETTINGS
  const isPlaceholder = query.isPlaceholderData || query.isPending
  const { mutate } = save
  // A patch, or a function of the latest settings this phone knows (for a nested object or a list: built at
  // the moment of saving, not from a copy captured at render, so another phone's recent change is kept).
  const update = useCallback(
    (change: Partial<ChildSettings> | ((latest: ChildSettings) => Partial<ChildSettings>)) => {
      if (child === null) return
      const send = () => mutate(typeof change === 'function' ? change(current()) : change)
      if (!isPlaceholder || qc.getQueryData(key(id)) !== undefined) {
        send()
        return
      }
      // Still showing the local/default copy: fetch the shared copy first so the optimistic copy (and the
      // local fallback) starts from it, not from this phone's defaults.
      void qc.fetchQuery({ queryKey: key(id), queryFn: () => fetchSettings(id) }).then(send, send)
    },
    [child, id, isPlaceholder, qc, mutate, current],
  )
  return {
    settings,
    update,
    isSaving: save.isPending,
    isLoaded: !isPlaceholder,
    /** The shared copy itself has been read, not a local or default stand-in. What is absent from it is truly absent. */
    isShared: !isPlaceholder && consulted.has(id),
  }
}
