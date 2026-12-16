/**
 * GridSheet.tsx - GRID: the grid itself. SCALE (how big one grid unit is,
 * saved with the object), DIVISION (the snap) and GRID SIZE (how far the grid
 * reaches each way). The level lives on the rail. ONOSENDAI's GRID sheet
 * (workshop/sheets/GridSheet.tsx), ported 2026-12-15. Tap GRID SIZE's
 * number to type one (ONOSENDAI's ExtentValue).
 *
 * The steppers step the object they change, your stored one while its relay
 * copy is on view, and show and stop at its sizes (review of parity #35).
 */

import { DIVISIONS, MAX_EXTENT, MAX_UNIT, MIN_EXTENT, neededExtent } from 'sno-core/shards'
import { formatCellSize } from 'sno-core/scale'
import { useRef, useState } from 'react'
import { useRepeatable } from '../../hooks/useRepeatable'
import { useWorkshop } from '../../store/useWorkshop'
import { stepDivision } from '../divisions'
import { parseExtent } from '../gridSize'

/**
 * The GRID SIZE number: tap it to type one. Enter or leaving the field sets
 * it, Escape puts it away; past the top holds at the top, and below what the
 * object's points need says so and leaves the grid alone.
 */
function ExtentValue({ extent, minExtent }: { extent: number; minExtent: number }): JSX.Element {
  const [typing, setTyping] = useState<string | null>(null)
  // Escape can be followed by a blur while the field is removed, with the old text in its closure: that must not commit.
  const cancelled = useRef(false)
  const commit = (): void => {
    if (cancelled.current) return
    const r = typing === null ? null : parseExtent(typing, minExtent)
    setTyping(null)
    if (!r) return
    if ('refusal' in r) useWorkshop.setState({ notice: r.refusal })
    else useWorkshop.getState().setExtent(r.extent)
  }
  if (typing === null) {
    return <button type="button" className="workshop__value ws__value-tap" onClick={() => { cancelled.current = false; setTyping(String(extent)) }} aria-label="Type a grid size" title="Tap to type a grid size">{extent}</button>
  }
  return (
    <input
      className="ws__value-input"
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={5}
      autoFocus
      aria-label="Grid size"
      placeholder={String(minExtent)}
      value={typing}
      onChange={(e) => setTyping(e.target.value.replace(/[^\d]/g, ''))}
      // The whole number is selected, so what is typed replaces it (review of #63).
      onFocus={(e) => {
        const f = e.currentTarget
        f.select()
        // iOS Safari can drop a select() made in the focus handler; once more after the frame.
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => f.setSelectionRange?.(0, f.value.length))
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit() }
        // Escape puts the field away and nothing else: the sheet stays open.
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelled.current = true; setTyping(null) }
      }}
    />
  )
}

export function GridBody(): JSX.Element | null {
  const held = useWorkshop((s) => s.target())
  const division = useWorkshop((s) => s.division)
  // Scroll-safe: the sheet scrolls, and a scroll that starts on − or + must not change it.
  const bind = useRepeatable({ scrollSafe: true })
  const w = useWorkshop.getState
  if (!held) return null
  const extent = held?.extent ?? MIN_EXTENT
  const minExtent = Math.max(MIN_EXTENT, neededExtent(held))
  const unit = held.unit ?? 0
  return (
    <>
      <div className="workshop__row">
        <span className="workshop__label">SCALE</span>
        <span className="workshop__value">2^</span>
        <button className="workshop__btn" {...bind(() => w().stepUnit(-1))} disabled={unit <= 0} aria-label="Smaller unit">−</button>
        <span className="workshop__value">{unit}</span>
        <button className="workshop__btn" {...bind(() => w().stepUnit(1))} disabled={unit >= MAX_UNIT} aria-label="Larger unit">+</button>
        <span className="workshop__unit-size" title="How big one grid unit is. It is saved with the object, so anyone who opens it sees it at this size.">one unit = {formatCellSize(unit)}</span>
      </div>
      <div className="workshop__row" role="group" aria-label="Grid division">
        <span className="workshop__label">DIVISION</span>
        <button className="workshop__btn" onClick={() => w().setDivision(stepDivision(division, -1))} disabled={division === DIVISIONS[0]} aria-label="Coarser division" title="Coarser snap">−</button>
        <span className="workshop__value" title={division === 1 ? 'Snap to whole units' : `Snap to 1/${division} of a unit`}>{division === 1 ? '1' : `1/${division}`}</span>
        <button className="workshop__btn" onClick={() => w().setDivision(stepDivision(division, 1))} disabled={division === DIVISIONS[DIVISIONS.length - 1]} aria-label="Finer division" title="Finer snap">+</button>
        <span className="workshop__unit-size" title="Where taps, the box, nudges and the level land. Positions already placed keep their exact spots.">the snap for placing and nudging</span>
      </div>
      <div className="workshop__row">
        <span className="workshop__label">GRID SIZE</span>
        <button className="workshop__btn" {...bind(() => w().stepExtent(-1))} disabled={extent <= minExtent} aria-label="Smaller grid">−</button>
        <ExtentValue extent={extent} minExtent={minExtent} />
        <button className="workshop__btn" {...bind(() => w().stepExtent(1))} disabled={extent >= MAX_EXTENT} aria-label="Larger grid">+</button>
        <span className="workshop__unit-size" title="Saved with the object. Never below what its points need.">units each side of each axis</span>
      </div>
    </>
  )
}
