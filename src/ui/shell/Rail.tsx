/**
 * Rail.tsx - the workshop's second fixed place, down the left edge under the
 * top bar: UNDO and REDO, then the grid's LEVEL up, its value and the plane
 * it is on, and down. Never hidden, on every tool. ONOSENDAI's rail
 * (workshop/shell/Rail.tsx), ported 2026-12-15, without its GROUPS key until
 * this app has groups.
 */

import { ChevronDown, ChevronUp, Redo2, Undo2 } from 'lucide-react'
import { TICKS_PER_UNIT, unitsLabel } from 'sno-core/shards'
import { useRepeatable } from '../../hooks/useRepeatable'
import { useWorkshop } from '../../store/useWorkshop'

/** What the plane under the level is called: X and Z by their axis, Y the floor. */
const PLANE_LABEL = ['LEVEL X', 'FLOOR', 'LEVEL Z'] as const

/**
 * The grid floor's LEVEL: one step of the snap per press, held to repeat, as
 * ] and [ do. It stops at the grid's edge, read from the object the level is
 * stepped on (target, not the copy on view: review of parity #35).
 */
export function LevelStack(): JSX.Element {
  const level = useWorkshop((s) => s.level)
  const plane = useWorkshop((s) => s.plane)
  const extentTicks = useWorkshop((s) => (s.target()?.extent ?? 0) * TICKS_PER_UNIT)
  const bind = useRepeatable()
  const w = useWorkshop.getState
  return (
    <div className="ws__level" role="group" aria-label="Grid level">
      <button className="ws__railbtn" {...bind(() => w().setLevel(w().level + w().step()))} disabled={level >= extentTicks} title="Raise the grid floor one step (])" aria-label="Raise the grid floor">
        <ChevronUp size={18} strokeWidth={2.25} aria-hidden />
      </button>
      <span className="ws__level-value" title={`LEVEL ${'XYZ'[plane]}: the height the placing tools work at`}>
        <b>{unitsLabel(level)}</b>
        <span>{PLANE_LABEL[plane]}</span>
      </span>
      <button className="ws__railbtn" {...bind(() => w().setLevel(w().level - w().step()))} disabled={level <= -extentTicks} title="Lower the grid floor one step ([)" aria-label="Lower the grid floor">
        <ChevronDown size={18} strokeWidth={2.25} aria-hidden />
      </button>
    </div>
  )
}

export function Rail(): JSX.Element {
  const canUndo = useWorkshop((s) => s.past.length > 0)
  const canRedo = useWorkshop((s) => s.future.length > 0)
  const w = useWorkshop.getState
  return (
    <nav className="ws__rail" aria-label="History and level">
      <button className="ws__railbtn" disabled={!canUndo} onClick={() => w().undo()} title="Undo (Ctrl+Z)" aria-label="Undo"><Undo2 size={18} strokeWidth={2.25} aria-hidden /></button>
      <button className="ws__railbtn" disabled={!canRedo} onClick={() => w().redo()} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Redo2 size={18} strokeWidth={2.25} aria-hidden /></button>
      <LevelStack />
    </nav>
  )
}
