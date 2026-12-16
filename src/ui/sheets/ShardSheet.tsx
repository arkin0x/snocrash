/**
 * ShardSheet.tsx - OBJECT (ONOSENDAI's SHARD): the object on the bench. Its
 * name, then PUBLISH (where it stands with the relays, PUBLISH or PUBLISH
 * AGAIN, RETRACT, EXPORT PLY, its size on the wire), then how it draws (DRAW,
 * OPACITY, POINT SIZE and GLOW) and whether a walker crosses it in ONOSENDAI's
 * WALK. ONOSENDAI's SHARD sheet (workshop/sheets/ShardSheet.tsx), ported
 * 2026-12-15, with this app's PUBLISH and its stepper for OPACITY.
 */

import { useMemo } from 'react'
import { MODES, type ShardMode } from 'sno-core/shards'
import { formatCellSize } from 'sno-core/scale'
import { useRepeatable } from '../../hooks/useRepeatable'
import { opacityPercent, stepOpacity } from '../../lib/opacityStep'
import { STATE_HELP, STATE_LABEL, STATE_TAG, outgoingPayload, publishState, shardFingerprint } from '../../lib/published'
import { fileNameFor, toPly } from '../../lib/ply'
import { CONSTRAINS, CONSTRAIN_TIPS, authoredConstrainOf } from '../../lib/walkConstrain'
import { isPortal } from '../../lib/portal'
import { originIsCorner } from '../../lib/shardOrigin'
import { useNostr } from '../../store/useNostr'
import { useWorkshop } from '../../store/useWorkshop'
import { ConfirmModal } from '../ConfirmModal'
import { GlowRows } from '../GlowRows'
import { Field, Switch } from '../Switch'

/** Hand a text file to the browser: what EXPORT PLY does with an object. */
function saveFile(text: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * RETRACT's question, kept by the workshop: Esc answers it CANCEL there
 * (escape.ts), and the question goes with the object, the view and the sheet
 * it was asked in. It names the object it was asked about: a question left
 * standing must never become one about whatever object is open next (review
 * of parity #36).
 */
export interface RetractAsk { retractAsk: string | null; setRetractAsk: (id: string | null) => void }

export function ShardBody({ retractAsk, setRetractAsk }: RetractAsk): JSX.Element | null {
  const shard = useWorkshop((s) => s.current())
  // What the stats line reads the unit from: your stored object while its
  // relay copy is on view, as GRID's steppers do (review of parity #35).
  const held = useWorkshop((s) => s.target())
  const color = useWorkshop((s) => s.color)
  const signedIn = useNostr((s) => s.signedIn)
  const publishing = useNostr((s) => s.publishing)
  const retracting = useNostr((s) => s.retracting)
  const sending = useNostr((s) => s.sending)
  const ledger = useNostr((s) => s.published)
  const pubkey = useNostr((s) => s.pubkey)
  const bind = useRepeatable({ scrollSafe: true })
  // Each is the whole object written out and measured or hashed, paid only
  // while this sheet is open, the one place that shows them. What goes out
  // under the key that published it, else yours (lib/published.ts outgoingPayload).
  const wireBytes = useMemo(() => (shard ? new TextEncoder().encode(JSON.stringify(outgoingPayload(shard, ledger[shard.id]?.pubkey ?? pubkey))).length : 0), [shard, ledger, pubkey])
  const pubState = useMemo(
    () => publishState(shard ? ledger[shard.id] : undefined, shard ? shardFingerprint(shard, ledger[shard.id]?.pubkey ?? pubkey) : '', pubkey),
    [shard, ledger, pubkey],
  )
  const w = useWorkshop.getState
  if (!shard) return null
  // Something to publish: its own vertices, or objects it places (DECK-0003 §1.9 rule 13).
  const hasContent = shard.vertices.length > 0 || (shard.parts?.length ?? 0) > 0
  const unit = held?.unit ?? 0
  const asking = retractAsk !== null && retractAsk === shard.id
  const publish = (): void => { const mine = w().adopt(); if (mine) void useNostr.getState().publish(mine) }
  return (
    <>
      <input className="workshop__name" value={shard.name} onChange={(e) => w().rename(shard.id, e.target.value)} aria-label="Object name" spellCheck={false} />
      {/* Where its origin lands when it is hidden in Cyberspace (DECK-0003
          §1.21): on a block's corner, on for every new object, as an old one
          says otherwise. Right under the name, as in ONOSENDAI. */}
      <LineUpRow />
      {/* Publishing: what this app does with an object instead of hiding it
          at a place. The key itself lives in the app's menu, so this stays
          about the object: where it stands with the relays, and the ways out. */}
      <div className="workshop__avatar" role="group" aria-label="Publishing">
        <div className="workshop__row">
          <span className="workshop__label">RELAYS</span>
          <span className={`tag ${STATE_TAG[pubState]}`} title={STATE_HELP[pubState]}>{STATE_LABEL[pubState]}</span>
          <span className="workshop__gap" />
        </div>
        <div className="workshop__list-row">
          <button className="workshop__btn workshop__btn--warn" disabled={!hasContent || publishing || retracting || !signedIn} onClick={publish} title={!signedIn ? 'Choose a key in the menu first' : STATE_HELP[pubState]}>{publishing ? 'PUBLISHING' : pubState === 'published' || pubState === 'edited' ? 'PUBLISH AGAIN' : 'PUBLISH'}</button>
          {(pubState === 'published' || pubState === 'edited') && (
            <button
              className="workshop__btn workshop__btn--danger"
              disabled={publishing || retracting || !signedIn}
              onClick={() => setRetractAsk(shard.id)}
              title="Ask your relays to drop the published object (NIP-09). Copies others made stay theirs. The object stays here."
            >{retracting ? 'RETRACTING' : 'RETRACT'}</button>
          )}
          <button className="workshop__btn" disabled={shard.vertices.length === 0} onClick={() => saveFile(toPly(shard), fileNameFor(shard, 'ply'))} title="Save as a PLY, which Blender and MeshLab read">EXPORT PLY</button>
        </div>
        <span className="workshop__work">{wireBytes.toLocaleString('en-US')} BYTES ON THE WIRE · {shard.vertices.length} VERTICES + {shard.faces.length} FACES{shard.parts?.length ? ` + ${shard.parts.length} PLACED` : ''}</span>
      </div>
      {asking && (
        <ConfirmModal
          title={`Retract "${shard.name}"?`}
          body={<>A deletion goes to your relays, naming the object&apos;s address (NIP-09). Relays that honor it drop the object and the feed stops listing it; a relay that does not may keep handing it out. Copies others made, and objects that place this one, stay theirs. The object stays in your workshop, and PUBLISH puts it back.</>}
          confirmLabel="RETRACT"
          busy={retracting}
          // While it is being signed, CANCEL calls it off as the top bar's key does; once it is going out, nothing can.
          onBusyCancel={sending ? undefined : () => useNostr.getState().cancelPublish()}
          onConfirm={() => {
            // Only the object it was asked about, and only while it is the one open.
            if (retractAsk !== shard.id) return
            void useNostr.getState().retract(shard).then(() => setRetractAsk(null))
          }}
          onCancel={() => setRetractAsk(null)}
        />
      )}
      <div className="ws__stats">
        {shard.vertices.length} vertices · {shard.faces.length} faces{shard.parts?.length ? ` · ${shard.parts.length} placed objects` : ''} · unit 2^{unit} = {formatCellSize(unit)}
        {shard.mode !== 'solid' && shard.faces.length > 0 && <> · faces draw in SOLID</>}
        {shard.facecolors && <> · <button className="workshop__link" onClick={() => w().clearFaceColors()} title="Give every face back to its corners, so colors blend across them again">{shard.facecolors.length} face colors, clear</button></>}
      </div>
      <div className="workshop__row">
        <span className="workshop__label">DRAW</span>
        <div className="workshop__modes" role="group" aria-label="Render mode">
          {MODES.map((m: ShardMode) => (
            <button key={m} className={`workshop__mode ${shard.mode === m ? 'is-on' : ''}`} aria-pressed={shard.mode === m} onClick={() => w().setMode(m)}>{m.toUpperCase()}</button>
          ))}
        </div>
      </div>
      {/* How solid the object draws (DECK-0003 §1.11): a stepper in fives, 0
          to 100 with no floor; 100 is solid and writes nothing, and at 0 only
          a glow is left. */}
      <div className="workshop__row" role="group" aria-label="Opacity">
        <span className="workshop__label">OPACITY</span>
        <button className="workshop__btn" {...bind(() => w().setOpacity(stepOpacity(w().current()?.opacity, -1)))} disabled={opacityPercent(shard.opacity) <= 0} aria-label="More see-through" title="More see-through">−</button>
        <span className="workshop__value">{opacityPercent(shard.opacity)}%</span>
        <button className="workshop__btn" {...bind(() => w().setOpacity(stepOpacity(w().current()?.opacity, 1)))} disabled={opacityPercent(shard.opacity) >= 100} aria-label="More solid" title="More solid">+</button>
        <span className="workshop__unit-size" title="Avatars always draw solid. At 0% only a glow shows.">100% is solid</span>
      </div>
      {/* POINT SIZE, GLOW, RADIUS and GLOW STRENGTH (DECK-0003 §1.15 and
          §1.16): always here, greyed unless DRAW is POINTS. */}
      <GlowRows shard={shard} inHand={color} />
      {/* Whether a walker can cross it in ONOSENDAI's WALK (DECK-0003 §1.12).
          A shard that never chose shows OPAQUE, which is what it publishes as. */}
      <div className="workshop__row">
        <span className="workshop__label">CONSTRAIN MOVEMENT IN WALK MODE</span>
        <div className="workshop__modes" role="group" aria-label="Constrain movement in WALK mode">
          {CONSTRAINS.map((c) => (
            <button key={c} className={`workshop__mode ${authoredConstrainOf(shard) === c ? 'is-on' : ''}`} aria-pressed={authoredConstrainOf(shard) === c} title={CONSTRAIN_TIPS[c]} onClick={() => w().setConstrain(c)}>{c.toUpperCase()}</button>
          ))}
        </div>
      </div>
      {/* A window that leads where its placement says (DECK-0003 §1.20):
          frame it by placing it inside another object. */}
      <PortalRow />
    </>
  )
}

/**
 * LINE UP WITH BLOCKS (DECK-0003 §1.21), ONOSENDAI's row: whether the object
 * is drawn from its gibson's low corner, where a block's corner is, or from
 * its centre, as every object was before the field. On for a new object; an
 * existing one shows what it says. Nothing here moves on the bench: an
 * object shown by itself has no gibson.
 */
export function LineUpRow(): JSX.Element {
  const on = useWorkshop((s) => { const c = s.current(); return c ? originIsCorner(c) : true })
  return (
    <div className="workshop__row">
      <Field id="ws-line-up" label="line up with blocks" hint="sits on the block grid">
        <Switch id="ws-line-up" className="ui-switch--ok" checked={on} onCheckedChange={(v) => useWorkshop.getState().setLineUp(v)} />
      </Field>
    </div>
  )
}

/**
 * PORTAL (DECK-0003 §1.20), ONOSENDAI's row: OFF or ON. ON writes
 * `portal: true`: the whole object is a window, drawn as one by readers
 * that support it and never stopping a walker. Where it leads is set where
 * it is placed, never here. This app draws it as the object it is.
 */
export function PortalRow(): JSX.Element {
  const on = useWorkshop((s) => isPortal(s.current()))
  const w = useWorkshop.getState
  return (
    <>
      <div className="workshop__row">
        <span className="workshop__label">PORTAL</span>
        <div className="workshop__modes" role="group" aria-label="Portal">
          <button className={`workshop__mode ${!on ? 'is-on' : ''}`} aria-pressed={!on} title="An ordinary object" onClick={() => w().setPortal(false)}>OFF</button>
          <button className={`workshop__mode ${on ? 'is-on' : ''}`} aria-pressed={on} title="The whole object is a window to where it leads" onClick={() => w().setPortal(true)}>ON</button>
        </div>
      </div>
      {/* Always in place, shown only with ON, so the switch never moves what is under it. */}
      <div className="ws__explain" style={{ visibility: on ? 'visible' : 'hidden' }} aria-hidden={!on}>Window: no floor. Frame it.</div>
    </>
  )
}
