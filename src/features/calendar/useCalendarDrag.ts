import { useEffect, useRef, useState, type RefObject } from 'react'
import { fromLocal, SNAP, snap, type Spot } from '../../lib/calendar'

/**
 * Picking things up on the calendar, with a finger or a mouse. The board marks what can be picked up and where it can go:
 *   data-occ="<key>" an event · data-grip="<key>" its lower edge, to make it longer · data-sticker="<id>" a new one
 *   data-col="<day>" a day's column (its height is 24 hours) · data-day="<day>" a whole day (with data-keep, an event
 *   keeps its hour there) · data-bin · data-scroll the part that scrolls · data-swipe a sideways swipe turns the page
 *
 * A finger holds an event a moment to pick it up, so that a plain swipe still scrolls; a sticker comes along as soon as
 * the finger leaves its row. Touch events are followed on the element the finger went down on, which keeps getting them
 * even after the board has turned to another week and taken that element away.
 */
export type Grab = { kind: 'occ' | 'grip' | 'sticker'; id: string }
export interface Drag extends Grab {
  spot: Spot | null
  /** The day as a whole, where an event keeps its hour. */
  keep: boolean
  bin: boolean
}

const HOLD_MS = 260
const SLOP = 9
/** What the finger carries sits above it, so that it is seen, and it lands where it is seen. */
const LIFT = 46
const EDGE = 54
const TURN_MS = 650

interface Calls {
  onDrop: (drag: Drag) => void
  onTurn: (dir: 1 | -1) => void
}

const near = (el: EventTarget | null, sel: string) => (el instanceof Element ? el.closest<HTMLElement>(sel) : null)

function grabAt(target: EventTarget | null): Grab | null {
  const grip = near(target, '[data-grip]')
  if (grip) return { kind: 'grip', id: grip.dataset.grip! }
  // A tick box or another control on an event is pressed, not dragged.
  if (near(target, '[data-press]')) return null
  const occ = near(target, '[data-occ]')
  if (occ) return { kind: 'occ', id: occ.dataset.occ! }
  const sticker = near(target, '[data-sticker]')
  return sticker ? { kind: 'sticker', id: sticker.dataset.sticker! } : null
}

export function useCalendarDrag(root: RefObject<HTMLElement | null>, calls: Calls) {
  const [drag, setDrag] = useState<Drag | null>(null)
  /** The picture that follows the finger: moved by hand, not by React. */
  const carried = useRef<HTMLDivElement>(null)
  const at = useRef({ x: 0, y: 0 })
  const latest = useRef(calls)
  useEffect(() => {
    latest.current = calls
  })
  /** When the last drag ended, so that the click a mouse sends after it opens nothing. */
  const ended = useRef(0)

  useEffect(() => {
    const board = root.current
    if (!board) return
    let now: Drag | null = null
    /** Minutes into the event at which it was taken hold of. */
    let hold = 0
    let lift = 0
    let frame = 0
    let turnAt = 0
    /** A sticker comes in over the lower edge: the day scrolls only once the hand has been further in, or waits there. */
    let inside = false
    let waitedFrom = 0
    let stop: (() => void) | null = null

    const show = (d: Drag | null) => {
      const same = d && now && d.kind === now.kind && d.id === now.id && d.bin === now.bin && d.keep === now.keep && d.spot?.minutes === now.spot?.minutes && d.spot?.day.getTime() === now.spot?.day.getTime()
      if (same) return
      if (d?.spot && now) navigator.vibrate?.(4)
      now = d
      setDrag(d)
    }
    const place = () => {
      if (carried.current) carried.current.style.transform = `translate3d(${at.current.x}px, ${at.current.y - lift}px, 0)`
    }
    /** What lies under the finger (or under what it carries). */
    const look = () => {
      if (!now) return
      const { kind, id } = now
      const x = at.current.x
      const y = at.current.y - lift
      if (kind === 'grip') {
        const day = id.split('/')[1]
        const col = board.querySelector<HTMLElement>(`[data-col="${day}"]`)
        if (!col) return
        const box = col.getBoundingClientRect()
        show({ ...now, spot: { day: fromLocal(day), minutes: Math.min(1440, Math.max(0, snap(((at.current.y - box.top) / box.height) * 1440))) } })
        return
      }
      const under = document.elementsFromPoint(x, y).filter((e) => board.contains(e))
      const find = (sel: string) => under.map((e) => e.closest<HTMLElement>(sel)).find(Boolean)
      if (document.elementsFromPoint(at.current.x, at.current.y).some((e) => e.closest('[data-bin]'))) return show({ kind, id, spot: null, keep: false, bin: true })
      const whole = find('[data-day]')
      if (whole) return show({ kind, id, spot: { day: fromLocal(whole.dataset.day!), minutes: null }, keep: 'keep' in whole.dataset, bin: false })
      const col = find('[data-col]')
      if (!col) return show({ kind, id, spot: null, keep: false, bin: false })
      const box = col.getBoundingClientRect()
      const minutes = snap(((y - box.top) / box.height) * 1440 - hold)
      show({ kind, id, spot: { day: fromLocal(col.dataset.col!), minutes: Math.min(1440 - SNAP, Math.max(0, minutes)) }, keep: false, bin: false })
    }
    /** Near the top or bottom the day scrolls along; held at the side, the page turns. */
    const tick = () => {
      frame = requestAnimationFrame(tick)
      if (!now) return
      const { x, y } = at.current
      const box = board.getBoundingClientRect()
      const scroller = board.querySelector<HTMLElement>('[data-scroll]')
      if (scroller && !now.bin) {
        const s = scroller.getBoundingClientRect()
        const past = y < s.top + EDGE && y > s.top - EDGE ? y - s.top - EDGE : y > s.bottom - EDGE && y < s.bottom + EDGE / 2 ? y - s.bottom + EDGE : 0
        if (!past) {
          inside ||= y > s.top && y < s.bottom
          waitedFrom = 0
        } else if (!waitedFrom) waitedFrom = performance.now()
        if (past && (inside || performance.now() - waitedFrom > 450) && now.spot?.minutes !== null) {
          scroller.scrollTop += past / 7
          look()
        }
      }
      const side = now.kind === 'grip' ? 0 : x < box.left + 18 ? -1 : x > box.right - 18 ? 1 : 0
      const t = performance.now()
      if (!side) turnAt = 0
      else if (!turnAt) turnAt = t + TURN_MS
      else if (t > turnAt) {
        turnAt = t + TURN_MS * 1.6
        latest.current.onTurn(side as 1 | -1)
        requestAnimationFrame(look)
      }
    }
    const begin = (grab: Grab, from: Element | null, touch: boolean, startY: number) => {
      hold = 0
      lift = 0
      inside = false
      waitedFrom = 0
      if (grab.kind === 'occ') {
        const block = from?.closest<HTMLElement>('[data-occ]')
        const col = from?.closest<HTMLElement>('[data-col]')
        if (block && col) hold = ((startY - block.getBoundingClientRect().top) / col.getBoundingClientRect().height) * 1440
        else if (touch) lift = LIFT
      } else if (grab.kind === 'sticker' && touch) lift = LIFT
      window.getSelection()?.removeAllRanges()
      navigator.vibrate?.(12)
      now = { ...grab, spot: null, keep: false, bin: false }
      setDrag(now)
      requestAnimationFrame(place)
      look()
      frame = requestAnimationFrame(tick)
    }
    const move = (x: number, y: number) => {
      at.current = { x, y }
      place()
      look()
    }
    const finish = (drop: boolean) => {
      cancelAnimationFrame(frame)
      turnAt = 0
      const done = now
      now = null
      setDrag(null)
      if (!done) return
      ended.current = performance.now()
      if (drop && (done.spot || done.bin)) latest.current.onDrop(done)
    }

    const onTouchStart = (e: TouchEvent) => {
      if (stop || e.touches.length !== 1) {
        stop?.()
        return
      }
      const target = e.target as Element
      const t = e.touches[0]
      const from = { x: t.clientX, y: t.clientY }
      const grab = grabAt(target)
      const swipes = Boolean(near(target, '[data-swipe]'))
      if (!grab && !swipes) return
      let last = from
      let given = false // the browser has the gesture (a scroll)
      let timer = 0
      const start = () => {
        if (now || given || !grab) return
        at.current = last
        begin(grab, target, true, from.y)
      }
      if (grab?.kind === 'grip') start()
      else if (grab) timer = window.setTimeout(start, HOLD_MS)
      const onMove = (ev: TouchEvent) => {
        const p = ev.touches[0]
        last = { x: p.clientX, y: p.clientY }
        if (now) {
          if (ev.cancelable) ev.preventDefault()
          move(p.clientX, p.clientY)
          return
        }
        const dx = Math.abs(p.clientX - from.x)
        const dy = Math.abs(p.clientY - from.y)
        if (dx < SLOP && dy < SLOP) return
        window.clearTimeout(timer)
        if (grab?.kind === 'sticker' && dy > dx && !given) {
          if (ev.cancelable) ev.preventDefault()
          start()
          return
        }
        given = true
      }
      const end = (ev: TouchEvent, drop: boolean) => {
        window.clearTimeout(timer)
        const dragged = Boolean(now)
        if (dragged) {
          if (ev.cancelable) ev.preventDefault() // no click after it
          finish(drop)
        } else if (drop && swipes) {
          const dx = last.x - from.x
          if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(last.y - from.y)) latest.current.onTurn(dx < 0 ? 1 : -1)
        }
        stop?.()
      }
      const onEnd = (ev: TouchEvent) => end(ev, true)
      const onCancel = (ev: TouchEvent) => end(ev, false)
      target.addEventListener('touchmove', onMove as EventListener, { passive: false })
      target.addEventListener('touchend', onEnd as EventListener, { passive: false })
      target.addEventListener('touchcancel', onCancel as EventListener)
      stop = () => {
        window.clearTimeout(timer)
        target.removeEventListener('touchmove', onMove as EventListener)
        target.removeEventListener('touchend', onEnd as EventListener)
        target.removeEventListener('touchcancel', onCancel as EventListener)
        if (now) finish(false)
        stop = null
      }
    }

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.button !== 0 || stop) return
      const grab = grabAt(e.target)
      if (!grab) return
      const target = e.target as Element
      const from = { x: e.clientX, y: e.clientY }
      const onMove = (ev: PointerEvent) => {
        if (!now) {
          if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 5) return
          at.current = { x: ev.clientX, y: ev.clientY }
          begin(grab, target, false, from.y)
        }
        move(ev.clientX, ev.clientY)
      }
      const onUp = () => {
        finish(true)
        stop?.()
      }
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') stop?.()
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('keydown', onKey)
      stop = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('keydown', onKey)
        if (now) finish(false)
        stop = null
      }
    }
    /** The click that follows a drag is not a tap on what lies there. */
    const onClick = (e: MouseEvent) => {
      if (performance.now() - ended.current < 60) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    /** A long press on iPhone and Android would open a menu or select text. */
    const onMenu = (e: Event) => {
      if (grabAt(e.target)) e.preventDefault()
    }
    board.addEventListener('touchstart', onTouchStart, { passive: true })
    board.addEventListener('pointerdown', onPointerDown)
    board.addEventListener('click', onClick, true)
    board.addEventListener('contextmenu', onMenu)
    board.addEventListener('dragstart', onMenu)
    return () => {
      stop?.()
      cancelAnimationFrame(frame)
      board.removeEventListener('touchstart', onTouchStart)
      board.removeEventListener('pointerdown', onPointerDown)
      board.removeEventListener('click', onClick, true)
      board.removeEventListener('contextmenu', onMenu)
      board.removeEventListener('dragstart', onMenu)
    }
  }, [root])

  return { drag, carried }
}
