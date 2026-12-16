/**
 * MoreSheet.tsx - MORE, at the strip's right end: everything rarer than the
 * strip's own options. What you hold (JOINED, CUT, DUPLICATE, FILL,
 * SUBDIVIDE, PIECE, TAKE COLOR, a face's FLIP FACE, FLIP SURFACE and AUTO),
 * the move pad; then the whole object (PASTE, ALL, COLOR ALL, WELD); then
 * REMOVE for SELECT and FACE. ALL is under SELECT only: in FACE it confused
 * what a tap on a face does (arkinox, 2026-10-10). TAKE COLOR needs one vertex
 * or a face, as sampleColor does. ONOSENDAI's MORE (workshop/sheets/MoreSheet.tsx, workshop
 * redesign phase 2), ported 2026-12-15, without what this app has not got
 * yet: the exact place of one point, BOX and PAINT's TAKE COLOR. NEW GROUP
 * came with GROUPS (2026-12-16).
 */

import { ClipboardPaste, Copy, Eraser, FlipVertical2, Globe, Grid2x2Plus, Group, Link, Merge, Pipette, Puzzle, Scissors, Triangle, WandSparkles, Waypoints } from 'lucide-react'
import { noCallout, useRepeatable } from '../../hooks/useRepeatable'
import { stackedSpots } from '../../lib/weld'
import { ticksOf, unitsLabel } from 'sno-core/shards'
import { useWorkshop } from '../../store/useWorkshop'
import { nudgeFor, nudgeLabel, publishedFrame, useBenchView, type NudgeName } from '../benchAxes'
import { useHeldPoints } from '../shell/HeldBar'
import { selectAll } from '../shell/Strip'

/** The pad's six moves, in screen directions, with the keys that do the same. */
const NUDGES: Array<{ cell: string; glyph: string; name: NudgeName; key: string }> = [
  { cell: 'away', glyph: '⊗', name: 'away', key: 'R' },
  { cell: 'up', glyph: '▲', name: 'up', key: 'W' },
  { cell: 'toward', glyph: '⊙', name: 'toward', key: 'F' },
  { cell: 'left', glyph: '◀', name: 'left', key: 'A' },
  { cell: 'down', glyph: '▼', name: 'down', key: 'S' },
  { cell: 'right', glyph: '▶', name: 'right', key: 'D' },
]

/** MOVE: what is held, one step of the snap a press in a screen direction (the sub-label says which axis that is now), held to repeat. */
function MovePad(): JSX.Element {
  const axes = useBenchView((s) => s.axes)
  // Scroll-safe: the sheet scrolls, and a scroll that starts on the pad must not move what is held.
  const bind = useRepeatable({ scrollSafe: true })
  const w = useWorkshop.getState
  const move = (name: NudgeName) => () => { const n = nudgeFor(useBenchView.getState().axes, name); w().moveSelected(n.axis, n.delta * w().moveStep(n.axis)) }
  return (
    <div className="ws__morepad" role="group" aria-label="Move the selected points">
      {NUDGES.map((a) => {
        const sub = nudgeLabel(nudgeFor(axes, a.name))
        return (
          <button key={a.cell} className="ws__morebtn" title={`${a.name} (${a.key}): ${sub}`} aria-label={`Move ${a.name}, ${sub}`} {...bind(move(a.name))}>
            <b>{a.glyph}</b><span>{sub}</span>
          </button>
        )
      })}
    </div>
  )
}

function Key({ icon: Icon, label, title, onClick, disabled, aria, danger }: { icon: typeof Link; label: string; title: string; onClick: () => void; disabled?: boolean; aria?: string; danger?: boolean }): JSX.Element {
  return (
    <button className={`ws__morebtn${danger ? ' ws__morebtn--danger' : ''}`} disabled={disabled} onClick={onClick} title={title} aria-label={aria} {...noCallout}>
      <Icon size={18} strokeWidth={2} aria-hidden /><span>{label}</span>
    </button>
  )
}

/**
 * `onNewGroup`: NEW GROUP made a group (its id), or did not (null): the
 * workshop swaps MORE for GROUPS with the new row on top (sheets/GroupsSheet).
 */
export function MoreBody({ onNewGroup }: { onNewGroup?: (id: string | null) => void } = {}): JSX.Element | null {
  const shard = useWorkshop((s) => s.current())
  const tool = useWorkshop((s) => s.tool)
  const selection = useWorkshop((s) => s.selection)
  const partSel = useWorkshop((s) => s.partSel)
  const faceHeld = useWorkshop((s) => s.selectedFace !== null)
  const clip = useWorkshop((s) => s.clip)
  const invert = useWorkshop((s) => s.invert)
  const points = useHeldPoints()
  const w = useWorkshop.getState
  if (!shard) return null
  const look = tool === 'view'
  const held = !look && (selection.length > 0 || partSel.length > 0 || faceHeld)
  const stacked = stackedSpots(shard)
  const one = selection.length === 1 ? shard.vertices[selection[0]] : null
  const clipWords = clip ? [clip.points.length ? `${clip.points.length} point${clip.points.length === 1 ? '' : 's'}` : '', clip.parts.length ? `${clip.parts.length} object${clip.parts.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ') : ''
  return (
    <>
      {held && (
        <section className="ws__more-sec" aria-label="What you hold">
          <h3 className="ws__more-title">HELD</h3>
          {/* Where one held point is, read only: main's "at" readout, kept here
              where ONOSENDAI's exact PLACE will go (review of #62). */}
          {one && <p className="ws__stats" role="status" aria-label="Selected point">at ({publishedFrame(ticksOf(one)).map(unitsLabel).join(', ')})</p>}
          <div className="ws__more-keys">
            <Key icon={Link} label="JOINED" title="Everything joined by faces to what you hold (C)" aria="Select connected" disabled={selection.length === 0} onClick={() => w().selectConnected()} />
            <Key icon={Scissors} label="CUT" title="Cut what you hold, and its faces, to the clipboard" aria="Cut the selection" disabled={selection.length === 0 && partSel.length === 0} onClick={() => w().cutSelection()} />
            <Key icon={Copy} label="DUPLICATE" title="A copy put down at once, held, ready to move" aria="Duplicate the selection" disabled={selection.length === 0 && partSel.length === 0} onClick={() => w().duplicateSelection()} />
            <Key icon={Group} label="NEW GROUP" title="A new group from what you hold (Ctrl+G)" aria="Make a group from the selection" onClick={() => { const id = w().createGroup(); onNewGroup?.(id) }} />
            <Key icon={Triangle} label="FILL" title="Faces across these points: a flat set becomes one face, a solid set its hull (Enter)" aria="Fill the selection" disabled={points < 3} onClick={() => w().fillSelection()} />
            <Key icon={Grid2x2Plus} label="SUBDIVIDE" title="Cut each fully selected face into four, or a selected edge in two" aria="Subdivide the selection" disabled={points < 2} onClick={() => w().subdivideSelection()} />
            <Key icon={Puzzle} label="PIECE" title="The color in hand onto these points and everything joined to them by faces" aria="Color the connected piece" disabled={selection.length === 0} onClick={() => w().colorConnected(w().color)} />
            <Key icon={Pipette} label="TAKE COLOR" title="Take the color of the point or face you hold" aria="Take the selected color" disabled={!(selection.length === 1 || faceHeld)} onClick={() => w().sampleColor()} />
            {faceHeld && <Key icon={FlipVertical2} label="FLIP FACE" title="This face turned round, its back to the front" onClick={() => w().flipSelectedFace()} />}
            {faceHeld && <Key icon={FlipVertical2} label="FLIP SURFACE" title="This face turned round, and every face joined to it by an edge turned to agree" onClick={() => w().flipSelectedSurface()} />}
            {faceHeld && <Key icon={WandSparkles} label="AUTO" title="Every face in the object turned to look outward, by the bench's best guess" aria="Turn every face outward" onClick={() => w().autoWind()} />}
          </div>
          {(selection.length > 0 || partSel.length > 0) && (
            <>
              <h3 className="ws__more-title">MOVE</h3>
              <MovePad />
            </>
          )}
        </section>
      )}
      <section className="ws__more-sec" aria-label="The whole object">
        <h3 className="ws__more-title">OBJECT</h3>
        <div className="ws__more-keys">
          {clip && (
            <>
              <Key icon={ClipboardPaste} label="PASTE" title="Back on the exact points they were taken from" aria={`Paste the ${clipWords} held`} onClick={() => w().pasteClip('exact')} />
              <Key icon={ClipboardPaste} label="PASTE FLOOR" title="Resting on the plane you are working on, keeping its shape" onClick={() => w().pasteClip('floor')} />
              <Key icon={ClipboardPaste} label="CLEAR CLIPBOARD" title={`Let the ${clipWords} go; PASTE goes with them`} danger onClick={() => w().clearClip()} />
            </>
          )}
          {tool === 'select' && <Key icon={Waypoints} label="ALL" title="Every point and every placed object" aria="Select everything" disabled={shard.vertices.length === 0 && (shard.parts?.length ?? 0) === 0} onClick={selectAll} />}
          <Key icon={Globe} label="COLOR ALL" title="The color in hand onto every vertex in the object" aria="Color everything" disabled={shard.vertices.length === 0} onClick={() => w().colorAll(w().color)} />
          {stacked.spots > 0 && !(look && selection.length >= 2) && (
            <Key icon={Merge} label={`WELD ${stacked.spots}`} title={selection.length >= 2 ? `Fold the selected points that stand on one spot into one (${stacked.points} points share ${stacked.spots} spot${stacked.spots === 1 ? '' : 's'})` : `Fold every point standing on another into one (${stacked.points} points share ${stacked.spots} spot${stacked.spots === 1 ? '' : 's'}); faces that disagree on color keep their own`} aria={selection.length >= 2 ? 'Weld the selected stacked points' : 'Weld every stacked point'} onClick={() => w().weld()} />
          )}
        </div>
      </section>
      {(tool === 'select' || tool === 'face') && (
        <section className="ws__more-sec" aria-label="Taps">
          <h3 className="ws__more-title">{tool === 'face' ? 'FACE' : 'SELECT'}</h3>
          <div className="ws__more-keys">
            <button className={`ws__morebtn${invert ? ' is-on' : ''}`} aria-pressed={invert} onClick={() => w().setInvert(!invert)} aria-label="Remove: taps and boxes take points out" title={tool === 'face' ? 'A tap on a face takes its corners out instead of adding' : 'Taps and boxes take points out instead of adding'} {...noCallout}>
              <Eraser size={18} strokeWidth={2} aria-hidden /><span>REMOVE</span>
            </button>
          </div>
        </section>
      )}
    </>
  )
}
