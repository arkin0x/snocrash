/**
 * Rail.tsx - the workshop's second fixed place, down the left edge under the
 * top bar: UNDO and REDO, then the grid's LEVEL up, its value and the plane
 * it is on, and down, then GROUPS. Never hidden, on every tool. ONOSENDAI's
 * rail (workshop/shell/Rail.tsx), ported 2026-12-15, its GROUPS key
 * 2026-12-16.
 *
 * GROUPS sits here because the rail is the one place in sight in every state
 * the groups need: nothing held, something held (the held bar takes the
 * strip), and with the GROUPS sheet open, which never covers the rail.
 */

import { ChevronDown, ChevronUp, Group, Redo2, Undo2 } from 'lucide-react'
import { TICKS_PER_UNIT, unitsLabel } from 'sno-core/shards'
import { useRepeatable } from '../../hooks/useRepeatable'
import { hiddenIn, useWorkshop } from '../../store/useWorkshop'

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

/**
 * GROUPS: opens and closes the GROUPS sheet (G), lit while it is open. A
 * badge counts the groups hidden on the bench, so they are not forgotten
 * with the sheet shut. The word under it stands over the scene: white. Off
 * in LOOK, which holds nothing and draws every group.
 */
function GroupsKey({ open, onToggle }: { open: boolean; onToggle: () => void }): JSX.Element {
  const look = useWorkshop((s) => s.tool === 'view')
  const hidden = useWorkshop((s) => hiddenIn(s.hiddenGroups, s.current()).length)
  const title = look ? 'GROUPS: pick a tool other than LOOK' : hidden > 0 ? `Groups (G): ${hidden} hidden on the bench` : 'Groups (G)'
  return (
    <div className="ws__railkey">
      <button className={`ws__railbtn ws__railbtn--groups${open ? ' is-on' : ''}`} disabled={look} aria-pressed={open} onClick={onToggle} title={title} aria-label="Groups">
        <Group size={18} strokeWidth={2.25} aria-hidden />
        <span className="ws__railbtn-word">GROUPS</span>
        {hidden > 0 && !look && <i className="ws__badge ws__badge--hidden" aria-hidden>{hidden}</i>}
      </button>
      <span className="ws__rail-label" aria-hidden>GROUPS<kbd className="ws__key ws__rail-kbd">G</kbd></span>
    </div>
  )
}

export function Rail({ groupsOpen = false, onGroups }: { groupsOpen?: boolean; onGroups?: () => void } = {}): JSX.Element {
  const canUndo = useWorkshop((s) => s.past.length > 0)
  const canRedo = useWorkshop((s) => s.future.length > 0)
  const w = useWorkshop.getState
  return (
    <nav className="ws__rail" aria-label="History and level">
      <button className="ws__railbtn" disabled={!canUndo} onClick={() => w().undo()} title="Undo (Ctrl+Z)" aria-label="Undo"><Undo2 size={18} strokeWidth={2.25} aria-hidden /></button>
      <button className="ws__railbtn" disabled={!canRedo} onClick={() => w().redo()} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Redo2 size={18} strokeWidth={2.25} aria-hidden /></button>
      <LevelStack />
      {onGroups && <GroupsKey open={groupsOpen} onToggle={onGroups} />}
    </nav>
  )
}
