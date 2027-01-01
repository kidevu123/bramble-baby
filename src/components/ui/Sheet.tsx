import { useEffect, useRef, type ReactNode } from 'react'
import type { EventKind } from '../../lib/api/types'
import { toneOf, type Tone } from '../../lib/tone'
import { CloseIcon } from '../icons'
import { KIND_MARK } from '../icons/kinds'
import { markSheetClosed } from './sheet-state'
import './sheet.css'

interface Props {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  action?: ReactNode
  /** What is being logged: the sheet takes that tile's colour and drawing. Without it the sheet is plain. */
  kind?: EventKind | null
  /** A colour of its own for a sheet that is about something but logs no kind of entry with a tile (a play idea). */
  tone?: Tone | null
}

const NO_KEYBOARD = ['button', 'checkbox', 'radio', 'range', 'submit', 'file']
/** Whether the focus is in a field of this sheet that brings up the keyboard. */
function typingIn(sheet: HTMLElement): boolean {
  const at = document.activeElement
  if (!at || !sheet.contains(at)) return false
  return at instanceof HTMLTextAreaElement || (at instanceof HTMLInputElement && !NO_KEYBOARD.includes(at.type))
}

/**
 * Bring the field being typed in back into the room between the header and Save. iPhone scrolls to it before the sheet has
 * shrunk, and takes the strip under a sticky Save for room, so the cursor could be in a field nobody saw (row 191).
 */
function showField(sheet: HTMLElement) {
  const body = sheet.querySelector<HTMLElement>('.sheet-body')
  const at = document.activeElement
  // A sheet opened in place is inside this one, and looks after its own fields.
  const own = (e: Element) => e.closest('dialog') === sheet
  if (!body || !(at instanceof HTMLElement) || !body.contains(at) || !own(at)) return
  const save = at.closest('.sheet-save') ? null : [...body.querySelectorAll('.sheet-save')].find(own)
  const room = body.getBoundingClientRect()
  const top = room.top + FIELD_AIR
  const bottom = Math.min(room.bottom, save?.getBoundingClientRect().top ?? room.bottom) - FIELD_AIR
  const field = (at.closest('label') ?? at).getBoundingClientRect() // with its name and unit, where it has them
  if (field.top >= top && field.bottom <= bottom) return
  const spare = Math.max(0, bottom - top - field.height)
  body.scrollTop += field.top - top - spare / 2
}
const FIELD_AIR = 12

/** Full-height modal sheet: X and the title on the left, an action on the right; a log sheet looks like the tile it came from. */
export function Sheet({ open, title, onClose, children, footer, action, kind = null, tone: own = null }: Props) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) {
      el.showModal()
      // React's autoFocus fires before the dialog is shown (a no-op) and never writes the attribute, so
      // fields that want focus mark themselves with data-autofocus and the sheet focuses them here.
      const target = el.querySelector<HTMLElement>('[data-autofocus]')
      if (target) requestAnimationFrame(() => target.focus())
    }
    if (!open && el.open) {
      el.close()
      markSheetClosed()
    }
  }, [open])

  // iPhone: the on-screen keyboard shrinks the visible area but not the dialog, so the bottom of a long sheet (the
  // bottle sheet's time and Save) sat under the keyboard where no scroll could reach it. While a field of the sheet is
  // typed in, the sheet is sized to the visual viewport, so its body scrolls everything into view above the keyboard.
  // The phone's measurement alone is not enough: it can still be the keyboard's when the sheet opens or after the
  // keyboard has gone, with no event to say so. With no field in focus there is no keyboard, and the sheet is full height.
  useEffect(() => {
    const el = ref.current
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    if (!el || !vv || !open) return
    const fit = () => {
      const covered = window.innerHeight - vv.height > 1 && typingIn(el)
      el.style.height = covered ? `${vv.height}px` : ''
      el.style.top = covered ? `${vv.offsetTop}px` : ''
      el.toggleAttribute('data-typing', covered)
      return covered
    }
    // Only when the keyboard or the focus moved, never while a finger scrolls the sheet.
    const settle = () => {
      if (fit()) showField(el)
    }
    // A moment after the focus moves: on the way from one field to the next no field has it.
    let timer = 0
    const moved = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(settle, 100)
    }
    settle()
    vv.addEventListener('resize', settle)
    vv.addEventListener('scroll', fit)
    el.addEventListener('focusin', moved)
    el.addEventListener('focusout', moved)
    return () => {
      window.clearTimeout(timer)
      vv.removeEventListener('resize', settle)
      vv.removeEventListener('scroll', fit)
      el.removeEventListener('focusin', moved)
      el.removeEventListener('focusout', moved)
      el.style.height = ''
      el.style.top = ''
      el.removeAttribute('data-typing')
    }
  }, [open])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onCancel = (e: Event) => {
      e.preventDefault()
      onClose()
    }
    el.addEventListener('cancel', onCancel)
    return () => el.removeEventListener('cancel', onCancel)
  }, [onClose])

  const tone = kind ? toneOf(kind) : (own ?? 'default')
  const toned = tone !== 'default'
  const Mark = toned && kind ? KIND_MARK[kind] : null

  return (
    <dialog ref={ref} className={toned ? 'sheet toned' : 'sheet'} data-tone={toned ? tone : undefined} aria-label={title}>
      <header className="sheet-head">
        {Mark ? <Mark className="sheet-mark" aria-hidden /> : null}
        <button type="button" className="sheet-icon-btn" onClick={onClose} aria-label="Close">
          <CloseIcon />
        </button>
        <h2 className="sheet-title">{title}</h2>
        <div className="sheet-action">{action}</div>
      </header>
      <div className="sheet-body">{open ? children : null}</div>
      {footer ? <footer className="sheet-foot">{footer}</footer> : null}
    </dialog>
  )
}
