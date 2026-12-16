/**
 * GridSheet.tsx - GRID: the grid itself. SCALE (how big one grid unit is,
 * saved with the object), DIVISION (the snap) and GRID SIZE (how far the grid
 * reaches each way). The level lives on the rail. ONOSENDAI's GRID sheet
 * (workshop/sheets/GridSheet.tsx), ported 2026-12-15; typing a GRID SIZE
 * comes with its own PR.
 *
 * The steppers step the object they change, your stored one while its relay
 * copy is on view, and show and stop at its sizes (review of parity #35).
 */

import { DIVISIONS, MAX_EXTENT, MAX_UNIT, MIN_EXTENT, neededExtent } from 'sno-core/shards'
import { formatCellSize } from 'sno-core/scale'
import { useRepeatable } from '../../hooks/useRepeatable'
import { useWorkshop } from '../../store/useWorkshop'
import { stepDivision } from '../divisions'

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
        <span className="workshop__value">{extent}</span>
        <button className="workshop__btn" {...bind(() => w().stepExtent(1))} disabled={extent >= MAX_EXTENT} aria-label="Larger grid">+</button>
        <span className="workshop__unit-size" title="Saved with the object. Never below what its points need.">units each side of each axis</span>
      </div>
    </>
  )
}
