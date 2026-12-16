/**
 * ViewBall.tsx - the workshop's third fixed place, top right under the top
 * bar: the compass in a ball. Drag it to orbit the view, on any tool; tap it
 * for the view menu: HOME, the grid's quarter turns and RESET, the snap, and
 * the avatar ghost. ONOSENDAI's view ball (workshop/shell/ViewBall.tsx),
 * ported 2026-12-15; FIT, TOP, FRONT and SIDE with the bench's views,
 * 2026-12-16.
 */

import { DIVISIONS } from 'sno-core/shards'
import { FLOOR } from 'sno-core/stamps'
import { Compass3D } from '../Compass3D'
import { OrbitSphere } from '../OrbitSphere'
import { Field, Switch } from '../Switch'
import { noCallout } from '../../hooks/useRepeatable'
import { useWorkshop } from '../../store/useWorkshop'
import { benchPose, orbitBy, planeAfter, requestView, useBenchView, type ViewKind } from '../benchAxes'
import { stepDivision } from '../divisions'

/** The views the menu asks the bench for (benchAxes ViewKind). */
const VIEWS: Array<{ kind: ViewKind; label: string; title: string }> = [
  { kind: 'home', label: 'HOME', title: 'The view the bench opens on' },
  { kind: 'fit', label: 'FIT', title: 'The whole object in view, from where you look' },
  { kind: 'top', label: 'TOP', title: 'Straight down' },
  { kind: 'front', label: 'FRONT', title: 'Straight on, along Z' },
  { kind: 'side', label: 'SIDE', title: 'From the side, along X' },
]

/**
 * The grid's quarter turns: up and down tip it about the screen's horizontal,
 * left and right roll it about the line of sight (benchAxes planeAfter), so
 * the next points go down on another plane while the object stays put. RESET
 * puts the grid back on the floor and the view back where the bench opens.
 */
function GridPad(): JSX.Element {
  const w = useWorkshop.getState
  // On the click, not the press: the menu may scroll on a short screen, and a scroll that starts on a key must not turn the grid.
  const press = (fn: () => void) => (e: React.MouseEvent): void => { e.stopPropagation(); fn() }
  const turn = (about: 'tip' | 'roll') => (): void => w().setPlane(planeAfter(w().plane, useBenchView.getState().axes, about))
  return (
    <div className="ws__viewmenu-grid" role="group" aria-label="Grid controls">
      <span className="workshop__label">GRID</span>
      <button className="ws__viewmenu-btn ws__viewmenu-btn--sq" {...noCallout} onClick={press(turn('tip'))} aria-label="Tip the grid up">▲</button>
      <button className="ws__viewmenu-btn ws__viewmenu-btn--sq" {...noCallout} onClick={press(turn('tip'))} aria-label="Tip the grid down">▼</button>
      <button className="ws__viewmenu-btn ws__viewmenu-btn--sq" {...noCallout} onClick={press(turn('roll'))} aria-label="Roll the grid left">◀</button>
      <button className="ws__viewmenu-btn ws__viewmenu-btn--sq" {...noCallout} onClick={press(turn('roll'))} aria-label="Roll the grid right">▶</button>
      <button className="ws__viewmenu-btn ws__viewmenu-reset" {...noCallout} onClick={press(() => { w().setPlane(FLOOR); requestView({ kind: 'home' }) })} title="The grid back on the floor, the view back where the bench opens">RESET</button>
    </div>
  )
}

/** The views menu under the ball. A view picked puts it away, so the view is seen. */
function ViewMenu({ onClose }: { onClose: () => void }): JSX.Element {
  const division = useWorkshop((s) => s.division)
  const showAvatar = useWorkshop((s) => s.showAvatar)
  const w = useWorkshop.getState
  return (
    <div className="ws__viewmenu" role="group" aria-label="Views">
      <div className="ws__viewmenu-views" role="group" aria-label="View">
        {VIEWS.map((v) => (
          <button key={v.kind} className="ws__viewmenu-btn" title={v.title} onClick={() => { requestView({ kind: v.kind }); onClose() }}>{v.label}</button>
        ))}
      </div>
      <GridPad />
      <div className="ws__viewmenu-row" role="group" aria-label="Snap">
        <span className="workshop__label">SNAP</span>
        <button className="ws__viewmenu-btn ws__viewmenu-btn--sq" onClick={() => w().setDivision(stepDivision(division, -1))} disabled={division === DIVISIONS[0]} aria-label="Coarser snap" title="Coarser snap">−</button>
        <span className="workshop__value" title={division === 1 ? 'Snap to whole units' : `Snap to 1/${division} of a unit`}>{division === 1 ? '1' : `1/${division}`}</span>
        <button className="ws__viewmenu-btn ws__viewmenu-btn--sq" onClick={() => w().setDivision(stepDivision(division, 1))} disabled={division === DIVISIONS[DIVISIONS.length - 1]} aria-label="Finer snap" title="Finer snap">+</button>
      </div>
      {/* The to-scale person at the grid's center, to judge the object's size against. */}
      <div className="ws__viewmenu-row">
        <Field id="ws-view-ghost" label="avatar ghost">
          <Switch id="ws-view-ghost" className="ui-switch--ok" checked={showAvatar} onCheckedChange={(v) => w().setShowAvatar(v)} />
        </Field>
      </div>
    </div>
  )
}

export function ViewBall({ open, onToggle, onClose }: { open: boolean; onToggle: () => void; onClose: () => void }): JSX.Element {
  return (
    <div className="ws__view">
      <OrbitSphere
        className={`ws__viewball${open ? ' is-on' : ''}`}
        onTurn={orbitBy}
        onTap={onToggle}
        label="VIEW"
        title="Drag to orbit the view; keep dragging past the ball. Tap for views."
        ariaLabel="View ball. Drag to orbit, tap for views."
        aria={{ 'aria-expanded': open, 'aria-haspopup': 'true' }}
      >
        <Compass3D pose={benchPose} />
      </OrbitSphere>
      {open && <ViewMenu onClose={onClose} />}
    </div>
  )
}
