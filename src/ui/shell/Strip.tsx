/**
 * Strip.tsx - the workshop's fourth fixed place, over the dock: the tool's
 * own options, its chip first (a tap says what the tool does) and MORE last;
 * or, with anything held and a tool other than LOOK, the held bar's fixed
 * slots (HeldBar). ONOSENDAI's strip (workshop/shell/Strip.tsx, workshop
 * redesign phases 1 and 2), ported 2026-12-15.
 *
 * What this app does not have yet, the strip leaves out rather than greys:
 * STAMP's SNAP and COPY (OBJECT here places a
 * published object by reference, chosen from the feed), SELECT's POINTS,
 * FACES and OBJECTS chip and BOX (a drag in SELECT always draws a box here),
 * and PAINT.
 */

import { useEffect, useState } from 'react'
import { ArrowBigUp, Box, ChevronDown, CircleHelp, Cylinder, Ellipsis, House, Pyramid, RotateCw, Scan, Star, Torus, Triangle, TriangleRight, Undo2, WandSparkles, Waypoints, X, type LucideIcon } from 'lucide-react'
import { FACED, FACING_LABEL, MAX_SIZE, MIN_SIZE, STAMPS, STAMP_HELP, type StampKind } from 'sno-core/stamps'
import { noCallout, useRepeatable } from '../../hooks/useRepeatable'
import { useRoute } from '../../lib/route'
import { useWorkshop, type Tool } from '../../store/useWorkshop'
import { requestView } from '../benchAxes'
import { usePopupEscape } from '../escape'
import { slotOf } from './Dock'
import { HeldBar, useHolding } from './HeldBar'

/** What each tool does, behind the strip's first chip. */
export const TOOL_HELP: Record<Tool, string> = {
  view: 'Look at it. One finger orbits, two pan, pinch zooms. Drag the view ball to orbit on any tool; tap it for the views, or to tip or roll the grid a quarter so the next points go on another plane. Pick a tool to build.',
  stamp: 'Tap the grid to place the shape where the ghost shows. Q turns it. OBJECT stamps a published object, placed by reference: one whole object that follows its author\'s edits.',
  add: 'Tap the grid to place a vertex at the current level.',
  select: 'Tap points, or drag boxes, to gather them. REMOVE makes taps and boxes take points out. The count in the bar lets go. Drag the view ball to turn the view.',
  face: 'Tap corners in order, then the first again or FILL. A tap on a face holds it and its corners. A dark face shows its back: AUTO turns every face outward.',
}

const SHAPE_ICON: Record<StampKind, LucideIcon> = { block: Box, wedge: TriangleRight, pyramid: Pyramid, column: Cylinder, ring: Torus, star: Star, arrow: ArrowBigUp }

/** Choose a published object for OBJECT: the feed, pushed over the bench, which goes back to it once one is picked (Feed choose). */
export function pickFromFeed(): void {
  useWorkshop.getState().setPicking(true)
  useRoute.getState().go({ view: 'feed' })
}

function StampOptions({ tiles, setTiles }: { tiles: boolean; setTiles: (on: boolean) => void }): JSX.Element {
  const stampMode = useWorkshop((s) => s.stampMode)
  const stampObject = useWorkshop((s) => s.stampObject)
  const stampKind = useWorkshop((s) => s.stampKind)
  const stampSize = useWorkshop((s) => s.stampSize)
  const stampFacing = useWorkshop((s) => s.stampFacing)
  const bind = useRepeatable()
  const w = useWorkshop.getState
  const object = stampMode === 'object'
  const Icon = object ? Box : SHAPE_ICON[stampKind]
  return (
    <>
      <button className="ws__stripbtn ws__shapechip is-on" onClick={() => setTiles(!tiles)} aria-haspopup="menu" aria-expanded={tiles} aria-label={`Shape: ${object ? 'OBJECT' : stampKind.toUpperCase()}. Tap for the shapes.`} title="Choose what STAMP places">
        <Icon size={16} strokeWidth={2.25} aria-hidden />
        {!object && <span className="ws__shapechip-name">{stampKind.toUpperCase()}</span>}
        <ChevronDown size={14} strokeWidth={2.25} aria-hidden />
      </button>
      {object
        ? (
          <button className={`ws__slot${stampObject ? ' is-full' : ''}`} onClick={pickFromFeed} title={stampObject ? 'Choose another object from the feed' : 'Choose an object from the feed'}>
            {stampObject
              ? <><span className="ws__slot-name">{stampObject.name}</span><span className="ws__slot-meta">{stampObject.shard.vertices.length} v · {stampObject.shard.faces.length} f · CHANGE</span></>
              : <span className="ws__slot-meta">EMPTY · tap to choose from the feed</span>}
          </button>
        )
        : (
          <div className="ws__strip-group ws__stepper" role="group" aria-label="Size">
            <button className="ws__stripbtn ws__stripbtn--sq" {...bind(() => w().setStampSize(w().stampSize - 1))} disabled={stampSize <= MIN_SIZE} aria-label="Smaller">−</button>
            <span className="ws__stepper-value"><b>{stampSize}</b><span>SIZE</span></span>
            <button className="ws__stripbtn ws__stripbtn--sq" {...bind(() => w().setStampSize(w().stampSize + 1))} disabled={stampSize >= MAX_SIZE} aria-label="Larger">+</button>
          </div>
        )}
      <button className="ws__stripbtn ws__stripbtn--tall" disabled={!object && !FACED[stampKind]} onClick={() => w().turnStamp()} title={`Turn a quarter (Q): facing ${FACING_LABEL[stampFacing]}`} aria-label={`Turn, facing ${FACING_LABEL[stampFacing]}`}>
        <RotateCw size={16} strokeWidth={2.25} aria-hidden /><span>TURN</span><kbd className="ws__key" aria-hidden>Q</kbd>
      </button>
      {tiles && (
        <>
          <div className="benchpaste__away" onPointerDown={() => setTiles(false)} />
          <div className="ws__tiles" role="menu" aria-label="Shapes">
            {STAMPS.map((k) => {
              const I = SHAPE_ICON[k]
              const on = !object && stampKind === k
              return (
                <button key={k} role="menuitemradio" aria-checked={on} className={`ws__tile${on ? ' is-on' : ''}`} title={STAMP_HELP[k]} onClick={() => { w().setStampKind(k); setTiles(false) }}>
                  <I size={22} strokeWidth={1.75} aria-hidden /><span>{k.toUpperCase()}</span>
                </button>
              )
            })}
            {/* A published object, placed by reference (DECK-0003 §1.10): with none chosen yet, the feed opens to choose one. */}
            <button role="menuitemradio" aria-checked={object} className={`ws__tile${object ? ' is-on' : ''}`} title="Stamp a published object, placed by reference: one whole object that follows its author's edits" onClick={() => { w().setStampMode('object'); setTiles(false); if (!w().stampObject) pickFromFeed() }}>
              <Box size={22} strokeWidth={1.75} aria-hidden /><span>OBJECT</span>
            </button>
          </div>
        </>
      )}
    </>
  )
}

/** LOOK's options: the view sent HOME, or the whole object FIT in it (as the view ball's menu has them). */
function LookOptions(): JSX.Element {
  return (
    <>
      <button className="ws__stripbtn ws__stripbtn--tall" onClick={() => requestView({ kind: 'home' })} title="The view the bench opens on" {...noCallout}>
        <House size={16} strokeWidth={2.25} aria-hidden /><span>HOME</span>
      </button>
      <button className="ws__stripbtn ws__stripbtn--tall" onClick={() => requestView({ kind: 'fit' })} title="The whole object in view, from where you look" {...noCallout}>
        <Scan size={16} strokeWidth={2.25} aria-hidden /><span>FIT</span>
      </button>
    </>
  )
}

function SelectOptions(): JSX.Element {
  const invert = useWorkshop((s) => s.invert)
  const counts = useWorkshop((s) => { const c = s.current(); return (c?.vertices.length ?? 0) + (c?.parts?.length ?? 0) })
  const w = useWorkshop.getState
  return (
    <>
      <div className="ws__seg" role="group" aria-label="A tap or a box">
        <button className={`ws__stripbtn${!invert ? ' is-on' : ''}`} aria-pressed={!invert} onClick={() => w().setInvert(false)} title="Taps and boxes add" {...noCallout}>ADD</button>
        <button className={`ws__stripbtn${invert ? ' is-on' : ''}`} aria-pressed={invert} onClick={() => w().setInvert(true)} aria-label="Remove: taps and boxes take out" title="Taps and boxes take out" {...noCallout}>REMOVE</button>
      </div>
      <button className="ws__stripbtn ws__stripbtn--tall ws__strip-all" disabled={counts === 0} onClick={() => selectAll()} title="Every point and every placed object" aria-label="Select everything" {...noCallout}>
        <Waypoints size={16} strokeWidth={2.25} aria-hidden /><span>ALL</span>
      </button>
    </>
  )
}

/** ALL: every point and every placed object of the object on the bench. */
export function selectAll(): void {
  const w = useWorkshop.getState()
  const s = w.current()
  if (!s) return
  w.setSelection([...Array(s.vertices.length).keys()])
  w.setPartSelection([...Array(s.parts?.length ?? 0).keys()])
}

function FaceOptions(): JSX.Element {
  const picks = useWorkshop((s) => s.facePick.length)
  const faces = useWorkshop((s) => s.current()?.faces.length ?? 0)
  const w = useWorkshop.getState
  return (
    <>
      <span className={`ws__corners${picks > 0 ? ' is-on' : ''}`} role="status" aria-label={`${picks} corners picked`}>
        <b>{picks < 3 ? `${picks}/3` : picks}</b><span>CORNERS</span>
      </span>
      <button className="ws__stripbtn ws__stripbtn--tall" disabled={picks < 3} onClick={() => w().fill()} title="Join the picked corners into a face (Enter)" aria-label={`Fill the ${picks} corners`} {...noCallout}>
        <Triangle size={16} strokeWidth={2.25} aria-hidden /><span>FILL</span>
      </button>
      <button className="ws__stripbtn ws__stripbtn--tall" disabled={picks === 0} onClick={() => w().unpickLast()} title="Let the last corner go" aria-label="Back: let the last corner go" {...noCallout}>
        <Undo2 size={16} strokeWidth={2.25} aria-hidden /><span>BACK</span>
      </button>
      <button className="ws__stripbtn ws__stripbtn--tall" disabled={picks === 0} onClick={() => w().clearFacePick()} title="Let every corner go" aria-label="Cancel the face" {...noCallout}>
        <X size={16} strokeWidth={2.25} aria-hidden /><span>CANCEL</span>
      </button>
      <button className="ws__stripbtn ws__stripbtn--tall" disabled={faces === 0} onClick={() => w().autoWind()} title="Every face in the object turned to look outward, by the bench's best guess" aria-label="Turn every face outward" {...noCallout}>
        <WandSparkles size={16} strokeWidth={2.25} aria-hidden /><span>AUTO</span>
      </button>
    </>
  )
}

export function Strip({ onMore, moreBadge }: { onMore: () => void; moreBadge: number }): JSX.Element {
  const tool = useWorkshop((s) => s.tool)
  const holding = useHolding()
  const [help, setHelp] = useState(false)
  const [tiles, setTiles] = useState(false)
  // A new tool, or something held, and the last question's answer goes.
  useEffect(() => { setHelp(false); setTiles(false) }, [tool, holding])
  usePopupEscape(help, () => setHelp(false))
  usePopupEscape(tiles, () => setTiles(false))
  // Not in LOOK, which shows the object as it is: what is held stays held, out of the way until an editing tool.
  if (holding && tool !== 'view') {
    return (
      <div className="ws__strip ws__strip--held">
        <HeldBar onMore={onMore} moreBadge={moreBadge} />
      </div>
    )
  }
  const slot = slotOf(tool)
  const Icon = slot.icon
  return (
    <div className="ws__strip" role="toolbar" aria-label={`${slot.label} options`}>
      <button className={`ws__strip-tool${help ? ' is-on' : ''}`} onClick={() => setHelp((h) => !h)} aria-expanded={help} aria-label={`What ${slot.label} does`} title={`What ${slot.label} does`}>
        <Icon size={16} strokeWidth={2} aria-hidden />
        <span>{slot.label}</span>
        <CircleHelp size={12} strokeWidth={2.25} aria-hidden className="ws__strip-q" />
      </button>
      <div className="ws__strip-opts">
        {tool === 'view' && <LookOptions />}
        {tool === 'stamp' && <StampOptions tiles={tiles} setTiles={setTiles} />}
        {tool === 'select' && <SelectOptions />}
        {tool === 'face' && <FaceOptions />}
      </div>
      <button className="ws__stripbtn ws__stripbtn--tall ws__strip-more" onClick={onMore} title="Everything rarer: PASTE, COLOR ALL, WELD" aria-label="More">
        <Ellipsis size={16} strokeWidth={2.25} aria-hidden /><span>MORE</span>
        {moreBadge > 0 && <i className="ws__badge" aria-hidden>{moreBadge}</i>}
      </button>
      {help && <div className="ws__hint" role="note" onClick={() => setHelp(false)}>{TOOL_HELP[tool]}</div>}
    </div>
  )
}
