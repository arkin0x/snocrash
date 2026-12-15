/**
 * OrbitSphere.tsx - the orbit ball: drag it to turn the view round the
 * object, tap it for what the caller says (the view ball's menu). Ported from
 * ONOSENDAI (hud/ui/OrbitSphere.tsx) with the workshop's view ball, 2026-12-15.
 *
 * A drag started on the ball keeps turning after the finger leaves it, until
 * it lifts: the ball captures the pointer, and the drag is also followed on
 * the document, so it goes on wherever the finger goes even where a capture
 * is refused or dropped. A press on the ball takes over from a drag still
 * running. A drag of a few pixels or less is a tap.
 */

import { useEffect, useRef, type ReactNode } from 'react'
import { noCallout } from '../hooks/useRepeatable'

interface OrbitSphereProps {
  /** A drag of dx, dy CSS pixels since the last move, on a ball `size` CSS pixels wide. */
  onTurn: (dx: number, dy: number, size: number) => void
  /** A tap with no drag. Nothing when absent. */
  onTap?: () => void
  /** The small word on the ball. */
  label: string
  title: string
  ariaLabel: string
  /** Added to `benchorb`, for where the ball stands; with `square`, to the square it stands in. */
  className?: string
  /** Press anywhere in the square around the ball, not only on the ball. */
  square?: boolean
  /** Drawn inside instead of the globe; the button then wears `className` alone. */
  children?: ReactNode
  /** Extra attributes for the button (aria-expanded and the like). */
  aria?: Record<`aria-${string}`, string | boolean>
}

/**
 * How far a press may wander, in CSS pixels, and still be a tap when it
 * lifts: a thumb never lifts where it landed. What it wandered still turns
 * the view; it only does not cancel the tap.
 */
const TAP_SLOP = 6

/** The document events a drag is followed through, in the capture phase. */
const FOLLOWED = ['pointermove', 'pointerup', 'pointercancel'] as const

export function OrbitSphere({ onTurn, onTap, label, title, ariaLabel, className, square = false, children, aria }: OrbitSphereProps): JSX.Element {
  // The newest callbacks, read when an event arrives rather than when the drag began.
  const turn = useRef(onTurn)
  turn.current = onTurn
  const tap = useRef(onTap)
  tap.current = onTap
  const drag = useRef<{ id: number; x: number; y: number; size: number; travel: number; off: () => void } | null>(null)

  const end = (): void => {
    const d = drag.current
    if (!d) return
    drag.current = null
    d.off()
  }
  // Taken off the page mid-drag: the drag ends with it.
  useEffect(() => end, [])

  const down = (e: React.PointerEvent<HTMLButtonElement>): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    // A drag still running, its release never heard, gives way to this press.
    end()
    const el = e.currentTarget
    try { el.setPointerCapture(e.pointerId) } catch { /* followed on the document anyway */ }
    const id = e.pointerId
    const doc = el.ownerDocument
    const listener = (ev: Event): void => {
      const p = ev as PointerEvent
      const d = drag.current
      if (!d || p.pointerId !== id) return
      if (p.type === 'pointermove') {
        // A mouse moving with no button held let go where the page did not hear it.
        if (p.pointerType === 'mouse' && (p.buttons & 1) === 0) { end(); return }
        const dx = p.clientX - d.x
        const dy = p.clientY - d.y
        if (dx === 0 && dy === 0) return
        d.x = p.clientX
        d.y = p.clientY
        d.travel += Math.abs(dx) + Math.abs(dy)
        turn.current(dx, dy, d.size)
        return
      }
      // Lifted, or taken by the browser: the drag is over, and with no move it was a tap.
      const moved = d.travel > TAP_SLOP
      end()
      if (p.type === 'pointerup' && !moved) tap.current?.()
    }
    for (const t of FOLLOWED) doc.addEventListener(t, listener, true)
    drag.current = {
      id, x: e.clientX, y: e.clientY, size: el.getBoundingClientRect().width, travel: 0,
      off: () => { for (const t of FOLLOWED) doc.removeEventListener(t, listener, true) },
    }
  }
  // A capture lost while the ball is still on screen changes nothing: the
  // document still has the drag. Hidden or gone (a modal over the HUD), the
  // drag ends there, and it was no tap.
  const lost = (e: React.PointerEvent<HTMLButtonElement>): void => {
    const el = e.currentTarget
    if (!el.isConnected || el.getClientRects().length === 0) end()
  }

  const handlers = { ...noCallout, ...aria, onPointerDown: down, onLostPointerCapture: lost }
  if (children !== undefined) {
    return (
      <button className={className} title={title} aria-label={ariaLabel} {...handlers}>
        {children}
      </button>
    )
  }
  if (square) {
    return (
      <button className={className ? `orbsquare ${className}` : 'orbsquare'} title={title} aria-label={ariaLabel} {...handlers}>
        <span className="benchorb benchorb--inside" aria-hidden>
          <span className="benchorb__sub">{label}</span>
        </span>
      </button>
    )
  }
  return (
    <button className={className ? `benchorb ${className}` : 'benchorb'} title={title} aria-label={ariaLabel} {...handlers}>
      <span className="benchorb__sub">{label}</span>
    </button>
  )
}
