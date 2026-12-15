/**
 * MenuSheet.tsx - MENU: your objects. + NEW OBJECT, PASTE and IMPORT over
 * the list, last edited first and filed in folders, each row with DUPLICATE,
 * COPY, its folder and DELETE; then CLEAR THIS SCENE and the explanation.
 * ONOSENDAI's MENU (workshop/sheets/MenuSheet.tsx), ported 2026-12-15.
 * What the object itself is (its name, how it draws, PUBLISH) is OBJECT's.
 */

import { useMemo } from 'react'
import { ClipboardCopy, CopyPlus } from 'lucide-react'
import { IMPORT_FORMATS_LABEL } from 'sno-core/importFile'
import { toPayload, type ShardModel } from 'sno-core/shards'
import { useWorkshop } from '../../store/useWorkshop'
import { Explanation } from '../Explanation'
import { ShardFolders, modelName, modelRef } from '../ShardFolders'

/** The words the workshop's toast shows, the same words twice shown twice (Workshop say). */
type Say = (notice: string) => void

/**
 * Put an object on the clipboard, or say why not (ONOSENDAI 3000d6e). It
 * fills the bench's own clipboard first, so PASTE puts the whole object down
 * in any object here, and that works even where the system clipboard does
 * not. An empty object copies nothing.
 */
export function copyShard(s: ShardModel, say: Say): void {
  const w = useWorkshop.getState()
  if (!w.copyShard(s)) { say(`"${s.name}" is empty. There is nothing to copy yet.`); return }
  const clip = navigator.clipboard
  if (!clip) return
  void clip.writeText(JSON.stringify(toPayload(s))).then(
    () => say(`Copied "${s.name}" to the clipboard. PASTE it here or anywhere.`),
    () => say(`Copied "${s.name}" for PASTE here. The system clipboard refused it.`),
  )
}

interface MenuBodyProps {
  /** The open object's id. */
  currentId: string
  /** Puts MENU away: after an object is opened from the list. */
  onOpen: () => void
  /** IMPORT's file picker, kept mounted by the workshop so a closing sheet cannot drop its answer. */
  onImport: () => void
  importing: boolean
  /** The paste box, open or not and what is typed in it: kept by the workshop, so it survives MENU closing. */
  paste: { open: boolean; text: string }
  setPaste: (p: { open: boolean; text: string }) => void
  say: Say
}

export function MenuBody({ currentId, onOpen, onImport, importing, paste: box, setPaste, say }: MenuBodyProps): JSX.Element {
  const shards = useWorkshop((s) => s.shards)
  const hasContent = useWorkshop((s) => { const c = s.current(); return c !== null && (c.vertices.length > 0 || (c.parts?.length ?? 0) > 0) })
  // Last edited first: updatedAt moves on every edit and never on opening (arkinox, 2026-09-26).
  const byEdited = useMemo(() => [...shards].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)), [shards])
  const w = useWorkshop.getState
  const importText = (text: string): void => {
    const id = w().importText(text)
    if (id) { setPaste({ open: false, text: '' }); say('Pasted as a new object.'); return }
    // The store has already said why. The box stays open holding what arrived,
    // so a paste that failed can be looked at and corrected rather than
    // vanishing: a clipboard read that went wrong used to leave nothing on
    // screen at all, which reads as the button not working.
    setPaste({ open: true, text })
  }
  const paste = async (): Promise<void> => {
    try {
      const text = await navigator.clipboard.readText()
      if (text.trim()) { importText(text); return }
    } catch { /* no permission or no API: fall through to the box */ }
    setPaste({ open: true, text: box.text })
  }
  return (
    <>
      <div className="ws__panel-title">OBJECTS ({shards.length})</div>
      <div className="workshop__list-row">
        <button className="workshop__new" onClick={() => w().create()}>+ NEW OBJECT</button>
        <button className="workshop__btn" onClick={() => void paste()} title="An object copied from here or anywhere">PASTE</button>
        <button className="workshop__btn" disabled={importing} onClick={onImport} title={`A 3D file, fitted to the grid and put down here: ${IMPORT_FORMATS_LABEL}. Or a .json SNO object, or a .zip of objects, each a new object. Or drop one on the workshop.`}>{importing ? 'READING' : 'IMPORT'}</button>
      </div>
      {box.open && (
        <div className="workshop__paste">
          <textarea className="workshop__paste-box" value={box.text} onChange={(e) => setPaste({ open: true, text: e.target.value })} placeholder={'Paste an object here, or a shard copied from ONOSENDAI:\n{"v":2,"name":"...","vertices":[[0,0,0]],"faces":[]}'} aria-label="Object to import" spellCheck={false} />
          <div className="workshop__list-row">
            <button className="workshop__btn" disabled={!box.text.trim()} onClick={() => importText(box.text)}>IMPORT</button>
            <button className="workshop__btn" onClick={() => setPaste({ open: false, text: '' })}>CANCEL</button>
          </div>
        </div>
      )}
      <ul className="workshop__list">
        <ShardFolders items={byEdited} refOf={modelRef} nameOf={modelName} row={(s, f) => (
          <li key={s.id} className={s.id === currentId ? 'is-current' : ''} {...f.drag}>
            <button className="workshop__pick" onClick={() => { w().select(s.id); onOpen() }}>
              <span className="workshop__pick-name">{s.name}</span>
              <span className="workshop__pick-meta">{s.vertices.length} v · {s.faces.length} f{s.parts?.length ? ` · ${s.parts.length} parts` : ''} · {s.mode}</span>
            </button>
            <button className="workshop__mini" title="Duplicate" aria-label={`Duplicate ${s.name}`} onClick={() => w().duplicate(s.id)}><CopyPlus size={13} strokeWidth={2.25} aria-hidden /></button>
            <button className="workshop__mini" title="Copy: PASTE puts it in any object here, and the clipboard takes it anywhere" aria-label={`Copy ${s.name}`} onClick={() => copyShard(s, say)}><ClipboardCopy size={13} strokeWidth={2.25} aria-hidden /></button>
            {f.tool}
            <button className="workshop__mini workshop__mini--danger workshop__mini--x" title="Delete" aria-label={`Delete ${s.name}`} onClick={() => { if (window.confirm(`Delete "${s.name}"? This cannot be undone.`)) w().remove(s.id) }}>×</button>
          </li>
        )} />
      </ul>
      <div className="workshop__row">
        <button className="workshop__btn workshop__btn--danger" disabled={!hasContent} onClick={() => { if (window.confirm('Delete all vertices, faces and placed objects in the scene?')) w().clearShard() }} title="Empty this scene (undoable)">CLEAR THIS SCENE</button>
        <span className="workshop__gap" />
        <Explanation>
          An object is colored points on a grid of whole units, drawn SOLID (faces, colors blending
          across them), POINTS (every point a light) or LINES (one line through the points in the
          order they were made). The tools are along the bottom: LOOK to look at it, STAMP a whole
          shape, SELECT points by tap or by dragging boxes, ADD one point, FACE to pick corners and
          FILL them into a face. The row over the tools is the tool&apos;s own options; while you hold
          something it turns, copies, pastes, colors and deletes it instead, and MORE at its right
          end has the rest: JOINED, CUT, DUPLICATE, FILL, SUBDIVIDE, the move pad, PASTE, COLOR ALL
          and WELD. Your color, last in the dock, opens all 256 colors and the palettes this object
          can be put on. The ball at the top right turns the view on any tool; tap it for the views,
          the grid&apos;s quarter turns and the snap. The arrows on the left set LEVEL, the height the
          placing tools work at. Along the top, OBJECT is this object: its name, how it draws, and
          PUBLISH, which puts it on your relays as one event, for anyone to find; MOTION its loops;
          AVATAR how it is worn; GRID the unit, the division and the grid&apos;s size. IMPORT, at the
          top of this sheet, brings a 3D file ({IMPORT_FORMATS_LABEL}) into this object, or a .json
          SNO object or a zip of them in as new objects; a file dropped on the workshop comes in the
          same way. COPY on an object in the list holds the whole of it for PASTE, in any object, at
          its true size. Keys: 1 LOOK, 2 STAMP, 3 SELECT, 5 ADD, 6 FACE, Q turns a stamp or the
          selection, WASD and RF or the arrows nudge the selection in screen directions, C selects
          what faces join, Del deletes, Enter fills, [ ] change the level, Ctrl+Z undoes, Esc closes
          a sheet, then the view menu, then lets go.
        </Explanation>
      </div>
    </>
  )
}
