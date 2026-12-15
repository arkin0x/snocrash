/**
 * Sheet.tsx - one sheet: an area's controls (MENU, OBJECT, MOTION, AVATAR,
 * GRID) or MORE, rising from the bottom over the strip but never over the
 * dock, the rail or the top bar. On a wide screen the CSS stands it at the
 * right as a column instead. A header with the title, what it is about, and
 * the shared ✕; a swipe down on the header closes it. Ported from ONOSENDAI
 * (workshop/shell/Sheet.tsx), 2026-12-15, without its two heights (only the
 * palette and the object picker use them there, and here neither is a sheet).
 */

import { useRef, type ReactNode, type Ref } from 'react'
import { ModalClose } from '../ModalClose'

/** How far a finger travels down the header before it counts as a swipe. */
const SWIPE_CLOSE_PX = 56

interface SheetProps {
  /** The region's accessible name: Menu, Object, Motion, Avatar, Grid, More. */
  name: string
  /** The words in the header. */
  title: string
  /** After the title, dimmer: the object's name. */
  sub?: ReactNode
  onClose: () => void
  /** The scrolling body, for a sheet that remembers where it was scrolled to. */
  bodyRef?: Ref<HTMLDivElement>
  className?: string
  children: ReactNode
}

export function Sheet({ name, title, sub, onClose, bodyRef, className, children }: SheetProps): JSX.Element {
  const swipe = useRef<{ id: number; y: number } | null>(null)
  return (
    <section className={`ws__sheet${className ? ` ${className}` : ''}`} role="region" aria-label={name}>
      <div
        className="ws__sheet-head"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return
          swipe.current = { id: e.pointerId, y: e.clientY }
          try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* followed while over the header anyway */ }
        }}
        onPointerMove={(e) => {
          const s = swipe.current
          if (!s || s.id !== e.pointerId) return
          const dy = e.clientY - s.y
          if (dy <= SWIPE_CLOSE_PX) return
          swipe.current = null
          onClose()
        }}
        onPointerUp={() => { swipe.current = null }}
        onPointerCancel={() => { swipe.current = null }}
      >
        <span className="ws__sheet-grab" aria-hidden />
        <h2 className="ws__sheet-title">{title}</h2>
        {sub !== undefined && <span className="ws__sheet-sub">{sub}</span>}
        <ModalClose onClose={onClose} label={`Close ${title}`} title={`Close ${title} (Esc)`} />
      </div>
      <div className="ws__sheet-body" ref={bodyRef}>
        {children}
      </div>
    </section>
  )
}
