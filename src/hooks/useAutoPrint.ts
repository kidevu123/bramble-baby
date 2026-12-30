import { useCallback } from 'react'
import { describeApiError } from '../lib/api/client'
import { companion, type MilkBag, type MilkLocation } from '../lib/api/companion'
import type { Child, Id, Pumping } from '../lib/api/types'
import { autoPrintWanted, blobToBase64, labelInputFor, labelInputForBag, renderLabelBlob, reprintOnMoveWanted, stashOnSaveWanted } from '../lib/auto-print'
import { bagVolume, isFormula, toMl } from '../lib/milk'
import type { BagDraft } from '../lib/outbox'
import { beginPrintNotice, updatePrintNotice } from '../lib/print-notice'
import { toIso } from '../lib/time'
import { volumeLabel } from '../lib/units'
import { useChildSettings } from './useChildSettings'
import { useMilkStash, useMilkWindows, usePrinterStatus } from './useMilk'
import { usePrefs } from './usePrefs'

/**
 * What goes with a new pumping entry that has a volume. Its milk: `bagFor` says which bag the session fills, saved with
 * it in one step (src/lib/outbox.ts): always when the sticker prints on save, and otherwise whenever the household keeps
 * a stash (`stashOnSaveWanted`), so a session saved away from the printer is still in the stash. Its sticker: `print`
 * sends the label to the printer on the Bramble server once the session is saved there, runs on after the sheet has
 * closed or the timer page has left, and the PrintNotice banner shows what became of it. An entry that waits on this
 * phone prints nothing: nobody may be at the printer when it goes out. The label sheet and the Stash keep the reprint.
 */
export function useAutoPrint(childId: Id | null = null) {
  const { prefs } = usePrefs()
  const printer = usePrinterStatus()
  const windows = useMilkWindows()
  const { settings } = useChildSettings(childId)
  const stash = useMilkStash(childId)
  const printerConfigured = Boolean(printer.data?.configured)
  /** Saving prints the sticker (and so puts the milk in the stash). */
  const enabled = prefs.labels.autoPrint && printerConfigured
  const stashSetting = settings.stashOnSave
  // Formula made ahead is not a stash of breast milk: a household that only makes that is not asked to keep one.
  const stashInUse = (stash.data ?? []).some((b) => !isFormula(b))
  /** The stash listing has answered: only then does "nothing in it" mean the household keeps no stash. */
  const stashKnown = stash.data !== undefined
  /** Saving puts the milk in the stash, sticker or not. */
  const stashes = enabled || (stashSetting ?? stashInUse)
  const unit = prefs.units.volume

  /** The bag a new session's milk goes into, or undefined for none. `amount` in this phone's unit. */
  const bagFor = useCallback(
    async (child: Child, session: { start: Date; notes: string }, amount: number | null, location: MilkLocation, clientKey?: string): Promise<BagDraft | undefined> => {
      if (!amount) return undefined
      if (!enabled) {
        let inUse = stashInUse
        if (stashSetting === undefined && !stashKnown) {
          // The listing has not answered yet (the sheet was open for seconds, or it failed): ask now rather than take
          // silence for "this household keeps no stash" and leave the milk out of it without a word.
          try {
            inUse = (await companion.milk.list(child.id)).some((b) => !isFormula(b))
          } catch {
            return undefined // never read on this phone: the Stash tab offers the session as "not in the stash"
          }
        }
        if (!stashOnSaveWanted({ setting: stashSetting, stashInUse: inUse, editing: false, amount, bagAlready: false })) return undefined
      }
      return { pumped_at: toIso(session.start), volume_ml: toMl(amount, unit), location, notes: session.notes, windows, ...(clientKey ? { client_key: clientKey } : {}) }
    },
    [enabled, stashSetting, stashInUse, stashKnown, unit, windows],
  )

  /** The sticker of a session just saved (`saved` and `bag` as the server returned them), when saving prints it. */
  const print = useCallback(
    async (child: Child, saved: Pumping, amount: number | null, bag: MilkBag | null): Promise<void> => {
      if (!bag || !autoPrintWanted({ prefs: prefs.labels, printerConfigured, editing: false, amount, bagAlready: false })) return
      const volume = amount as number
      const id = beginPrintNotice(`${unit === 'oz' ? Math.round(volume * 100) / 100 : Math.round(volume)} ${volumeLabel(unit)}`)
      updatePrintNotice(id, { bagCode: bag.code })
      try {
        const blob = await renderLabelBlob(labelInputFor(child, saved, volume, unit, bag.code), prefs.labels)
        const res = await companion.print.label(await blobToBase64(blob), bag.code)
        updatePrintNotice(id, { state: 'sent', job: res.job })
      } catch (err) {
        updatePrintNotice(id, { state: 'failed', error: describeApiError(err) })
      }
    },
    [prefs.labels, printerConfigured, unit],
  )

  /**
   * A bag that has just moved (`bag` as the server returned it, `from` where it was): a new label when it went into
   * the freezer or came out of it to thaw, and the phone asked for that. The PrintNotice says what became of it.
   */
  const reprintMoved = useCallback(
    async (child: Child, bag: MilkBag, from: MilkLocation): Promise<void> => {
      if (!reprintOnMoveWanted({ prefs: prefs.labels, printerConfigured, from, to: bag.location })) return
      const id = beginPrintNotice(bagVolume(bag, unit))
      updatePrintNotice(id, { bagCode: bag.code })
      try {
        const blob = await renderLabelBlob(labelInputForBag(child, bag, unit), prefs.labels)
        const res = await companion.print.label(await blobToBase64(blob), bag.code)
        updatePrintNotice(id, { state: 'sent', job: res.job })
      } catch (err) {
        updatePrintNotice(id, { state: 'failed', error: describeApiError(err) })
      }
    },
    [prefs.labels, printerConfigured, unit],
  )
  return { enabled, stashes, bagFor, print, reprintMoved }
}
