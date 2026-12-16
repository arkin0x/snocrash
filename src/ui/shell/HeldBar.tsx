/**
 * HeldBar.tsx - the strip while something is held: eight fixed slots, the
 * same in every tool, so a hand learns where each one is. The count (a tap
 * lets go), LEFT, RIGHT, COPY, PASTE, COLOR, DELETE, MORE. ONOSENDAI's held
 * bar (workshop/shell/HeldBar.tsx, workshop redesign phase 2), ported
 * 2026-12-15. This app holds one face at a time, where ONOSENDAI holds many.
 */

import { useEffect, useState } from 'react'
import { ClipboardPaste, Copy, Ellipsis, PaintBucket, RotateCcw, RotateCw, Trash2, X } from 'lucide-react'
import { ticksOf } from 'sno-core/shards'
import { noCallout } from '../../hooks/useRepeatable'
import { useWorkshop } from '../../store/useWorkshop'
import { letGo, usePopupEscape } from '../escape'

/** The count's number, its word under it, and what a screen reader hears. */
export function heldCount(points: number, objects: number, faces: number): { n: number; word: string; label: string } {
  if (faces > 0 && points === 0 && objects === 0) return { n: faces, word: faces === 1 ? 'FACE' : 'FACES', label: `${faces} face${faces === 1 ? '' : 's'} held` }
  const parts = [points ? `${points} point${points === 1 ? '' : 's'}` : '', objects ? `${objects} object${objects === 1 ? '' : 's'}` : '', faces ? `${faces} face${faces === 1 ? '' : 's'}` : ''].filter(Boolean)
  const word = objects && !points ? (objects === 1 ? 'OBJ' : 'OBJS') : points && !objects ? (points === 1 ? 'PT' : 'PTS') : 'HELD'
  return { n: points + objects, word, label: `${parts.join(' and ')} held` }
}

/** Points held, counted by place: two stamps touching at a corner hold one point there, not two. */
export function useHeldPoints(): number {
  const shard = useWorkshop((s) => s.current())
  const selection = useWorkshop((s) => s.selection)
  if (!shard) return 0
  return new Set(selection.map((i) => { const v = shard.vertices[i]; return v ? ticksOf(v).join(',') : '' }).filter(Boolean)).size
}

/** Whether anything is held: points, placed objects, or a face. */
export const useHolding = (): boolean => useWorkshop((s) => s.selection.length > 0 || s.partSel.length > 0 || s.selectedFace !== null)

export function HeldBar({ onMore, moreBadge }: { onMore: () => void; moreBadge: number }): JSX.Element {
  const points = useHeldPoints()
  const objects = useWorkshop((s) => s.partSel.length)
  const face = useWorkshop((s) => s.selectedFace)
  const faceHeld = face !== null
  const clip = useWorkshop((s) => s.clip)
  const canMove = useWorkshop((s) => s.selection.length > 0 || s.partSel.length > 0)
  const canColor = useWorkshop((s) => s.selection.length > 0 || s.selectedFace !== null)
  const [asking, setAsking] = useState<'paste' | 'color' | null>(null)
  useEffect(() => { if (clip === null && asking === 'paste') setAsking(null) }, [clip, asking])
  useEffect(() => { if (!faceHeld && asking === 'color') setAsking(null) }, [faceHeld, asking])
  // Esc puts a question away before it lets go of what is held.
  usePopupEscape(asking !== null, () => setAsking(null))
  const tool = useWorkshop((s) => s.tool)
  // Q and E turn what is held only in SELECT and LOOK (Bench keys); elsewhere they turn the stamp.
  const turnKeys = tool === 'select' || tool === 'view'
  // In FACE with only points held, DELETE would take every face on them, which
  // is not what a face tap meant (the old pad's rule): it greys, and stays put.
  const noDelete = tool === 'face' && !faceHeld
  const w = useWorkshop.getState
  const count = heldCount(faceHeld ? 0 : points, faceHeld ? 0 : objects, faceHeld ? 1 : 0)
  const held = clip ? [clip.points.length ? `${clip.points.length} point${clip.points.length === 1 ? '' : 's'}` : '', clip.parts.length ? `${clip.parts.length} object${clip.parts.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ') : ''
  return (
    <div className="ws__heldbar" role="toolbar" aria-label="What you hold">
      <button className="ws__heldbtn ws__heldbtn--count" onClick={letGo} title="Let go (Esc)" aria-label={`${count.label}. Tap to let go.`} {...noCallout}>
        <b>{count.n} <X size={12} strokeWidth={2.5} aria-hidden /></b>
        <span>{count.word}</span>
      </button>
      <button className="ws__heldbtn" disabled={!canMove} onClick={() => w().rotateSelected(-1)} title="A quarter turn left, in the working plane (Q)" aria-label="Turn left" {...noCallout}>
        <RotateCcw size={18} strokeWidth={2} aria-hidden /><span>LEFT</span>{turnKeys && <kbd className="ws__key" aria-hidden>Q</kbd>}
      </button>
      <button className="ws__heldbtn" disabled={!canMove} onClick={() => w().rotateSelected(1)} title="A quarter turn right (E)" aria-label="Turn right" {...noCallout}>
        <RotateCw size={18} strokeWidth={2} aria-hidden /><span>RIGHT</span>{turnKeys && <kbd className="ws__key" aria-hidden>E</kbd>}
      </button>
      <button className="ws__heldbtn" disabled={!canMove} onClick={() => w().copySelection()} title="Copy what you hold, and its faces; it stays where it is" aria-label="Copy the selection" {...noCallout}>
        <Copy size={18} strokeWidth={2} aria-hidden /><span>COPY</span>
      </button>
      <button className="ws__heldbtn ws__heldbtn--two" disabled={clip === null} onClick={() => setAsking((a) => (a === 'paste' ? null : 'paste'))} title={clip ? `Paste the ${held} held` : 'Nothing copied yet'} aria-label={clip ? `Paste the ${held} held` : 'Paste'} aria-haspopup="menu" aria-expanded={asking === 'paste'} {...noCallout}>
        <ClipboardPaste size={18} strokeWidth={2} aria-hidden /><span>PASTE</span>
      </button>
      <button
        className={`ws__heldbtn${faceHeld ? ' ws__heldbtn--two' : ''}`}
        disabled={!canColor}
        onClick={() => { if (faceHeld) setAsking((a) => (a === 'color' ? null : 'color')); else w().colorSelected(w().color) }}
        title={faceHeld ? 'Color the face: BLEND its corners, or a hard EDGE' : 'The color in hand onto what you hold'}
        aria-label={faceHeld ? 'Color the face' : 'Color the selected points'}
        aria-haspopup={faceHeld ? 'menu' : undefined}
        aria-expanded={faceHeld ? asking === 'color' : undefined}
        {...noCallout}
      >
        <PaintBucket size={18} strokeWidth={2} aria-hidden /><span>COLOR</span>
      </button>
      <button className="ws__heldbtn ws__heldbtn--danger" disabled={noDelete} onClick={() => { if (faceHeld) w().deleteSelectedFace(); else w().deleteSelected() }} title={faceHeld ? 'Remove the face (Del)' : 'Delete what you hold (Del)'} aria-label={faceHeld ? 'Delete the face' : 'Delete selected'} {...noCallout}>
        <Trash2 size={18} strokeWidth={2} aria-hidden /><span>DELETE</span>{!noDelete && <kbd className="ws__key" aria-hidden>DEL</kbd>}
      </button>
      <button className="ws__heldbtn" onClick={onMore} title="Everything rarer: JOINED, CUT, FILL, SUBDIVIDE, the move pad" aria-label="More" {...noCallout}>
        <Ellipsis size={18} strokeWidth={2} aria-hidden /><span>MORE</span>
        {moreBadge > 0 && <i className="ws__badge" aria-hidden>{moreBadge}</i>}
      </button>
      {asking && (
        <>
          {/* Anywhere else puts the question away and does nothing. */}
          <div className="benchpaste__away" onPointerDown={() => setAsking(null)} />
          {asking === 'paste' && clip && (
            <div className="benchpaste ws__ask" role="menu" aria-label="Where to paste">
              <button className="workshop__btn" role="menuitem" title="Back on the exact points they were taken from" onClick={() => { setAsking(null); w().pasteClip('exact') }}>PASTE</button>
              <button className="workshop__btn" role="menuitem" title="Resting on the plane you are working on, keeping its shape" onClick={() => { setAsking(null); w().pasteClip('floor') }}>PASTE FLOOR</button>
              <button className="workshop__btn workshop__btn--danger" role="menuitem" title={`Let the ${held} go; PASTE goes with them`} onClick={() => { setAsking(null); w().clearClip() }}>CLEAR CLIPBOARD</button>
            </div>
          )}
          {asking === 'color' && face !== null && (
            <div className="benchpaste ws__ask ws__ask--color" role="menu" aria-label="How to color the face">
              <button className="workshop__btn" role="menuitem" title="The color onto the face's corners; it blends across the edges they share" onClick={() => { setAsking(null); w().colorSelected(w().color) }}>BLEND</button>
              <button className="workshop__btn" role="menuitem" title="The color onto this face as a hard edge, not blended from its corners" onClick={() => { setAsking(null); w().colorFace(face, w().color) }}>EDGE</button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
