/**
 * useWorkshop.ts — the shards you are building, and the one on the bench.
 *
 * Everything here is local: shards persist in this browser (IndexedDB, or
 * localStorage where that cannot be used: store/workshopStorage.ts) until deployed,
 * and a deployed shard stays here too, so it can be deployed again somewhere
 * else or edited into a new one. The editing model is small and exact: stamp
 * a shape, place a vertex, select a point and nudge it a unit along an axis,
 * color it, tap corners into a face. It fits a thumb.
 *
 * Two rules about points. A vertex you ADD lands on an empty point or selects
 * the one already there, so hand placing never stacks vertices by accident. A
 * stamp brings its own vertices even onto occupied points (stamps.ts says
 * why), so from then on "a point" can be several vertices, and SELECT, the
 * nudge pad, the color and DELETE act on every vertex at every selected point
 * together. What you see is one dot, and it behaves like one dot; a box
 * dragged on the bench, or CONNECTED, selects many at once.
 *
 * Every change to the current shard goes through `edit`, which is also where
 * undo lives: the shard as it was is pushed onto a stack, redo holds what
 * undo popped, and switching shards clears both. Renaming is not an edit.
 */

import { create } from 'zustand'
import {
  DIVISIONS,
  GRID_HALF,
  TICKS_PER_UNIT,
  ticksOf,
  vertexAt,
  type Division,
  MAX_EXTENT,
  MIN_EXTENT,
  neededExtent,
  clampColor,
  clampUnit,
  fromPayload,
  newShard,
  pointKey,
  toPayload,
  uuid,
  validFace,
  validPoint,
  type ShardMode,
  type ShardModel,
  type ShardVertex, type Part, type Ref, cloneVertex, hexToRgb, rgbToHex } from 'sno-core/shards'
import { withOpacity } from '../lib/opacityStep'
import { withAnim } from 'sno-core/anim'
import { drawnFace, withFace, type FaceMode } from 'sno-core/face'
import { withGlow, withPointSize, type Glow } from 'sno-core/glow'
import { GLOW_START } from '../lib/glowRows'
import { stepExtent as nextExtent } from '../ui/gridSize'
import { authoredConstrainOf, chosenConstrainOf, withConstrain, type Constrain } from '../lib/walkConstrain'
import { isPortal, withPortalFlag } from '../lib/portal'
import { bounceOf, springboardOf, withBounce } from '../lib/walkBounce'
import { originIsCorner, withOrigin } from '../lib/shardOrigin'
import { withImportMark, withoutImportMark } from '../lib/importKeep'
import { addPart, quarterTurnPart, removeParts } from 'sno-core/parts'
import { FLOOR, MAX_SIZE, MIN_SIZE, stamp, type Facing, type StampKind, type WorkPlane } from 'sno-core/stamps'
import { BUILT_IN, hexAt, remap, samePalette, snapHex, type Palette } from 'sno-core/snoPalette'
import { newell, triangulate } from 'sno-core/triangulate'
import { flipFace, flipSurface, windAdded, windOutward } from 'sno-core/winding'
import { Vector3 } from 'three'
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js'
import { cornerAverage, weld } from '../lib/weld'
import { subdivide, subdivideNotice } from '../lib/subdivide'
import { addMembers, allHeld, canAdd, canRemove, carryGroups, cleanName, copyName, freeName, groupsOf, heldBy, heldState, hiddenSets, isEmpty, makeGroup, membersHeld, missing, nextName, remapGroups, removeMembers, withAppendedGroup, withGroups, withoutHidden, type Held, type RemapHint, type ShardGroup } from '../lib/shardGroups'
import { withCredit, type Credit } from 'sno-core/feed'
import { heldBox, heldSize, sizeStep } from '../lib/heldSize'
import { useBenchResolved } from './heldSize'
import { useNostr } from './useNostr'
import { attach, initialShards, persist, saveNow as saveStored } from './workshopStorage'

export { hydrateWorkshop, storageMode } from './workshopStorage'

/** VIEW builds nothing: it is the tool you hold to look around. */
export type Tool = 'view' | 'stamp' | 'add' | 'select' | 'face'

const PALETTE_STORAGE = 'onosendai:palette'
/**
 * The model last on the bench, so returning to the workshop returns to it
 * rather than to the first in the list (arkinox, 2026-10-04). Only the id:
 * the model itself is in STORAGE with the rest.
 */
const CURRENT_KEY = 'snocrash:current'
const PALETTES_STORAGE = 'snocrash:palettes'

/**
 * Where a palette this browser knows lives on nostr (DECK-0003 §1.3b).
 *
 * A palette event is a regular event, so it cannot be replaced: correcting one
 * publishes a second event that names the first. That is why this is kept at
 * all. `id` is the newest version, which is what a reference points at, and
 * `genesis` is the first, which is what lets an edit say where the chain
 * started without a reader walking the whole of it.
 */
export interface PublishedPalette {
  id: string
  genesis: string
  /** Where it was seen, for the relay hint in a chain tag and in an nevent. */
  relays: string[]
}

/** A palette with a name somebody gave it. The name is this browser's, not the wire's. */
export interface NamedPalette {
  id: string
  name: string
  colors: Palette
  /** Set once it has been published, or once it came from somebody's event. */
  event?: PublishedPalette
}

function loadPalettes(): NamedPalette[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PALETTES_STORAGE) ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw.filter((p): p is NamedPalette => (
      !!p && typeof p.id === 'string' && typeof p.name === 'string'
      && Array.isArray(p.colors) && p.colors.length >= 2 && p.colors.length <= 256
      && p.colors.every((c: unknown) => Array.isArray(c) && c.length === 3 && c.every((n) => Number.isInteger(n) && n >= 0 && n <= 255))
    // A half-written `event` is dropped rather than carried: every use of it
    // writes an id into a tag, and a tag holding `undefined` would publish an
    // edit chain that points nowhere.
    )).map((p) => (validEvent(p.event) ? p : { id: p.id, name: p.name, colors: p.colors }))
  } catch { return [] }
}

function validEvent(e: PublishedPalette | undefined): boolean {
  return !e || (typeof e.id === 'string' && typeof e.genesis === 'string' && Array.isArray(e.relays))
}

function savePalettes(list: NamedPalette[]): void {
  try { localStorage.setItem(PALETTES_STORAGE, JSON.stringify(list)) } catch { /* quota or private mode */ }
}
const AVATAR_KEY = 'onosendai:workshop-avatar'
const EYE_KEY = 'onosendai:workshop-eye'
const BY_SIZE_KEY = 'onosendai:workshop-by-size'
/** Undo depth per shard. */
const HISTORY = 64
/**
 * The swatches older builds seeded the recent row with, taken from the SNO palette by index
 * rather than written as hex, so every one of them is a colour a shard can
 * actually carry on the wire (lib/snoPalette).
 *
 * 226 is this client's own cyan, 238 pure red, 246 a spring green, 249 amber,
 * 243 violet, 228 the instrument orange, 225 white, 239 pure blue.
 */
export const DEFAULT_PALETTE = [226, 238, 246, 249, 243, 228, 225, 239].map((i) => hexAt(BUILT_IN, i))
/** Swatches the palette keeps before the oldest falls off the end. */
const PALETTE_MAX = 24
const HEX = /^#[0-9a-f]{6}$/

type P3 = [number, number, number]

/**
 * Where a quarter turn pivots. The middle of the points' extent serves when a
 * turn about it keeps every point on the snap grid: that is when the middle's
 * x and z are both on a grid line or both halfway between lines, which is
 * every square footprint, odd or even. Otherwise (a two by three, say) the
 * middle snapped to the grid, and the caller keeps that point for the next
 * turn so the shape cycles home in four instead of walking a step each time.
 */
/**
 * The two axes a turn moves, for a working plane.
 *
 * A quarter turn happens in the plane you are building on, about its normal,
 * which is what the plane number already names (stamps.ts WorkPlane: 1 the
 * floor, 0 facing +X, 2 facing +Z). Taking them in this order, a turn of +1
 * carries +a onto +b and +b onto -a, which is the right-handed quarter turn
 * about the normal and is exactly what the floor has always done: for the
 * floor the pair is (z, x), and +z goes to +x while +x goes to -z.
 */
export function turnAxes(plane: WorkPlane): [0 | 1 | 2, 0 | 1 | 2] {
  return [((plane + 1) % 3) as 0 | 1 | 2, ((plane + 2) % 3) as 0 | 1 | 2]
}

function turnPivotFor(pts: P3[], step: number, axes: [0 | 1 | 2, 0 | 1 | 2] = [2, 0]): [number, number] {
  const [a, b] = axes
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (const p of pts) { minX = Math.min(minX, p[a]); maxX = Math.max(maxX, p[a]); minZ = Math.min(minZ, p[b]); maxZ = Math.max(maxZ, p[b]) }
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2
  const rem = (v: number): number => ((v % step) + step) % step
  const half = step / 2
  if ((rem(cx) === 0 && rem(cz) === 0) || (rem(cx) === half && rem(cz) === half)) return [cx, cz]
  const snap = (v: number): number => Math.round(v / step) * step
  return [snap(cx), snap(cz)]
}

/**
 * Points lifted out of a shard, waiting to go back down.
 *
 * Held in absolute ticks, exactly where they were, so PASTE can put the shape
 * back with its own form intact and only slide it onto the working plane. The
 * faces come too, but only those whose three corners are all in hand: a face
 * with a corner left behind is not a face.
 */
/** Where PASTE puts the held points: back where they came from, or on the working plane. */
export type PastePlace = 'exact' | 'floor'

export interface ClipPoints {
  points: Array<{ at: P3; c: [number, number, number] }>
  faces: Array<[number, number, number]>
  /** Each face's hard color (SEAM), in the order of `faces`, when the shard it came from had them. */
  facecolors?: Array<[number, number, number]>
  /** Placed objects in hand, each with the reference it names rather than an index into refs, so it pastes into any object. */
  parts: Array<Omit<Part, 'ref'> & { ref: Ref }>
  /**
   * The unit of the shard it came from, set only when a whole shard was
   * copied (COPY in MENU). PASTE then keeps its true size in a shard on
   * another unit and grows the grid to hold it; a selection pastes tick for
   * tick, as it always has.
   */
  unit?: number
  /**
   * What PASTE names the group it makes: the shard's name for a whole shard
   * (COPY in MENU), a group's name when exactly that group was copied. Absent:
   * the group is "Paste 1", "Paste 2".
   */
  name?: string
}

/** The selected points, exactly where they are, with the faces wholly among them, and the selected placed objects. */
function clipOf(s: ShardModel, selection: number[], partSel: number[] = []): ClipPoints | null {
  const taken = [...new Set(selection.filter((i) => s.vertices[i]))].sort((a, b) => a - b)
  const placed = [...new Set(partSel.filter((i) => s.parts?.[i]))].sort((a, b) => a - b)
  if (taken.length === 0 && placed.length === 0) return null
  const local = new Map(taken.map((i, k) => [i, k]))
  const kept = s.faces.map((_, i) => i).filter((i) => s.faces[i].every((v) => local.has(v)))
  const seams = s.facecolors && s.facecolors.length === s.faces.length ? s.facecolors : null
  return {
    points: taken.map((i) => ({ at: ticksOf(s.vertices[i]), c: [...s.vertices[i].c] as [number, number, number] })),
    faces: kept.map((i) => s.faces[i].map((v) => local.get(v) as number) as [number, number, number]),
    ...(seams ? { facecolors: kept.map((i) => [...seams[i]] as [number, number, number]) } : {}),
    parts: placed.map((i) => { const q = s.parts![i]; return { ...q, at: [...q.at] as P3, turn: [...q.turn] as [number, number, number], ref: s.refs![q.ref] } }),
  }
}

/**
 * The seams carried through an edit that takes faces away or adds them
 * (ONOSENDAI #501).
 *
 * Seams are all or none and one per face (sno-core shards, DECK-0003 §1.4a):
 * a list left a face short or long is dropped from the wire and from the
 * bench, so one deleted face used to cost every seam on the object, and a
 * later FILL that brought the lengths level again put each face's neighbour's
 * color on it. `from[j]` is the face of `before` that face j of `after` was,
 * or -1 for a face the edit made, which takes the flat average of its
 * corners, as PASTE does.
 *
 * The list goes when no face is left: an empty list is in step with no faces,
 * and the next FILL would grow it into flat seams nobody chose. It goes too
 * when it was already out of step, which an older build's deletes left it:
 * nothing says which face each entry was, every reader already ignores it, so
 * dropping it changes nothing anyone sees.
 */
function seamsFollow(before: ShardModel, after: ShardModel, from: number[]): ShardModel {
  const { facecolors: _held, ...bare } = after
  const own = before.facecolors
  if (!own?.length || own.length !== before.faces.length || after.faces.length === 0) return bare
  return { ...bare, facecolors: from.map((i, j) => (i >= 0 && own[i] ? [...own[i]] as [number, number, number] : cornerAverage(after, after.faces[j]))) }
}

/** Faces 0..n-1 of `after` are `before`'s, in order, and the rest are new: FILL's and FACE's shape. */
const appended = (before: ShardModel, after: ShardModel): number[] => after.faces.map((_, j) => (j < before.faces.length ? j : -1))

/**
 * `model` made yours (REMIX, a first edit of someone's object, a paste): it
 * keeps its carried table (DECK-0003 §1.10) only when you signed the event it
 * came from, as ONOSENDAI's copies do, and never says whose it was read as.
 * A table whose keys are another's pubkey is honored only under that pubkey:
 * kept, it would draw on your bench and be ignored by every reader once you
 * publish it (review of #47); and a paste or a file is signed by nobody.
 */
export function asYours(model: ShardModel, signedByYou: boolean): ShardModel {
  const { author: _author, objects, ...rest } = model
  return signedByYou && objects ? { ...rest, objects } : rest
}

/** This shard's address once this key deploys it, which Bench gives OBJECT and the clipboard gives PASTE: what it must never place. */
export function ownAddress(pubkey: string, id: string | null): string | undefined {
  return id ? `33331:${pubkey}:${id}` : undefined
}

/** The address this object would have if this key published it: an object placing that would place itself. */
function selfAddress(s: ShardModel): string | undefined {
  const pk = useNostr.getState().pubkey
  return pk ? ownAddress(pk, s.id) : undefined
}

/** A position in ticks scaled by 2^k about the origin, rounded half away from zero (so a mirror image stays one), never -0. */
function scaleTicks(p: P3, k: number): P3 {
  if (k === 0) return [...p] as P3
  return p.map((n) => { const r = Math.round(Math.abs(n) * 2 ** k); return n < 0 ? 0 - r : r }) as P3
}

/**
 * An object chosen to stamp with OBJECT: the reference each placement will
 * name, and the object as it was when chosen, which is what the ghost draws.
 */
export interface StampObject {
  ref: Ref
  name: string
  shard: ShardModel
}

/** "1 point" or "7 points", with its faces and placed objects when it has any. */
function countLabel(clip: ClipPoints): string {
  const bits: string[] = []
  if (clip.points.length) bits.push(`${clip.points.length} point${clip.points.length === 1 ? '' : 's'}`)
  if (clip.faces.length) bits.push(`${clip.faces.length} face${clip.faces.length === 1 ? '' : 's'}`)
  if (clip.parts.length) bits.push(`${clip.parts.length} object${clip.parts.length === 1 ? '' : 's'}`)
  return bits.length > 1 ? `${bits.slice(0, -1).join(', ')} and ${bits[bits.length - 1]}` : bits[0] ?? 'nothing'
}

/**
 * Every vertex reachable from a selection, following the two things that join
 * one vertex to another: a face, which joins its three corners, and a shared
 * point, since two stamps that touch keep their own corners so an edge between
 * different colors stays crisp.
 *
 * Union-find rather than a graph walk because the joins arrive in no order and
 * both kinds are the same operation on a set. Returned sorted, so a selection
 * built from it is in the same order as one built by hand.
 */
function connectedTo(s: ShardModel, selection: number[]): number[] {
  const parent = s.vertices.map((_, i) => i)
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i] } return i }
  const join = (a: number, b: number): void => { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb }
  const byPoint = new Map<string, number>()
  s.vertices.forEach((v, i) => { const k = pointKey(ticksOf(v)); const first = byPoint.get(k); if (first === undefined) byPoint.set(k, i); else join(first, i) })
  for (const f of s.faces) { join(f[0], f[1]); join(f[1], f[2]) }
  const roots = new Set(selection.filter((i) => s.vertices[i]).map(find))
  return s.vertices.map((_, i) => i).filter((i) => roots.has(find(i)))
}

export interface WorkshopState {
  shards: ShardModel[]
  /**
   * Why the latest changes are not saved, while they are not: storage is
   * full, or could not be opened. Null when everything is saved.
   */
  storageError: string | null
  /** Write the shard list to storage again; resolves with whether every shard in it has committed. */
  saveNow: () => Promise<boolean>
  currentId: string | null
  /** The workshop overlay is up. */
  open: boolean
  tool: Tool
  /**
   * An object opened from the feed that is not yours yet.
   *
   * It is on the bench and can be looked at, turned, selected and exported,
   * and none of that makes it yours. The first EDIT does: `adopt` copies it
   * into your objects, and the edit lands on the copy. So jumping in and out
   * of the feed leaves nothing behind, and changing anything keeps it. Every
   * change to the object on the bench goes through `edit`, which is what makes
   * one check there enough; `rename` is the one change that does not, and it
   * checks for itself.
   *
   * `own` is whether you published it. A copy of your own object keeps its `d`
   * as its id, so publishing the edit replaces the original in place rather
   * than putting a second object beside it.
   */
  viewing: { shard: ShardModel; d: string; own: boolean; credit?: Credit } | null
  /**
   * The naddr the object on the bench was opened from, or null. Kept through
   * the copy made on the first edit, because it is still that object; cleared
   * by anything that puts a different object on the bench.
   */
  address: string | null
  /**
   * Which object the bench camera is aimed at. It re-aims only when this
   * changes, and it deliberately does not change when an opened object is
   * copied on its first edit: that copy is the same object, and re-aiming at
   * the moment of the first edit is exactly the slide under your thumb that
   * aiming on object change, not on edit, exists to avoid.
   */
  aimKey: string | null
  /**
   * Selected vertex indices. Picking a point (a tap, a box, a face) takes
   * every vertex standing on it then, and the nudge pad, the color and DELETE
   * act on all of them together. Built by tapping points, dragging a box on
   * the bench, or JOINED. Once held, a vertex set is never widened again by
   * what comes to stand on the same spot later: a stack made by a move stays
   * two points until the author picks the spot or WELDs it
   * (settleSelection, arkinox, 2026-10-12).
   */
  selection: number[]
  /** Corners picked so far for the next face, in order. */
  facePick: number[]
  /** The face tapped in FACE mode, an index into the shard's faces, so DELETE can take it. */
  selectedFace: number | null
  /** The swatch row: hexes the author has reached for, all of them palette colours. */
  palette: string[]
  /** Palettes this browser knows, beyond the built-in. Named for people, not for the wire. */
  palettes: NamedPalette[]
  /** The Y the add and stamp tools place on, in ticks: the grid plane moves up and down. */
  level: number
  /** The working grid's normal axis: 1 the floor, 0 facing +X, 2 facing +Z (stamps.ts WorkPlane). */
  plane: WorkPlane
  /** Snap: the grid the placing tools, the marquee and the nudges use is a unit over this. A tool setting, not the shard's. */
  division: Division
  /** The to-scale avatar at the grid's centre, on or off. Kept between visits. */
  showAvatar: boolean
  /** The avatar eye marker (DECK-0003 §1.17, ui/eyeMark.ts), on or off. Off until turned on; kept between visits. */
  showEye: boolean
  /**
   * BY SIZE (owner, 2026-11-23, ONOSENDAI): every move of what is held (the
   * handles, the keys, MORE's pad) steps by its own size on that axis, as
   * drawn, rather than by the snap; a turn goes about its middle. Kept
   * between visits.
   */
  stepBySize: boolean
  /** The color new vertices get, and the color input shows. */
  color: [number, number, number]
  stampKind: StampKind
  stampSize: number
  stampFacing: Facing
  /** The grid point under the pointer, where a tap would land; null off the grid. */
  aim: P3 | null
  /** The current shard as it was before each edit, oldest first. */
  past: ShardModel[]
  /** What undo took away, for redo. */
  future: ShardModel[]
  /** One line about the last action, shown on the bench until the next edit. */
  notice: string | null
  /** Points CUT, COPY or DUPLICATE took a copy of, or a whole shard MENU's COPY did, for PASTE. Outlives the shard they came from. */
  clip: ClipPoints | null
  /** Where the last turn pivoted, kept while the same selection turns again. */
  turnPivot: { key: string; at: [number, number] } | null
  /**
   * Placed objects selected, by index into `parts` (DECK-0003 §1.10). A placed
   * object is one thing: it moves, turns, cuts, copies and deletes whole, with
   * or without points selected beside it; its own vertices are not this
   * object's to edit.
   */
  partSel: number[]
  /** Select one placed object alone, or none. */
  selectPart: (index: number | null) => void
  /** Put one placed object in or out of the selection. */
  togglePart: (index: number) => void
  /** Replace the placed-object selection, as the box does. */
  setPartSelection: (indices: number[]) => void
  /**
   * INVERT (arkinox, 2026-10-10): while on, a tap on a point, a face or a
   * placed object, and a box, take out of the selection and never add. On a
   * phone it is far easier to gather too much with a few boxes and take the
   * extras away than to tap each point exactly. Off again when the tool
   * changes, so a mode nobody can see never follows you to the next tool.
   */
  invert: boolean
  setInvert: (on: boolean) => void
  /** STAMP places a built-in shape, or a published object by reference (DECK-0003 §1.10). */
  stampMode: 'shape' | 'object'
  /** The object OBJECT stamps, chosen in the picker. */
  stampObject: StampObject | null
  /** The feed is open to choose that object: a tap on a tile picks it rather than opening it. */
  picking: boolean
  setPicking: (on: boolean) => void
  setStampMode: (mode: 'shape' | 'object') => void
  setStampObject: (object: StampObject | null) => void
  /**
   * Place the chosen object at `at`, turned by the stamp's facing. `self` is
   * this object's own address if this key published it, so an object is never
   * made to place itself (every reader would draw a loop placeholder).
   */
  placeObject: (at: P3, self?: string) => void

  openWorkshop: (id?: string) => void
  closeWorkshop: () => void
  create: (name?: string) => string
  select: (id: string | null, address?: string | null) => void
  /** Put an object from the feed on the bench without making it yours. See `viewing`. */
  /** `credit` goes on the copy the first edit makes: for someone else's object, theirs, as REMIX gives it (the coordinate and a relay); for your own, the credit it was published with, if any. */
  view: (shard: ShardModel, source: { d: string; own: boolean; address: string; credit?: Credit }) => void
  /** Make the object on the bench yours, if it is not already, and return it. */
  adopt: () => ShardModel | null
  rename: (id: string, name: string) => void
  duplicate: (id: string) => string
  remove: (id: string) => void
  setMode: (mode: ShardMode) => void
  /**
   * How solid the shard draws, a whole percent (DECK-0003 §1.11): 100 is
   * solid and is stored as no opacity at all, the wire's canonical form;
   * anything else is kept between 0 and 99 (no floor: at 0 the object draws
   * nothing of its own and its glow still shows). Undoable like MODE.
   */
  setOpacity: (percent: number) => void
  /**
   * POINT SIZE (DECK-0003 §1.15): ticks across, 0 for no points, or undefined
   * for AUTO, the reader's own size. Written into `extra` through sno-core
   * withPointSize, so a malformed value is never written. With `live`, a
   * slider's drag: every step shows on the bench, and the whole drag is one
   * undo step until `endLive`.
   */
  setPointSize: (ticks: number | undefined, live?: boolean) => void
  /**
   * GLOW (DECK-0003 §1.16): LIGHT or FOG with a radius in ticks and a GLOW
   * STRENGTH in percent, or undefined for OFF. Written through sno-core
   * withGlow. A glow set here is remembered for the session, so OFF and then
   * LIGHT or FOG brings the same radius and strength back. `live` names the
   * slider being dragged (RADIUS or GLOW STRENGTH), so a drag of one never
   * merges into a drag of the other.
   */
  setGlow: (glow: Glow | undefined, live?: 'radius' | 'strength') => void
  /** The end of a slider's drag: the next change is an undo step of its own. */
  endLive: () => void
  /** The radius and strength the GLOW row turns on with: the last ones set this session, else GLOW_START. */
  glowMemory: { radius: number; strength: number }
  /**
   * Whether a walker can cross it in WALK (DECK-0003 §1.12, lib/walkConstrain.ts):
   * off, all of its faces, or only while it draws solid and opaque. Written as
   * the word, OFF included; a shard that never chose already shows and
   * publishes OPAQUE, so pressing OPAQUE there is no edit. Undoable like MODE.
   */
  setConstrain: (c: Constrain) => void
  /** LINE UP WITH BLOCKS (DECK-0003 §1.21): `"origin": "corner"` on, the field taken away off. */
  setLineUp: (on: boolean) => void
  /** PORTAL (DECK-0003 §1.20): `portal: true` on, the field taken away off. */
  setPortal: (on: boolean) => void
  /**
   * FACING (DECK-0003 §1.18, sno-core/face): how the object turns as it moves
   * when worn as an avatar. PATH, the default, writes no field; UPRIGHT writes
   * `"upright"`. Pressing the mode the object already reads as is no edit, so
   * a name a later revision adds rides on untouched until UPRIGHT replaces it.
   * Undoable like MODE.
   */
  setFace: (face: FaceMode) => void
  /**
   * The shard's motions (DECK-0003 §1.14, sno-core/anim), as the MOTION panel
   * (ui/AnimEditor.tsx) writes them: read as a reader reads them and written
   * back canonically, so only what a reader can read is ever stored; none
   * removes the field. One undoable step, like MODE; no step when nothing
   * changes.
   */
  setAnim: (raw: unknown[] | undefined) => void
  setUnit: (unit: number) => void
  /** One step of unit up or down, on the shard an edit lands on (the − and + buttons). */
  stepUnit: (by: 1 | -1) => void
  /** The build grid's half-width for the current shard, never below what its vertices need. */
  setExtent: (extent: number) => void
  /** One step of grid up or down, on the shard an edit lands on (the − and + buttons): ones to 64, then sixteenths of each doubling, to MAX_EXTENT (4,096). */
  stepExtent: (by: 1 | -1) => void
  setTool: (tool: Tool) => void
  setLevel: (level: number) => void
  setPlane: (plane: WorkPlane) => void
  setDivision: (division: Division) => void
  setShowAvatar: (on: boolean) => void
  setShowEye: (on: boolean) => void
  setStepBySize: (on: boolean) => void
  /** One move's step on `axis`, in ticks: the snap, or with BY SIZE on what is held's own size there (lib/heldSize sizeStep). */
  moveStep: (axis: 0 | 1 | 2) => number
  /** One snap step, in ticks. */
  step: () => number
  setColor: (c: [number, number, number]) => void
  setStampKind: (kind: StampKind) => void
  setStampSize: (size: number) => void
  turnStamp: () => void
  setAim: (p: P3 | null) => void
  placeStamp: (at: P3) => void
  addVertex: (p: P3) => void
  /** Select one point only (null clears). Also drops any selected face: a point and a face are never selected together. */
  selectVertex: (index: number | null) => void
  /** Add the point to the selection, or take it out if it is in. */
  toggleVertex: (index: number) => void
  /** Replace the selection; whole points, whatever indices are given. */
  setSelection: (indices: number[]) => void
  /** Grow the selection to every vertex joined to it by faces (and by shared points). */
  selectConnected: () => void
  selectFace: (index: number | null) => void
  deleteSelectedFace: () => void
  /** FLIP FACE: the selected face turned round, its front to its back (DECK-0003 §1.4). */
  flipSelectedFace: () => void
  /** FLIP SURFACE: the selected face turned, and every face joined to it by clean edges turned to agree. */
  flipSelectedSurface: () => void
  /** AUTO: every face of the shard wound outward by the guess (sno-core orient). */
  autoWind: () => void
  /** The colour onto one face as a hard seam, not onto its corners. */
  colorFace: (index: number, c: [number, number, number]) => void
  /** Give every face back to its corners: the object interpolates again. */
  clearFaceColors: () => void
  /** Put a color at the front of the palette (moving it there if it is already in). */
  rememberColor: (hex: string) => void
  forgetColor: (hex: string) => void
  moveSelected: (axis: 0 | 1 | 2, delta: number) => void
  /**
   * Turn the selected points a quarter turn about the vertical, +1 one way
   * and -1 the other, around the middle of their extent snapped to the
   * current DIVISION's grid, so every point stays on that grid.
   */
  rotateSelected: (turns: 1 | -1) => void
  colorSelected: (c: [number, number, number]) => void
  colorAll: (c: [number, number, number]) => void
  /** Keep a palette under a name, and return its id. */
  savePalette: (name: string, colors: Palette, event?: PublishedPalette) => string
  /**
   * Remember where a palette went, so the next publish of it is an edit.
   *
   * Without this an edit would be a second unrelated palette on the network
   * rather than the next link in one chain, and nothing could walk back to
   * what the colours used to be.
   */
  notePalettePublished: (id: string, event: PublishedPalette) => void
  /** The colour onto the selection and everything joined to it by faces. */
  colorConnected: (c: [number, number, number]) => void
  /**
   * The dropper: the color of the one selected point, or of the selected
   * face (its hard color when it has one, else the average of its corners),
   * snapped onto the object's palette,
   * put in hand and at the front of the recent row.
   */
  sampleColor: () => void
  renamePalette: (id: string, name: string) => void
  forgetPalette: (id: string) => void
  /**
   * Put the current shard on another palette, keeping every index.
   * `id` is a saved palette, or null for the built-in.
   */
  usePalette: (id: string | null) => void
  deleteSelected: () => void
  /**
   * Fold points standing on one spot into one: the selection when two or more
   * are selected, else the whole shard. Faces that disagreed on colour keep
   * their own (lib/weld). Never automatic: a paste lands on its original on
   * purpose, to be moved.
   */
  weld: () => void
  /** Take the selected points out of the shard and hold them for PASTE. */
  cutSelection: () => void
  /** Hold a copy of the selected points for PASTE and leave them where they are. */
  copySelection: () => void
  /** Let the held points go; PASTE goes with them. */
  clearClip: () => void
  /** Hold a copy of the selected points and put one down at once: copy and paste in a step. */
  duplicateSelection: () => void
  /**
   * COPY on a shard in MENU: hold the whole of it for PASTE, every point,
   * face, seam and placed object, with its unit. False, holding nothing new,
   * when the shard is empty.
   */
  copyShard: (model: ShardModel) => boolean
  /**
   * Put the held points down, selected and ready to be moved: `exact` where
   * they were taken from, `floor` resting on the working plane. `self` is
   * this shard's own address (ownAddress), so a paste never makes it place
   * itself.
   */
  pasteClip: (where?: PastePlace, self?: string) => void
  /**
   * IMPORT: a shard made from a 3D file (sno-core importFile), put down the
   * way PASTE FLOOR puts a copied shard down: resting on the working plane,
   * selected, and undone in one step. The clipboard is left as it was. In an
   * empty shard it takes the file's name, and a point cloud draws as POINTS.
   * `notice` is the import's one line. False when nothing was put down.
   */
  insertImport: (model: ShardModel, notice: string, self?: string) => boolean
  pickForFace: (index: number) => void
  clearFacePick: () => void
  /** FACE's BACK: the last corner picked let go, the rest kept. */
  unpickLast: () => void
  /** Make faces from the picked corners, in order. */
  fill: () => void
  /** Faces for the selected points at once: a flat set becomes one polygon, a solid set its convex hull. */
  fillSelection: () => void
  /**
   * SUBDIVIDE: every fully selected face cut into four, with the neighbors
   * split to match, or the one selected edge cut in two (lib/subdivide). The
   * corners and the new points stay selected, so a second press cuts again.
   */
  subdivideSelection: () => void
  removeFace: (index: number) => void
  clearShard: () => void
  /**
   * GROUPS (ONOSENDAI's, owner 2026-11-23; lib/shardGroups.ts): named groups
   * of the shard's points, faces and placed objects, kept on the workshop's
   * copy of the shard and never published. Every change to a group is an
   * edit, so UNDO takes it back like any other; every other edit carries the
   * groups across (remapGroups).
   *
   * A new group from what is held, under `name` (else "Group 1", "Group 2").
   * Its id, or null when nothing is held.
   */
  createGroup: (name?: string) => string | null
  /** A group's new name; a blank name changes nothing. */
  renameGroup: (id: string, name: string) => void
  /** The whole group into hand when any of it is not held yet; all of it out of hand when it is all held. A hidden group shows first. */
  toggleGroupSelection: (id: string) => void
  /** What is held, added to the group. */
  addSelectionToGroup: (id: string) => void
  /** What is held, taken out of the group. A group left empty goes (UNDO brings it back). */
  removeSelectionFromGroup: (id: string) => void
  /**
   * Groups hidden on the bench, as `groupKey(shard, group)`: drawn nowhere
   * on the bench and never held, until shown again. The bench's own state for
   * the session, never written to the shard: what is published has every
   * group. VIEW draws them all.
   */
  hiddenGroups: string[]
  /** Hide a group on the bench, or show it again. Hiding lets go of what of it is held. */
  setGroupHidden: (id: string, hidden: boolean) => void
  /** A copy of the group's geometry, put down on the original as a group of its own ("Rock 2"), held and ready to move. The new group's id. */
  duplicateGroup: (id: string) => string | null
  /** The group goes; its geometry stays. */
  deleteGroup: (id: string) => void
  /** The group goes with every point, face and placed object it holds, in one UNDO. The panel asks first. */
  deleteGroupAndGeometry: (id: string) => void
  undo: () => void
  redo: () => void
  /** The current shard in wire form, for the clipboard. */
  exportCurrent: () => string | null
  /** A shard from wire form (the clipboard); the new shard's id, or null if it is not one. */
  importText: (text: string) => string | null
  /**
   * Add a deep copy of a model from elsewhere (a found shard, a feed object)
   * to your Stash; returns its new id. With
   * `credit`, the copy remembers whose object it was made from (REMIX from
   * the Shard Feed), and every copy deployed from it carries the credit tag.
   * With `id`, the copy keeps that id and its name instead of taking new
   * ones: your own published object taken back from the Shard Feed under its
   * `d`, so PUBLISH edits it in place rather than publishing a second copy
   * beside it, as snocrash's adopt does (arkinox, 2026-10-10).
   */
  importShard: (model: ShardModel, credit?: Credit, id?: string) => string
  /**
   * Bulk import's way in (store/useShardImport.ts): the model as a new shard
   * under this name, with no "copy" added, since the import has already
   * decided what a taken name means. Its id, and whether it reached storage,
   * which resolves once it has committed (false when storage is full: the
   * shard is in the workshop for now, and gone on a reload); null when `id`
   * is taken. `from` (replaceShard's too), the import's fingerprint
   * (lib/importKeep.ts importPrint), marks the shard as just made from it, so
   * a later UPDATE can tell your edits from the kit's.
   */
  addShard: (model: ShardModel, name: string, id?: string, from?: string) => { id: string; saved: Promise<boolean> } | null
  /**
   * Bulk import's UPDATE: the shard keeps its id, its name and its credit
   * and takes everything drawn from `model`, so PUBLISH AGAIN sends the new
   * version to the same address and every object placing it follows. On the
   * bench, one UNDO brings the old version back. 'missing' when there is no
   * such shard, 'unsaved' when storage refused it. The list changes at once;
   * the answer comes once the write has committed, or failed. The shard's
   * groups come along where the new geometry still holds them
   * (lib/shardGroups.ts carryGroups); `groups` hears how many came and went.
   */
  replaceShard: (id: string, model: ShardModel, groups?: (n: { kept: number; dropped: number }) => void, from?: string) => Promise<'saved' | 'unsaved' | 'missing'>
  /** Mark a shard as matching the import printed `from`, changing nothing else (an UPDATE that found it UP TO DATE). */
  markImported: (id: string, from: string) => Promise<boolean>
  current: () => ShardModel | null
  /**
   * The shard an edit would land on, without adopting anything: the stored
   * one, or for an object opened from the feed, what adopting it gives (your
   * own copy still in this browser, else the feed's). What a computation for
   * an edit reads its sizes and palette from, where current() is for looking.
   */
  target: () => ShardModel | null
}

/** Whose object a model was made from (REMIX): sno-core's, shared with snocrash. */
export { creditOf } from 'sno-core/feed'

/** A shard from wire form (DECK-0003 §1), as bulk import reads it; null if it is not one. Nothing it carries is trusted (asYours). */
export function shardFromText(text: string, id: string): ShardModel | null {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { return null }
  const read = fromPayload(raw, id)
  return read && asYours(read, false)
}

/**
 * What an import's UPDATE makes of `old` (replaceShard): `old`'s id, name
 * and credit, everything drawn from `given`; the WALK word, bounce with
 * springboard, and a "corner" origin kept from `old` when the file says
 * nothing of them, and the shard's groups as far as the new geometry holds
 * them. Pure: lib/importKeep.ts asks it whether an update would change anything.
 */
export function updatedShard(old: ShardModel, given: ShardModel): { next: ShardModel; kept: number; dropped: number } {
  // An import's UPDATE: nobody signed it, so nothing it carries is trusted.
  const model = asYours(given, false)
  const { credit: _drop, ...drawn } = model as ShardModel & { credit?: unknown }
  const kept = (old as ShardModel & { credit?: unknown }).credit
  const { lastImport: _mark, ...bare } = drawn as ShardModel & { lastImport?: unknown }
  void _drop; void _mark
  const next = {
    ...bare,
    id: old.id,
    name: old.name,
    vertices: model.vertices.map(cloneVertex),
    faces: model.faces.map((f) => [...f] as [number, number, number]),
    updatedAt: Date.now(),
    ...(kept !== undefined ? { credit: kept } : {}),
  } as ShardModel
  // A file that says nothing about WALK keeps the word the bench's author chose (DECK-0003 §1.12). A word in the file wins.
  const chose = chosenConstrainOf(old)
  const walled = chose && !chosenConstrainOf(next) ? withConstrain(next, chose) : next
  // BOUNCE likewise, bounce and springboard as a pair: a valid bounce in the file wins, with the file's own springboard.
  const benchBounce = bounceOf(old)
  const bounced = benchBounce !== 0 && bounceOf(walled) === 0 ? withBounce(walled, benchBounce, springboardOf(old)) : walled
  // The origin likewise (DECK-0003 §1.21): a file without the field never moves where the shard lands.
  const placed = originIsCorner(old) && !originIsCorner(bounced) ? withOrigin(bounced, true) : bounced
  // The groups the new geometry still holds come along; one it cannot find all of goes (lib/shardGroups.ts carryGroups).
  const carried = carryGroups(old, placed)
  return { next: withGroups(placed, carried.groups), kept: carried.groups.length, dropped: carried.dropped }
}

/**
 * Whether two shards are the same object: every field of the model, exactly,
 * whatever their ids, names or edit times. An action whose result is the
 * shard it started from changed nothing (review of parity #33).
 *
 * The model, not the wire: the wire snaps each color to its nearest palette
 * entry, so a color off the palette (a SUBDIVIDE midpoint, a corner average,
 * a v1 literal) painted with that entry read as unchanged and the paint was
 * dropped; the snap also searched the palette per color, hundreds of
 * milliseconds an edit on a big object (review of parity #35). Colors,
 * paletteName and credit count as they are. A field set to undefined is the
 * same as one left out.
 */
export function sameContent(a: ShardModel, b: ShardModel): boolean {
  return sameValue(a, b, SHARD_IDENTITY)
}

/** Fields that say which object and when, not what it is. */
const SHARD_IDENTITY = new Set(['id', 'name', 'updatedAt'])

function sameValue(a: unknown, b: unknown, skip?: Set<string>): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!sameValue(a[i], b[i])) return false
    return true
  }
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>
  for (const k in x) if (!skip?.has(k) && !sameValue(x[k], y[k])) return false
  for (const k in y) if (!skip?.has(k) && !(k in x) && y[k] !== undefined) return false
  return true
}

/**
 * The object edited most recently: the one at the top of the workshop's list.
 *
 * The stored list is in the order objects were made, so its first entry is the
 * oldest, and opening that on every fresh load kept bringing back the same old
 * object (arkinox, 2026-09-27).
 */

export function newestId(shards: ShardModel[]): string | null {
  let best: ShardModel | null = null
  for (const s of shards) if (!best || (s.updatedAt ?? 0) > (best.updatedAt ?? 0)) best = s
  return best?.id ?? null
}

/** The model last on the bench, when it is still one of yours. */
export function lastOnBench(shards: ShardModel[]): string | null {
  try {
    const id = localStorage.getItem(CURRENT_KEY)
    return id && shards.some((s) => s.id === id) ? id : null
  } catch { return null }
}

/**
 * Keep the list: only the shards that changed are written, through
 * store/workshopStorage.ts, which says on the store (`storageError`) when a
 * write fails. Whoever needs to know it landed awaits saveNow().
 */
function save(shards: ShardModel[]): void {
  persist(shards)
}

/**
 * The recent row without the starter swatches nobody picked.
 *
 * The row is colors you have reached for, so it starts empty (arkinox,
 * 2026-09-27). Older builds seeded it with DEFAULT_PALETTE, and a remembered
 * color goes to the front, so the seeds never picked are still at the tail in
 * their seeded order: that run comes off, and anything picked stays.
 */
export function unseeded(list: string[]): string[] {
  let end = list.length
  let next = DEFAULT_PALETTE.length
  while (end > 0) {
    const k = DEFAULT_PALETTE.indexOf(list[end - 1])
    if (k < 0 || k >= next) break
    next = k
    end--
  }
  return list.slice(0, end)
}

function loadPalette(): string[] {
  try {
    const raw = localStorage.getItem(PALETTE_STORAGE)
    const list: unknown = raw ? JSON.parse(raw) : null
    return Array.isArray(list) && list.every((h) => typeof h === 'string' && HEX.test(h)) ? unseeded(list) : []
  } catch { return [] }
}

function loadBySize(): boolean {
  try { return localStorage.getItem(BY_SIZE_KEY) === '1' } catch { return false }
}

function loadShowAvatar(): boolean {
  try { return localStorage.getItem(AVATAR_KEY) !== '0' } catch { return true }
}

/** Off unless turned on: most objects are walls and chairs, not avatars. */
function loadShowEye(): boolean {
  try { return localStorage.getItem(EYE_KEY) === '1' } catch { return false }
}

function savePalette(palette: string[]): void {
  try { localStorage.setItem(PALETTE_STORAGE, JSON.stringify(palette)) } catch { /* quota or private mode */ }
}

/**
 * The selection after a tap or a box: `inside` added to `base`, or taken out
 * of it under INVERT. Sorted and deduped, so a selection built by five little
 * boxes reads the same as one built by hand. Pure, and the same arithmetic for
 * points and for placed objects (arkinox, 2026-10-10, decision A: boxes add,
 * and INVERT makes taps and boxes take away).
 */
export function nextSelection(base: number[], inside: number[], invert: boolean): number[] {
  if (invert) {
    const gone = new Set(inside)
    return [...new Set(base.filter((i) => !gone.has(i)))].sort((a, b) => a - b)
  }
  return [...new Set([...base, ...inside])].sort((a, b) => a - b)
}

/**
 * The selection `indices` asks for, given what is `held` now. A vertex that
 * is new to the selection brings every vertex standing on its point, as a tap
 * does; a vertex already held is kept exactly as it is and never widened.
 *
 * Picking is the one moment a spot's stack is taken whole. Before
 * (arkinox, 2026-10-12) every write widened all of it again, so a rectangle
 * moved down onto a cube's corners took those corners the next time anything
 * rewrote the selection (a box growing, a two-finger pan putting the box
 * back), and the next nudge tore them off the cube. Points that came to share
 * a spot by a move stay apart until the author picks that spot or WELDs.
 * Pure: sorted, deduped, and only real vertices.
 */
export function settleSelection(s: Pick<ShardModel, 'vertices'>, held: readonly number[], indices: readonly number[]): number[] {
  const had = new Set(held)
  const out = new Set<number>()
  for (const i of indices) {
    if (!s.vertices[i]) continue
    if (had.has(i)) out.add(i)
    else for (const j of group(s, i)) out.add(j)
  }
  return [...out].sort((a, b) => a - b)
}

/**
 * The selection after a tap on the point vertex `index` stands on. Anything
 * of that point in hand: what is in hand there comes out. Nothing in hand:
 * the whole point goes in. Under INVERT a tap only takes out. A spot is lit
 * when any vertex on it is held, so a tap on a lit spot lets go; it used to
 * ask only about `index`, which the bench sends as the first vertex on the
 * spot, and a lit spot whose held vertex came later took the rest of the
 * stack instead (arkinox, 2026-10-12). Pure.
 */
export function tapSelection(s: Pick<ShardModel, 'vertices'>, held: readonly number[], index: number, invert: boolean): number[] {
  const g = group(s, index)
  const release = invert || g.some((i) => held.includes(i))
  return nextSelection([...held], g, release)
}

/** Every vertex on the same point as vertex `index`, itself included. */
function group(s: Pick<ShardModel, 'vertices'>, index: number): number[] {
  const v = s.vertices[index]
  if (!v) return []
  const key = pointKey(ticksOf(v))
  const out: number[] = []
  s.vertices.forEach((o, i) => { if (pointKey(ticksOf(o)) === key) out.push(i) })
  return out
}

/** A hidden group's key in `hiddenGroups`: the shard and the group, so a group hidden in one shard never hides its namesake in a duplicate. */
export const groupKey = (shardId: string, groupId: string): string => `${shardId}/${groupId}`

/** The groups of `s` hidden on the bench. */
export function hiddenIn(hidden: readonly string[], s: ShardModel | null): ShardGroup[] {
  if (!s || hidden.length === 0) return []
  const keys = new Set(hidden)
  return groupsOf(s).filter((g) => keys.has(groupKey(s.id, g.id)))
}

/**
 * What is in hand, as GROUPS reads it (lib/shardGroups Held): the points, the
 * placed objects, and FACE's tapped face. ONOSENDAI holds many faces
 * (`selectedFaces`); this app remembers only the last face tapped, while
 * every tapped face's corners stay held. So the face counts as held only when
 * what is held is exactly its corners; otherwise a group takes the points,
 * and a second face tapped, or a group held before the tap, is not lost
 * (review of #65).
 */
export function heldOf(st: { selection: number[]; partSel: number[]; selectedFace: number | null; current?: () => ShardModel | null }, s: Pick<ShardModel, 'vertices' | 'faces'> | null | undefined = st.current?.()): Held {
  const f = st.selectedFace
  const corners = f !== null && s?.faces[f] ? new Set(s.faces[f].flatMap((v) => group(s, v))) : null
  const faceOnly = !!corners && st.selection.every((i) => corners.has(i))
  return { selection: st.selection, partSel: st.partSel, selectedFaces: faceOnly && f !== null ? [f] : [] }
}

/**
 * A face as the three points it spans, order-free. By points, not vertex
 * indices: two vertices can stand on one spot (a copy, a stamp's own
 * corners), and FILL takes any vertex on a picked point, so by index the
 * same face picked through a twin vertex looked new and landed on top of
 * the old one, where the two fight to be seen.
 */
const faceKey = (s: Pick<ShardModel, 'vertices'>, f: [number, number, number]): string =>
  f.map((i) => (s.vertices[i] ? pointKey(ticksOf(s.vertices[i])) : `#${i}`)).sort().join('|')

type Tri = [number, number, number]
type Tris = Tri[] & { hull?: boolean }

/**
 * Faces for a set of points with no order given. Flat (all on one plane): the
 * points are walked around their centre and the polygon triangulated. Not
 * flat: their convex hull, every triangle outward. Null when they lie on a
 * line. Indices are into `pts`.
 */
function facesFor(pts: P3[]): Tris | null {
  const c: P3 = [0, 0, 0]
  for (const p of pts) for (let a = 0; a < 3; a++) c[a] += p[a] / pts.length
  const n = newell(pts)
  const len = Math.hypot(n[0], n[1], n[2])
  // Distance of every point from the best plane through them.
  const flat = len > 1e-9 && pts.every((p) => Math.abs(((p[0] - c[0]) * n[0] + (p[1] - c[1]) * n[1] + (p[2] - c[2]) * n[2]) / len) < 1e-6)
  if (flat) {
    const u: P3 = Math.abs(n[0]) < 0.9 * len ? [0, n[2], -n[1]] : [n[2], 0, -n[0]]
    const ul = Math.hypot(u[0], u[1], u[2]); u[0] /= ul; u[1] /= ul; u[2] /= ul
    const v: P3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
    const vl = Math.hypot(v[0], v[1], v[2]); v[0] /= vl; v[1] /= vl; v[2] /= vl
    const angle = (p: P3): number => Math.atan2((p[0] - c[0]) * v[0] + (p[1] - c[1]) * v[1] + (p[2] - c[2]) * v[2], (p[0] - c[0]) * u[0] + (p[1] - c[1]) * u[1] + (p[2] - c[2]) * u[2])
    const order = pts.map((p, i) => ({ i, a: angle(p) })).sort((x, y) => x.a - y.a).map((x) => x.i)
    const tris = triangulate(order.map((i) => pts[i]))
    if (!tris) return null
    return tris.map((t) => [order[t[0]], order[t[1]], order[t[2]]] as Tri)
  }
  const hull = new ConvexHull().setFromPoints(pts.map((p) => new Vector3(p[0], p[1], p[2])))
  const at = new Map(pts.map((p, i) => [pointKey(p), i]))
  const out: Tris = []
  for (const face of hull.faces) {
    const corners: number[] = []
    let e = face.edge
    do { corners.push(at.get(pointKey([e.head().point.x, e.head().point.y, e.head().point.z] as P3)) as number); e = e.next } while (e !== face.edge)
    if (corners.length === 3 && corners.every((i) => i !== undefined)) out.push([corners[0], corners[1], corners[2]])
  }
  if (out.length === 0) return null
  out.hull = true
  return out
}

/** A GRID SIZE step this soon after the last one joins its undo step: a held button repeats well inside it. */
const EXTENT_RUN_GAP_MS = 1000

export const useWorkshop = create<WorkshopState>((set, get) => {
  /**
   * The last change of GRID SIZE (extentTo): the shard as it left it, how
   * long the undo history was then, and when. A step joins it only while all
   * three still hold, so a reopened workshop, another shard, an undo, any
   * other edit or a press after a pause starts a step of its own. Ported from
   * ONOSENDAI (review of its #555): holding + from 64 to 4,096 is 96 steps,
   * more than HISTORY, and one undo entry each would wipe the whole history.
   */
  let extentRun: { shard: ShardModel; past: number; at: number } | null = null

  /**
   * Apply an edit to the current shard, remember what it was, stamp it, persist.
   *
   * No size check here or anywhere: the format sets no ceiling on vertices or
   * faces (DECK-0003 §1.8, 2026-09-24), and the event's size is the relay's
   * concern. For one day there was one, after a floor pasted to 516 vertices
   * was refused by every reader; the answer was to drop the limit, not to
   * enforce it earlier.
   */
  // The slider being dragged (POINT SIZE, RADIUS, GLOW STRENGTH), whose first
  // step made the undo entry the rest of the drag shares.
  let live: string | null = null

  const edit = (fn: (s: ShardModel) => ShardModel | null, notice: string | null = null, liveKey: string | null = null, opts: { hint?: RemapHint; ownGroups?: boolean } = {}): boolean => {
    const joining = liveKey !== null && live === liveKey
    live = liveKey
    // An object opened from the feed becomes yours on its first change, and
    // only on a change: the edit is tried on the feed's copy first, and a
    // refusal or a no-op leaves it un-adopted, so jumping in and out of the
    // feed leaves nothing behind (review of parity #33).
    const viewing = get().viewing
    if (viewing) {
      const tried = fn(viewing.shard)
      // A refusal, or a result that is the shard it started from (the lit
      // mode button pressed again, AUTO on faces already outward, a color
      // already there), changes nothing and adopts nothing.
      if (!tried || sameContent(tried, viewing.shard)) return false
      get().adopt()
    }
    const { shards, currentId, past } = get()
    const i = shards.findIndex((s) => s.id === currentId)
    if (i < 0) return false
    const made = fn(shards[i])
    if (!made) return false
    // The groups follow the geometry (lib/shardGroups.ts): carried across
    // whatever the edit did, unless the edit is one that sets them itself
    // (a group's own change, PASTE's new group).
    const had = groupsOf(shards[i])
    const next = opts.ownGroups || (had.length === 0 && groupsOf(made).length === 0) ? made : withGroups(made, remapGroups(shards[i], made, had, opts.hint))
    // A no-op on the stored shard is not a step: no undo entry, no save. The
    // feed's copy can differ from your stored one (an unpublished local
    // edit), so the check above does not settle it (review of parity #33).
    if (sameContent(next, shards[i])) return false
    // Backstop (review of parity #33, 2026-10-15): an edit may change a shard
    // but never turn it into another one. A result built from the feed's copy
    // of an object rather than the stored one carries the feed's id, and
    // storing it put the shard under an id the bench no longer pointed at:
    // the bench went empty, or a local edit was overwritten with the relay's
    // version. Refuse it and keep the stored shard; loudly in development.
    if (next.id !== shards[i].id) {
      const why = `edit refused: the result is shard ${next.id}, the stored one is ${shards[i].id}`
      if (import.meta.env.DEV) throw new Error(why)
      console.error(why)
      return false
    }
    const list = shards.slice()
    list[i] = { ...next, updatedAt: Date.now() }
    const partSel = get().partSel.filter((k) => k < (next.parts?.length ?? 0))
    set({ shards: list, past: joining && past.length ? past : [...past.slice(-(HISTORY - 1)), shards[i]], future: [], notice, turnPivot: null, partSel })
    save(list)
    return true
  }

  /**
   * The shard an action that computes before `edit` is computed on.
   *
   * While an object from the feed is open, `current()` is the feed's copy:
   * right for looking, wrong for building on, since its id is the feed's.
   * Results built on it and stored lost local edits and emptied the bench
   * (review of parity #33). So an action works itself out on the object on
   * the bench without adopting it, and only when it will change something
   * adopts it and works it out again on the stored shard. `plan` returns
   * null for a refusal or a no-op (setting its own notice), so a refused
   * action on an object opened from the feed leaves nothing behind in your
   * objects. The second run matters for your own object with an unpublished
   * local edit, where the stored shard is not the relay's copy on view.
   */
  const onLive = <R,>(plan: (s: ShardModel) => R | null, changed?: (s: ShardModel, r: R) => boolean): { s: ShardModel; r: R } | null => {
    const peek = get().current()
    if (!peek) return null
    const first = plan(peek)
    // `changed` says whether a plan that went through changes anything (a
    // turn of one point does not); an unchanged plan adopts nothing.
    if (first === null || (changed && !changed(peek, first))) return null
    if (!get().viewing) return { s: peek, r: first }
    const s = get().adopt()
    if (!s) return null
    // Worked out again on the stored shard, and asked again whether it
    // changes anything: that shard can differ from the copy on view.
    const r = plan(s)
    return r === null || (changed && !changed(s, r)) ? null : { s, r }
  }

  /**
   * A shard's own address, for the self-placement check. The feed's copy of
   * your own object is stored under its `d` once adopted, so that is its
   * address; anyone else's object becomes a new object of yours, which
   * nothing places yet.
   */
  const selfOf = (s: ShardModel): string | undefined => {
    const v = get().viewing
    if (v && v.shard === s) {
      const pk = useNostr.getState().pubkey
      return v.own && pk ? ownAddress(pk, v.d) : undefined
    }
    return selfAddress(s)
  }

  /**
   * The grid's half-width set from the stored shard inside the edit (`to`
   * reads it), never below what its vertices need, so a no-op adopts
   * nothing; the level is pulled back inside the new edge.
   */
  const extentTo = (to: (cur: ShardModel) => number): void => {
    const fit = (cur: ShardModel): number => Math.max(Math.max(MIN_EXTENT, neededExtent(cur)), Math.min(MAX_EXTENT, Math.round(to(cur))))
    // One held button is one undo step (extentRun). Any other edit leaves the
    // shard a different object, an undo shortens the history, and opening
    // the workshop clears it, so each of those starts a new step.
    const now = Date.now()
    const run = extentRun
    const s = get().current()
    if (s && run && !get().viewing && run.shard === s && run.past === get().past.length && run.past > 0 && now - run.at < EXTENT_RUN_GAP_MS) {
      const next = fit(s)
      if (next === s.extent) return
      const list = get().shards.map((x) => (x === s ? { ...x, extent: next, updatedAt: Date.now() } : x))
      set({ shards: list, future: [] })
      save(list)
    } else {
      // While an object's relay copy is on view, the size is worked out on
      // the object it will change (target(): your stored one, if you have
      // it), not on the copy: the two can differ in size and in the room
      // their points need, and the copy's answer left a typed size or the
      // last step dropped without a word (review of #63). Adopted first, so
      // the edit below lands on that object.
      if (get().viewing) {
        const t = get().target()
        if (!t || fit(t) === t.extent) return
        if (!get().adopt()) return
      }
      if (!edit((cur) => { const e = fit(cur); return e === cur.extent ? null : { ...cur, extent: e } })) return
    }
    const after = get().current()
    extentRun = after ? { shard: after, past: get().past.length, at: now } : null
    const e = after?.extent ?? GRID_HALF
    set({ level: Math.max(-e * TICKS_PER_UNIT, Math.min(e * TICKS_PER_UNIT, get().level)) })
  }

  /** Faces show only in SOLID: a shard's first faces switch it there. */
  const solidIfFirstFaces = (before: ShardModel, after: ShardModel): { mode: ShardMode; notice: string | null } =>
    before.faces.length === 0 && after.faces.length > 0 && before.mode !== 'solid'
      ? { mode: 'solid', notice: 'Switched to SOLID so the faces show. POINTS and LINES are one tap away.' }
      : { mode: after.mode, notice: null }

  /**
   * Points put down in the current shard, selected and ready to be moved, in
   * one undoable step: PASTE's path, and IMPORT's. `exact` puts them where
   * they were taken from, `floor` rests them on the working plane. `as` is
   * IMPORT's: its own line, the name an empty shard takes, and `fitted`, a
   * whole shard already fitted to the target's own unit.
   */
  /** What selecting a group holds, as members. */
  const heldMembers = (s: ShardModel, g: ShardGroup): { vertices: number[]; faces: number[]; parts: number[] } => {
    const h = heldBy(s, g)
    return { vertices: h.selection, faces: [], parts: h.partSel }
  }

  /** A clip of exactly one group's members carries that group's name, so its paste is "Rock 2" rather than "Paste 3". */
  const namedClip = (s: ShardModel, clip: ClipPoints | null): ClipPoints | null => {
    if (!clip) return null
    const held = heldOf(get())
    const g = groupsOf(s).find((x) => heldState(s, x, held) === 'all' && missing(heldMembers(s, x), membersHeld({ ...held, selectedFaces: [] })) === 0)
    return g ? { ...clip, name: g.name } : clip
  }

  const putDown = (clip: ClipPoints, where: PastePlace, self?: string, as?: { notice: string; name?: string; fitted?: boolean }): boolean => {
    const { plane, level } = get()
    if (clip.points.length === 0 && clip.parts.length === 0) return false
    // Every refusal is decided on the object on the bench before anything
    // is adopted (onLive), and the landing is worked out again on the
    // stored shard once it is.
    const got = onLive((s) => {
      // A copy of a shard that places this one would make it place itself;
      // placeObject refuses the same thing in the same words.
      const own = self ?? selfOf(s)
      if (own && clip.parts.some((q) => q.ref[1] === own)) { set({ notice: 'An object cannot place itself.' }); return null }
      // A whole shard keeps its true size. Its ticks are its own unit's, so in
      // a shard on another unit they scale about the origin by the difference,
      // and an empty shard, whose unit measures nothing yet, takes the copied
      // one's instead. A placed object's own size is its unit plus its step
      // whatever places it (sno-core partMatrix), so only where it stands moves.
      // IMPORT's clip is fitted to the target's own grid, so its unit is the
      // unit of the shard it lands in, read here, on that shard: the bench's
      // copy can be the relay's while yours has an unpublished unit change.
      const clipUnit = as?.fitted ? s.unit : clip.unit
      const whole = clipUnit !== undefined
      const empty = s.vertices.length === 0 && !s.parts?.length
      const unit = whole && empty ? clipUnit! : s.unit
      const k = whole ? clipUnit! - unit : 0
      const points = clip.points.map((q) => ({ at: scaleTicks(q.at, k), c: q.c }))
      const parts = clip.parts.map((q) => ({ ...q, at: scaleTicks(q.at, k) }))
      // Where they came from, to the tick, which is what a copy is for: the
      // shape returns to the place you took it from and the nudges carry it
      // off from there. FLOOR is the other answer: the same shape, slid along
      // the working plane's normal until its lowest point rests on the level
      // the grid is at. Neither one flattens anything.
      let low = Infinity
      for (const q of [...points, ...parts]) low = Math.min(low, q.at[plane])
      const shift = where === 'floor' ? level - low : 0
      const slide = (p: P3): P3 => { const at = [...p] as P3; at[plane] = at[plane] + shift; return at }
      const placed = points.map((q) => ({ at: slide(q.at), c: q.c }))
      const objects = parts.map((q) => ({ ...q, at: slide(q.at) }))
      // A whole shard brings its own grid, so this one grows to hold it, as
      // far as a grid goes. A selection asks first, as it always has.
      let reach = 0
      for (const q of [...placed, ...objects]) for (const n of q.at) reach = Math.max(reach, Math.ceil(Math.abs(n) / TICKS_PER_UNIT))
      const extent = whole ? Math.min(MAX_EXTENT, Math.max(s.extent, reach)) : s.extent
      if (placed.some((q) => !validPoint(q.at, extent)) || objects.some((q) => !validPoint(q.at, extent))) {
        set({ notice: 'Those would land off the grid. Move the level, or grow the grid.' })
        return null
      }
      return { whole, empty, unit, k, placed, objects, extent }
    })
    if (!got) return false
    const s = got.s
    const { empty, unit, k, placed, objects, extent } = got.r
    const base = s.vertices.length
    const firstPart = s.parts?.length ?? 0
    const many = clip.points.length + clip.parts.length > 1
    // What it puts down is a group of its own (ONOSENDAI, owner 2026-11-23):
    // named after the shard or the group it was copied from, the file it was
    // imported from, or "Paste 1", "Paste 2". In the same edit, so one UNDO
    // takes the paste and its group together.
    const groups = groupsOf(s)
    const groupName = as ? freeName(groups, as.name ?? 'Import') : clip.name ? freeName(groups, clip.name) : nextName(groups, 'Paste')
    const added = edit((m) => withAppendedGroup(m, ((): ShardModel => {
      const pasted = clip.faces.map((f) => f.map((i) => base + i) as [number, number, number])
      let next: ShardModel = {
        ...m,
        unit,
        extent,
        vertices: [...m.vertices, ...placed.map((q) => vertexAt(q.at, q.c))],
        faces: [...m.faces, ...pasted],
      }
      // Seams are all or none (sno-core shards): when either side has them
      // every face carries one, and a face that had none keeps the look its
      // corners gave it. Left short, the wire would drop every seam.
      const own = m.facecolors && m.facecolors.length === m.faces.length ? m.facecolors : null
      if (own || clip.facecolors) {
        next = {
          ...next,
          facecolors: [
            ...(own ?? m.faces.map((f) => cornerAverage(m, f))),
            ...(clip.facecolors ? clip.facecolors.map((c) => [...c] as [number, number, number]) : pasted.map((f) => cornerAverage(next, f))),
          ],
        }
      }
      for (const { ref, ...place } of objects) next = addPart(next, ref, place).shard
      // An import into an empty shard is that shard: it takes the file's
      // name, and a point cloud draws as POINTS rather than as one line
      // through every point in file order.
      if (as?.name && empty) next = { ...next, name: as.name.slice(0, 64) }
      if (as && empty && clip.faces.length === 0) return { ...next, mode: 'points' }
      // The first faces switch the shard to SOLID, as a stamp's or FILL's do.
      return { ...next, mode: solidIfFirstFaces(m, next).mode }
    })(), groupName), as?.notice ?? `${countLabel(clip)} pasted ${where === 'floor' ? 'on the working plane' : 'where they were taken from'}${k ? ', kept at true size' : ''}, selected: move ${many ? 'them' : 'it'} into place. New group: ${groupName}.`, null, { ownGroups: true })
    // The selection is set here rather than through setSelection, which
    // widens to every vertex sharing a point: pasted exactly, the copy sits
    // on its original and widening would take both, so the nudges could
    // never carry the copy off alone.
    if (added) set({ selection: placed.map((_, k) => base + k), partSel: objects.map((_, k) => firstPart + k), selectedFace: null, facePick: [] })
    return added
  }

  return {
    shards: initialShards(),
    storageError: null,
    saveNow: () => saveStored(),
    currentId: null,
    open: false,
    tool: 'view',
    viewing: null,
    address: null,
    aimKey: null,
    selection: [], partSel: [],
    hiddenGroups: [],
    invert: false,
    picking: false,
    facePick: [],
    selectedFace: null,
    clip: null,
    palette: loadPalette(),
    palettes: loadPalettes(),
    level: 0,
    plane: FLOOR,
    division: 1,
    turnPivot: null,
    stampMode: 'shape',
    stampObject: null,
    showAvatar: loadShowAvatar(),
    stepBySize: loadBySize(),
    showEye: loadShowEye(),
    glowMemory: { ...GLOW_START },
    color: [0, 0.9, 1],
    stampKind: 'block',
    stampSize: 2,
    stampFacing: 0,
    aim: null,
    past: [],
    future: [],
    notice: null,

    openWorkshop: (id) => {
      const { shards } = get()
      const currentId = id ?? get().currentId ?? newestId(shards) ?? get().create()
      set({ open: true, currentId, aimKey: get().viewing ? get().aimKey : currentId, selection: [], partSel: [], selectedFace: null, facePick: [], tool: 'view', plane: FLOOR, aim: null, past: [], future: [], notice: null })
    },

    closeWorkshop: () => set({ open: false, selection: [], partSel: [], selectedFace: null, facePick: [], aim: null }),

    create: (name) => {
      // A new object lines up with blocks, "origin": "corner" (DECK-0003 §1.21,
      // what an authoring tool SHOULD write; ONOSENDAI's freshShard). A copy, an
      // import and an object already made keep what they say.
      const s = withOrigin(newShard(name ?? `Object ${get().shards.length + 1}`), true)
      const list = [...get().shards, s]
      set({ shards: list, currentId: s.id, viewing: null, address: null, aimKey: s.id, selection: [], partSel: [], selectedFace: null, facePick: [], past: [], future: [], notice: null })
      save(list)
      return s.id
    },

    select: (id, address = null) => set({ currentId: id, viewing: null, address, aimKey: id, selection: [], partSel: [], selectedFace: null, facePick: [], turnPivot: null, past: [], future: [], notice: null }),

    view: (shard, { d, own, address, credit }) => set({
      viewing: { shard, d, own, credit }, address, aimKey: shard.id,
      selection: [], partSel: [], selectedFace: null, facePick: [], turnPivot: null, past: [], future: [], notice: null,
    }),

    adopt: () => {
      const v = get().viewing
      if (!v) return get().current()
      // Your own object, and this browser still has it: that is the one to
      // change. Overwriting it with what the relay returned would throw away
      // any edit made here since it was last published.
      if (v.own && get().shards.some((s) => s.id === v.d)) {
        set({ currentId: v.d, viewing: null })
        return get().current()
      }
      const id = v.own ? v.d : uuid()
      const taken = new Set(get().shards.map((s) => s.name))
      const name = v.own || !taken.has(v.shard.name) ? v.shard.name : `${v.shard.name} copy`
      const pk = useNostr.getState().pubkey
      const base: ShardModel = {
        ...asYours(v.shard, v.own || (!!pk && v.shard.author === pk)), id, name,
        vertices: v.shard.vertices.map(cloneVertex),
        faces: v.shard.faces.map((f) => [...f] as [number, number, number]),
        updatedAt: Date.now(),
      }
      // Someone else's object becomes yours on the first edit, and says whose
      // it was, as REMIX does (importShard with credit): publishing the edit
      // credits its author (review of parity #33). Your own keeps the credit
      // it was published with, when it is a remix itself (review of #35).
      const copy: ShardModel = v.credit ? withCredit(base, v.credit) : base
      const list = [...get().shards, copy]
      // aimKey and address stay as they are: see their comments.
      set({ shards: list, currentId: id, viewing: null })
      save(list)
      return copy
    },

    rename: (id, name) => {
      // Renaming an opened object is changing it, so it is copied first; a
      // name it already has changes nothing and copies nothing (review of
      // parity #33).
      name = name.slice(0, 64)
      const v = get().viewing
      if (v && v.shard.id === id) {
        if (get().target()?.name === name) return
        id = get().adopt()?.id ?? id
      }
      if (get().shards.find((s) => s.id === id)?.name === name) return
      const list = get().shards.map((s) => (s.id === id ? { ...s, name, updatedAt: Date.now() } : s))
      set({ shards: list }); save(list)
    },

    duplicate: (id) => {
      const src = get().shards.find((s) => s.id === id)
      if (!src) return id
      // A copy is no import's: UPDATE never reaches it (withoutImportMark, as ONOSENDAI's duplicate).
      const copy: ShardModel = { ...withoutImportMark(src), id: uuid(), name: `${src.name} copy`, vertices: src.vertices.map(cloneVertex), faces: src.faces.map((f) => [...f] as [number, number, number]), updatedAt: Date.now() }
      const list = [...get().shards, copy]
      set({ shards: list, currentId: copy.id, viewing: null, address: null, aimKey: copy.id, selection: [], partSel: [], selectedFace: null, facePick: [], past: [], future: [], notice: null }); save(list)
      return copy.id
    },

    remove: (id) => {
      const list = get().shards.filter((s) => s.id !== id)
      const wasCurrent = get().currentId === id
      const currentId = wasCurrent ? newestId(list) : get().currentId
      set({ shards: list, currentId, ...(wasCurrent ? { aimKey: currentId, address: null } : {}), selection: [], partSel: [], selectedFace: null, facePick: [], past: [], future: [], notice: null }); save(list)
    },

    setMode: (mode) => edit((s) => ({ ...s, mode })),
    setOpacity: (percent) => edit((s) => withOpacity(s, percent)),
    setPointSize: (ticks, isLive = false) => { edit((s) => withPointSize(s, ticks), null, isLive ? 'pointsize' : null) },
    setGlow: (glow, slider) => {
      if (glow) set({ glowMemory: { radius: glow.radius, strength: glow.strength } })
      edit((s) => withGlow(s, glow), null, slider ? `glow:${slider}` : null)
    },
    endLive: () => { live = null },
    setConstrain: (c) => edit((s) => (authoredConstrainOf(s) === c ? null : withConstrain(s, c))),
    setLineUp: (on) => edit((s) => (originIsCorner(s) === on ? null : withOrigin(s, on))),
    // Already so (a value that is not exactly true already reads as off) is no step and adopts nothing (review of #64).
    setPortal: (on) => edit((s) => (isPortal(s) === on ? null : withPortalFlag(s, on))),
    setFace: (face) => edit((s) => (drawnFace(s) === face ? null : withFace(s, face))),
    setAnim: (raw) => edit((s) => { const next = withAnim(s, raw ?? []).shard; return next === s ? null : next }),
    setUnit: (unit) => edit((s) => ({ ...s, unit: clampUnit(unit) })),
    // From the shard the edit lands on, not the copy on view: your stored
    // object can be a step away from what the relay returned (review of
    // parity #33).
    stepUnit: (by) => edit((s) => { const unit = clampUnit(s.unit + by); return unit === s.unit ? null : { ...s, unit } }),
    // FACE works on corners it picks itself, and its panel only appears with
    // nothing else selected, so a point still held from SELECT hid FILL behind
    // it and the tool looked broken. Taking the tool clears the selection.
    // INVERT goes off with the tool too: it is a mode of SELECT and FACE, and
    // the key that shows it is only drawn there.
    setTool: (tool) => set({ tool, facePick: [], selectedFace: null, aim: null, invert: false, ...(tool === 'face' ? { selection: [], partSel: [] } : {}) }),
    setInvert: (on) => set({ invert: on }),
    setExtent: (extent) => extentTo(() => extent),
    // Ones to 64, then sixteenths of each doubling (ui/gridSize.ts).
    stepExtent: (by) => extentTo((cur) => nextExtent(cur.extent, by)),
    setPlane: (plane) => set({ plane, aim: null }),
    setLevel: (level) => {
      const e = (get().current()?.extent ?? GRID_HALF) * TICKS_PER_UNIT
      set({ level: Math.max(-e, Math.min(e, Math.round(level))) })
    },
    setDivision: (division) => { if (DIVISIONS.includes(division)) set({ division }) },
    setShowAvatar: (on) => { set({ showAvatar: on }); try { localStorage.setItem(AVATAR_KEY, on ? '1' : '0') } catch { /* private mode */ } },
    setShowEye: (on) => { set({ showEye: on }); try { localStorage.setItem(EYE_KEY, on ? '1' : '0') } catch { /* private mode */ } },
    setStepBySize: (on) => { set({ stepBySize: on, turnPivot: null }); try { localStorage.setItem(BY_SIZE_KEY, on ? '1' : '0') } catch { /* private mode */ } },
    moveStep: (axis) => {
      const { stepBySize, selection, partSel, tool } = get()
      const snap = get().step()
      const s = get().current()
      // Not in LOOK, where this app can still move and turn what is held by the keys: the chip and X are not there, so neither is the size (review of #67).
      if (!stepBySize || tool === 'view' || !s) return snap
      return sizeStep(heldSize(s, selection, partSel, useBenchResolved.getState().resolved), axis, snap, true)
    },
    step: () => TICKS_PER_UNIT / get().division,
    setColor: (c) => set({ color: clampColor(c) }),
    setStampKind: (stampKind) => set({ stampKind, stampMode: 'shape' }),
    setStampSize: (size) => set({ stampSize: Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(size))) }),
    turnStamp: () => set({ stampFacing: ((get().stampFacing + 1) % 4) as Facing }),

    setAim: (p) => {
      const a = get().aim
      if (a === p || (a && p && a[0] === p[0] && a[1] === p[1] && a[2] === p[2])) return
      set({ aim: p })
    },

    setStampMode: (stampMode) => set({ stampMode }),
    setStampObject: (stampObject) => set({ stampObject, stampMode: 'object' }),
    setPicking: (picking) => set({ picking }),

    placeObject: (at, self) => {
      const { stampObject, stampFacing } = get()
      if (!stampObject) { set({ notice: 'Choose an object to stamp first: tap the slot under OBJECT.' }); return }
      const got = onLive((s) => {
        if (!validPoint(at, s.extent)) return null
        // snocrash knows its own key: an object placing itself is a loop every reader draws as a placeholder (§1.10).
        const own = self ?? selfOf(s)
        if (own && stampObject.ref[1] === own) { set({ notice: 'An object cannot place itself.' }); return null }
        return addPart(s, stampObject.ref, { at: [...at] as P3, turn: [0, (90 * stampFacing) % 360, 0], step: 0 }).shard
      })
      if (!got) return
      edit(() => got.r, `"${stampObject.name}" placed. It is one object: SELECT it to move, turn or copy it.`)
      set({ selection: [], partSel: [], selectedFace: null, facePick: [] })
    },

    placeStamp: (at) => {
      const { stampKind, stampSize, stampFacing, color, plane } = get()
      const got = onLive((s) => {
        if (!validPoint(at, s.extent)) return null
        const res = stamp(s, stampKind, stampSize, stampFacing, at, color, plane)
        if (!res) { set({ notice: 'That stamp could not be placed here.' }); return null }
        // sno-core's stamp keeps the faces it does not cull, in order and on
        // their own corners, and puts its own after them on corners past the
        // old ones; it knows nothing of seams, so they are carried here
        // (ONOSENDAI #501).
        const base = s.vertices.length
        let k = 0
        const from = res.shard.faces.map((f) => {
          if (f.some((v) => v >= base)) return -1
          while (k < s.faces.length && !s.faces[k].every((v, n) => v === f[n])) k++
          // Not found is not expected, but it costs that face its seam, never the stamp.
          return k < s.faces.length ? k++ : -1
        })
        const seamed = seamsFollow(s, res.shard, from)
        const { mode, notice } = solidIfFirstFaces(s, seamed)
        return { shard: { ...seamed, mode }, notice }
      })
      if (!got) return
      edit(() => got.r.shard, got.r.notice)
      set({ selection: [], partSel: [], selectedFace: null, facePick: [] })
    },

    addVertex: (p) => {
      if (!validPoint(p, get().current()?.extent ?? GRID_HALF)) return
      let added = -1
      edit((s) => {
        // Each run starts over: the dry run on a feed object and the real one
        // may differ, and a refused run must not leave a stale index behind.
        added = -1
        // Bounds again on the shard the edit is made to (the check above read the one on the bench).
        if (!validPoint(p, s.extent)) return null
        // One vertex per point by hand: adding where one already is selects it instead.
        const existing = s.vertices.findIndex((v) => pointKey(ticksOf(v)) === pointKey(p))
        if (existing >= 0) { added = existing; return null }
        added = s.vertices.length
        return { ...s, vertices: [...s.vertices, vertexAt(p, [...get().color] as ShardVertex['c'])] }
      })
      if (added >= 0) set({ selection: group(get().current()!, added), selectedFace: null })
    },

    selectVertex: (index) => {
      const s = get().current()
      set({ selection: index === null || !s ? [] : group(s, index), partSel: [], selectedFace: null })
    },

    selectPart: (index) => {
      const s = get().current()
      set({ partSel: index === null || !s?.parts?.[index] ? [] : [index], selection: [], selectedFace: null })
    },

    togglePart: (index) => {
      const s = get().current()
      if (!s?.parts?.[index]) return
      const { partSel, invert } = get()
      // Under INVERT a tap only takes an object out; one not in hand is left alone.
      set({ partSel: nextSelection(partSel, [index], invert || partSel.includes(index)), selectedFace: null })
    },

    setPartSelection: (indices) => {
      const s = get().current()
      set({ partSel: [...new Set(indices.filter((i) => s?.parts?.[i]))].sort((a, b) => a - b) })
    },

    toggleVertex: (index) => {
      const s = get().current()
      if (!s || !s.vertices[index]) return
      const { selection, invert } = get()
      // The whole point goes in, or what is held of it comes out. Under INVERT
      // a tap only takes a point out; one not in hand is left alone, never added.
      set({ selection: tapSelection(s, selection, index, invert), selectedFace: null })
    },

    setSelection: (indices) => {
      const s = get().current()
      if (!s) { set({ selection: [] }); return }
      // Only what is new to the selection is widened to whole points
      // (settleSelection): a box growing or a pan putting it back rewrites
      // the held vertices as they are.
      set({ selection: settleSelection(s, get().selection, indices), selectedFace: null })
    },

    selectConnected: () => {
      const s = get().current()
      const { selection } = get()
      if (!s || selection.length === 0) return
      const out = connectedTo(s, selection)
      const grew = out.length > selection.length
      set({ selection: out, selectedFace: null, notice: grew ? `${new Set(out.map((i) => pointKey(ticksOf(s.vertices[i])))).size} points connected by faces.` : 'Nothing else is joined to the selection by faces.' })
    },

    selectFace: (index) => {
      if (index === null) { set({ selectedFace: null }); return }
      const s = get().current()
      const f = s?.faces[index]
      if (!s || !f) return
      // A face is its corners: picking it puts them in the selection (every
      // vertex on each corner's point, as a point tap does), so the pad moves
      // and turns the face as one thing. Picking a face whose corners are all
      // in hand already takes them back out (arkinox, 2026-10-10: selecting a
      // face should let you move it; before, it emptied the selection). Under
      // INVERT a tap on a face takes its corners out whatever was held, and
      // selects no face: it is taking away, not picking.
      const corners = [...new Set(f.flatMap((v) => group(s, v)))]
      const { selection: sel, invert } = get()
      const release = invert || corners.every((i) => sel.includes(i))
      set({
        selectedFace: release ? null : index,
        selection: nextSelection(sel, corners, release),
      })
    },

    deleteSelectedFace: () => {
      const { selectedFace } = get()
      if (selectedFace === null) return
      get().removeFace(selectedFace)
      set({ selectedFace: null })
    },

    flipSelectedFace: () => {
      const { selectedFace } = get()
      if (selectedFace === null) return
      edit((s) => (s.faces[selectedFace] ? flipFace(s, selectedFace) : null), 'Face turned round.')
    },

    flipSelectedSurface: () => {
      const { selectedFace } = get()
      if (selectedFace === null) return
      edit((s) => (s.faces[selectedFace] ? flipSurface(s, selectedFace) : null), 'Surface turned round.')
    },

    autoWind: () => {
      edit((s) => (s.faces.length ? windOutward(s) : null), 'Every face turned to look outward.')
    },

    /**
     * A hard colour on one face.
     *
     * Colouring a face's three corners is not the same thing: a corner belongs
     * to every face that touches it, so the colour bleeds across every shared
     * edge. A face colour is carried per face (DECK-0003 §1.4a) and stops at
     * the edge, which is what makes a crisp seam possible at all.
     *
     * The first one fills the rest of the list from what each face already
     * looks like, the average of its corners, so turning one face hard leaves
     * every other face looking exactly as it did.
     */
    colorFace: (index, c) => {
      set({ color: clampColor(c) })
      edit((s) => {
        if (!s.faces[index]) return null
        const current = s.facecolors && s.facecolors.length === s.faces.length
          ? s.facecolors
          : s.faces.map((f) => {
            const sum = f.reduce((acc, i) => {
              const v = s.vertices[i]
              return v ? [acc[0] + v.c[0], acc[1] + v.c[1], acc[2] + v.c[2]] : acc
            }, [0, 0, 0])
            return sum.map((n) => n / 3) as [number, number, number]
          })
        const facecolors = current.slice()
        facecolors[index] = clampColor(c)
        return { ...s, facecolors }
      }, 'That face keeps its own color now.')
    },

    clearFaceColors: () => {
      edit((s) => (s.facecolors ? { ...s, facecolors: undefined } : null), 'Faces blend across their corners again.')
    },

    savePalette: (name, colors, event) => {
      const id = uuid()
      const list = [...get().palettes, { id, name: name.trim().slice(0, 48) || 'untitled', colors, ...(event ? { event } : {}) }]
      set({ palettes: list })
      savePalettes(list)
      return id
    },

    notePalettePublished: (id, event) => {
      const list = get().palettes.map((p) => (p.id === id ? { ...p, event } : p))
      set({ palettes: list })
      savePalettes(list)
    },

    renamePalette: (id, name) => {
      const list = get().palettes.map((p) => (p.id === id ? { ...p, name: name.trim().slice(0, 48) || p.name } : p))
      set({ palettes: list })
      savePalettes(list)
    },

    forgetPalette: (id) => {
      const list = get().palettes.filter((p) => p.id !== id)
      set({ palettes: list })
      savePalettes(list)
      // A shard still on it keeps its colours: the palette is carried on the
      // model, so forgetting the name does not take the colours away.
    },

    /**
     * Move the current shard onto another palette, keeping every index.
     *
     * This is what an indexed format has always meant by switching palettes:
     * the indices stay and what they name changes, so the object looks
     * different afterwards. The face colours move with the vertices, and the
     * current colour moves too, so the swatch under the cursor still points at
     * the same slot it did before.
     */
    usePalette: (id) => {
      const next = id === null ? undefined : get().palettes.find((p) => p.id === id)?.colors
      const nextName = id === null ? undefined : get().palettes.find((p) => p.id === id)?.name
      if (id !== null && !next) return
      edit((s) => {
        const from = s.palette ?? BUILT_IN
        const to = next ?? BUILT_IN
        if (samePalette(s.palette, next)) return null
        const moved = remap(s.vertices.map((v) => v.c), from, to)
        return {
          ...s,
          vertices: s.vertices.map((v, i) => ({ ...v, c: moved[i] })),
          ...(s.facecolors ? { facecolors: remap(s.facecolors, from, to) } : {}),
          palette: next,
          paletteName: nextName,
        }
      }, next ? `Now on "${nextName}". Every color kept its index.` : 'Back on the built-in palette. Every color kept its index.')
      // The colour in hand follows the same rule as everything else.
      const s = get().current()
      if (s) {
        const hex = snapHex(s.palette ?? BUILT_IN, rgbToHex(get().color))
        if (hex) set({ color: hexToRgb(hex) })
      }
    },

    rememberColor: (hex) => {
      // Against the object's own palette when it has one. Snapping a custom
      // palette's color to the nearest built-in entry would put a color in the
      // recent row that the object cannot actually hold.
      const snapped = snapHex(get().current()?.palette ?? BUILT_IN, hex)
      if (!snapped) return
      const h = snapped.toLowerCase()
      if (!HEX.test(h)) return
      const palette = [h, ...get().palette.filter((x) => x !== h)].slice(0, PALETTE_MAX)
      set({ palette }); savePalette(palette)
    },

    sampleColor: () => {
      const { selection, selectedFace, tool } = get()
      const s = get().current()
      if (!s) return
      // A selected face is sampled as a face whenever it is in hand: in FACE
      // its corners are selected with it, so the selection is never empty
      // there (arkinox, 2026-10-12: "the face tool has no sample dropper for
      // the selected face; if I have a face with a seam I will want to sample it").
      const asFace = selectedFace !== null && (selection.length === 0 || tool === 'face')
      const corners = asFace ? s.faces[selectedFace!] ?? [] : selection.length === 1 ? selection : []
      // A face with a hard color (SEAM) shows that color, so that is what the
      // dropper takes. Face colors are all or none (sno-core shards): once one
      // face has a seam, every face carries its own.
      const seam = asFace && s.facecolors?.length === s.faces.length ? s.facecolors[selectedFace!] : undefined
      const cs = seam ? [seam] : corners.map((i) => s.vertices[i]?.c).filter((c): c is P3 => !!c)
      if (cs.length === 0) return
      const mean = [0, 1, 2].map((k) => cs.reduce((t, c) => t + c[k], 0) / cs.length) as P3
      const hex = snapHex(s.palette ?? BUILT_IN, rgbToHex(clampColor(mean)))
      if (!hex) return
      set({ color: hexToRgb(hex) })
      get().rememberColor(hex)
    },

    forgetColor: (hex) => {
      const palette = get().palette.filter((x) => x !== hex.toLowerCase())
      set({ palette }); savePalette(palette)
    },

    moveSelected: (axis, delta) => {
      const { selection, partSel } = get()
      if (selection.length === 0 && partSel.length === 0) return
      let refused = false
      edit((s) => {
        // Every selected point and placed object moves the same unit; if any
        // would leave the grid the whole move is refused, so a shape never tears.
        const chosen = new Set(selection.filter((i) => s.vertices[i]))
        const placed = new Set(partSel.filter((i) => s.parts?.[i]))
        if (chosen.size === 0 && placed.size === 0) return null
        const vertices = s.vertices.slice()
        for (const i of chosen) {
          const p = ticksOf(vertices[i])
          p[axis] += delta
          if (!validPoint(p, s.extent)) { refused = true; return null }
          vertices[i] = vertexAt(p, vertices[i].c)
        }
        const parts = (s.parts ?? []).slice()
        for (const i of placed) {
          const at = [...parts[i].at] as P3
          at[axis] += delta
          if (!validPoint(at, s.extent)) { refused = true; return null }
          parts[i] = { ...parts[i], at }
        }
        return placed.size ? { ...s, vertices, parts } : { ...s, vertices }
      })
      // Said, so a big BY SIZE step (or a handle dragged) at the edge is not a move that does nothing (ONOSENDAI).
      if (refused) set({ notice: 'That move would carry a point or an object off the grid. GRID SIZE makes it bigger.' })
    },

    rotateSelected: (turns) => {
      const { selection, partSel, turnPivot, plane } = get()
      if (selection.length === 0 && partSel.length === 0) return
      const step = get().step()
      const axes = turnAxes(plane)
      const [ax, bx] = axes
      let refused = false
      // The whole turn is worked out, refusal included, before anything is
      // adopted (onLive): a turn off the grid leaves a feed object alone.
      const got = onLive((s) => {
        const chosen = [...new Set(selection.filter((i) => s.vertices[i]))]
        const placed = [...new Set(partSel.filter((i) => s.parts?.[i]))]
        if (chosen.length === 0 && placed.length === 0) return null
        // A placed object turns about the same pivot as the points, from where it
        // stands: its origin counts toward the pivot like a point does.
        const pts = [...chosen.map((i) => ticksOf(s.vertices[i])), ...placed.map((i) => [...s.parts![i].at] as P3)]
        // The shard's own id is in the key: the same indices in another object
        // are other points, and must not inherit this one's pivot (review of
        // parity #33).
        const bySize = get().stepBySize && get().tool !== 'view'
        const key = `${s.id}:${bySize ? 'size:' : ''}${step}:${plane}:${[...chosen].sort((a, b) => a - b).join(',')}:${placed.join(',')}`
        // BY SIZE: about the middle of what is held as drawn, placed objects' own size included, so a kit piece turns in place.
        const box = bySize ? heldBox(s, chosen, placed, useBenchResolved.getState().resolved) : null
        const at = turnPivot?.key === key ? turnPivot.at : turnPivotFor(box ? [box.min, box.max] : pts, step, axes)
        const [ca, cb] = at
        refused = false
        const vertices = s.vertices.slice()
        chosen.forEach((i, k) => {
          const p = [...pts[k]] as P3
          const da = pts[k][ax] - ca, db = pts[k][bx] - cb
          p[ax] = turns === 1 ? ca - db : ca + db
          p[bx] = turns === 1 ? cb + da : cb - da
          if (!validPoint(p, s.extent)) refused = true
          vertices[i] = vertexAt(p, vertices[i].c)
        })
        const parts = (s.parts ?? []).slice()
        for (const i of placed) {
          const q = turns === 1 ? quarterTurnPart(parts[i], ax, bx, [ca, cb]) : quarterTurnPart(parts[i], bx, ax, [cb, ca])
          if (!q || !validPoint(q.at, s.extent)) { refused = true; continue }
          parts[i] = q
        }
        if (refused) return null
        return { shard: placed.length ? { ...s, vertices, parts } : { ...s, vertices }, key, at }
      }, (s, r) => !sameContent(r.shard, s))
      if (refused) { set({ notice: 'That turn would carry a point or an object off the grid.' }); return }
      if (!got) return
      edit(() => got.r.shard)
      set({ turnPivot: { key: got.r.key, at: got.r.at } })
    },

    colorSelected: (c) => {
      const { selection, selectedFace } = get()
      set({ color: clampColor(c) })
      get().rememberColor(rgbToHex(clampColor(c)))
      // With no points selected, a selected face takes the color for its corners.
      if (selection.length === 0 && (selectedFace === null || !get().current()?.faces[selectedFace])) return
      edit((s) => {
        const face = selection.length === 0 && selectedFace !== null ? s.faces[selectedFace] : undefined
        const chosen = new Set((face ?? selection).filter((i) => s.vertices[i]))
        if (chosen.size === 0) return null
        const vertices = s.vertices.slice()
        for (const i of chosen) vertices[i] = { ...vertices[i], c: clampColor(c) }
        return { ...s, vertices }
      })
    },

    colorAll: (c) => {
      set({ color: clampColor(c) })
      get().rememberColor(rgbToHex(clampColor(c)))
      edit((s) => ({ ...s, vertices: s.vertices.map((v) => ({ ...v, c: clampColor(c) })) }))
    },

    // The whole piece you are pointing at, without having to select it first.
    // The selection is left alone on purpose: this paints a group, it does not
    // take one, and growing the selection underneath would move every later
    // nudge and delete onto vertices nobody asked for.
    colorConnected: (c) => {
      const { selection } = get()
      set({ color: clampColor(c) })
      get().rememberColor(rgbToHex(clampColor(c)))
      if (selection.length === 0) return
      edit((s) => {
        const reach = connectedTo(s, selection)
        if (reach.length === 0) return null
        const chosen = new Set(reach)
        const vertices = s.vertices.map((v, i) => (chosen.has(i) ? { ...v, c: clampColor(c) } : v))
        return { ...s, vertices }
      })
    },

    deleteSelected: () => {
      const { selection, partSel } = get()
      if (selection.length === 0 && partSel.length === 0) return
      // Which placed objects and faces went, for the groups (lib/shardGroups remapGroups).
      const hint: RemapHint = { partsGone: new Set(partSel) }
      edit((before) => {
        // Selected placed objects go first; references nothing places any more go with them.
        const s = partSel.length ? removeParts(before, partSel) : before
        // Every selected vertex goes; faces that used any of them go; the rest renumber.
        const gone = new Set(selection.filter((i) => s.vertices[i]))
        if (gone.size === 0) return s === before ? null : s
        const remap = new Map<number, number>()
        s.vertices.forEach((_, i) => { if (!gone.has(i)) remap.set(i, remap.size) })
        const kept = s.faces.map((_, i) => i).filter((i) => !s.faces[i].some((v) => gone.has(v)))
        const faces = kept.map((i) => s.faces[i].map((v) => remap.get(v) as number) as [number, number, number])
        hint.faceFrom = kept
        return seamsFollow(s, { ...s, vertices: s.vertices.filter((_, i) => !gone.has(i)), faces }, kept)
      }, null, null, { hint })
      set({ selection: [], partSel: [], selectedFace: null, facePick: [] })
    },

    weld: () => {
      const { selection } = get()
      // Decided before anything is adopted: nothing to weld leaves a feed object alone.
      const got = onLive((s) => {
        const r = weld(s, selection.length >= 2 ? new Set(selection) : undefined)
        if (!r) set({ notice: 'Nothing to weld: no two points stand on the same spot.' })
        return r
      })
      if (!got) return
      const res = got.r
      const n = res.shard.vertices.length
      edit(() => res.shard, `${res.merged} point${res.merged === 1 ? '' : 's'} welded${res.colored ? ', and the faces keep their own colors now' : ''}. ${n} vert${n === 1 ? 'ex' : 'ices'}.`, null, { hint: { vertexTo: res.vertexTo, faceTo: res.faceTo } })
      set({ selection: [], partSel: [], selectedFace: null, facePick: [] })
    },

    cutSelection: () => {
      const got = onLive((s) => namedClip(s, clipOf(s, get().selection, get().partSel)))
      if (!got) return
      const clip = got.r
      set({ clip })
      get().deleteSelected()
      set({ notice: `${countLabel(clip)} cut. PASTE asks where to put ${clip.points.length === 1 ? 'it' : 'them'} back.` })
    },

    copySelection: () => {
      const s = get().current()
      const clip = s ? namedClip(s, clipOf(s, get().selection, get().partSel)) : null
      if (!clip) return
      set({ clip, notice: `${countLabel(clip)} copied. PASTE puts ${clip.points.length === 1 ? 'it' : 'them'} down, on any tool.` })
    },

    clearClip: () => set({ clip: null }),

    duplicateSelection: () => {
      const got = onLive((s) => namedClip(s, clipOf(s, get().selection, get().partSel)))
      if (!got) return
      const clip = got.r
      set({ clip })
      get().pasteClip('exact')
    },

    copyShard: (model) => {
      const clip = clipOf(model, model.vertices.map((_, i) => i), (model.parts ?? []).map((_, i) => i))
      if (!clip) return false
      set({ clip: { ...clip, unit: model.unit, name: model.name }, notice: `Copied "${model.name}". PASTE puts it in any shard.` })
      return true
    },

    pasteClip: (where = 'exact', self) => {
      const { clip } = get()
      if (clip) putDown(clip, where, self)
    },

    insertImport: (model, notice, self) => {
      if (!get().current()) return false
      const clip = clipOf(model, model.vertices.map((_, i) => i))
      if (!clip) { set({ notice: 'That file has nothing in it to put down.' }); return false }
      // A whole shard on this shard's own unit: the converter fitted it to
      // this grid already, so it pastes tick for tick and the grid grows
      // only if the level pushes it past the edge.
      return putDown(clip, 'floor', self, { notice, name: model.name, fitted: true })
    },

    pickForFace: (index) => {
      const s = get().current()
      const { facePick } = get()
      if (!s || !s.vertices[index]) return
      // Picks are points, not vertices: any vertex on a picked point counts as that pick.
      const key = pointKey(ticksOf(s.vertices[index]))
      const at = facePick.findIndex((i) => pointKey(ticksOf(s.vertices[i])) === key)
      // Tapping the first corner again closes the loop.
      if (at === 0 && facePick.length >= 3) { get().fill(); return }
      if (at >= 0) { set({ facePick: facePick.filter((_, i) => i !== at), selectedFace: null }); return }
      set({ facePick: [...facePick, index], selectedFace: null })
    },

    clearFacePick: () => set({ facePick: [] }),
    unpickLast: () => set((s) => ({ facePick: s.facePick.slice(0, -1) })),

    fill: () => {
      const { facePick } = get()
      if (facePick.length < 3) return
      let notAFace = false, nothingNew = false
      // Worked out on the bench's shard first, so a fill that is refused or
      // adds nothing leaves a feed object alone (onLive).
      const got = onLive((s) => {
        const tris = triangulate(facePick.map((i) => ticksOf(s.vertices[i])))
        notAFace = !tris
        if (!tris) { set({ notice: 'Those corners do not make a face. Pick them in order around its edge.' }); return null }
        const have = new Set(s.faces.map((f) => faceKey(s, f)))
        const faces = tris
          .map((t) => [facePick[t[0]], facePick[t[1]], facePick[t[2]]] as [number, number, number])
          .filter((f) => validFace(f, s.vertices.length) && !have.has(faceKey(s, f)))
        nothingNew = !faces.length
        if (!faces.length) return null
        const wound = windAdded({ ...s, faces: [...s.faces, ...faces] }, s.faces.length)
        const next = seamsFollow(s, wound, appended(s, wound))
        return { ...next, mode: solidIfFirstFaces(s, next).mode }
      })
      if (notAFace) return
      if (got) edit(() => got.r, solidIfFirstFaces(got.s, got.r).notice)
      // Corners that already make faces add nothing; said, so the tap is not lost in silence.
      set(nothingNew ? { facePick: [], notice: 'Those faces are already there.' } : { facePick: [] })
    },

    fillSelection: () => {
      const { selection } = get()
      // Worked out on the bench's shard first, so a fill that is refused or
      // adds nothing leaves a feed object alone (onLive).
      const got = onLive((s) => {
        const firstAt = new Map<string, number>()
        for (const i of selection) { const v = s.vertices[i]; if (v && !firstAt.has(pointKey(ticksOf(v)))) firstAt.set(pointKey(ticksOf(v)), i) }
        const idx = [...firstAt.values()]
        if (idx.length < 3) { set({ notice: 'Select three or more points to fill.' }); return null }
        const faces = facesFor(idx.map((i) => ticksOf(s.vertices[i])))
        if (!faces) { set({ notice: 'Those points do not make a face: they lie on one line.' }); return null }
        const have = new Set(s.faces.map((f) => faceKey(s, f)))
        const fresh = faces
          .map((t) => [idx[t[0]], idx[t[1]], idx[t[2]]] as [number, number, number])
          .filter((f) => validFace(f, s.vertices.length) && !have.has(faceKey(s, f)))
        if (!fresh.length) { set({ notice: 'Those faces are already there.' }); return null }
        const wound = windAdded({ ...s, faces: [...s.faces, ...fresh] }, s.faces.length)
        const next = seamsFollow(s, wound, appended(s, wound))
        return { shard: { ...next, mode: solidIfFirstFaces(s, next).mode }, added: fresh.length, hull: faces.hull, points: idx.length }
      })
      if (!got) return
      const { shard, added, hull, points } = got.r
      edit(() => shard, `${added} face${added === 1 ? '' : 's'} ${hull ? 'around' : 'across'} ${points} points.`)
    },

    subdivideSelection: () => {
      const { selection } = get()
      if (selection.length === 0) return
      // Decided before anything is adopted: a refused cut leaves a feed object alone.
      const got = onLive((s) => {
        const r = subdivide(s, selection)
        if ('refused' in r) { set({ notice: r.refused }); return null }
        return r
      })
      if (!got) return
      const res = got.r
      edit(() => res.shard, subdivideNotice(res), null, { hint: { faceFrom: res.faceFrom, midpoints: res.midpoints } })
      // Whole points, as every selection is, so a midpoint that landed on an
      // occupied spot is in hand with what stands there.
      get().setSelection([...res.corners, ...res.added])
    },

    removeFace: (index) => edit((s) => {
      if (!s.faces[index]) return null
      const kept = s.faces.map((_, i) => i).filter((i) => i !== index)
      return seamsFollow(s, { ...s, faces: kept.map((i) => s.faces[i]) }, kept)
    }),

    // Everything drawn goes, placements included (their refs with them); undo brings it back.
    clearShard: () => { edit((s) => { const { refs: _r, parts: _p, facecolors: _f, ...rest } = s; return { ...rest, vertices: [], faces: [] } }); set({ selection: [], partSel: [], selectedFace: null, facePick: [] }) },

    createGroup: (name) => {
      const s = get().current()
      if (!s) return null
      const groups = groupsOf(s)
      const g = makeGroup(s, name && cleanName(name) ? freeName(groups, name) : nextName(groups), membersHeld(heldOf(get())))
      if (!g) { set({ notice: 'Nothing is held to make a group of.' }); return null }
      return edit((cur) => withGroups(cur, [...groupsOf(cur), g]), `New group: ${g.name}.`, null, { ownGroups: true }) ? g.id : null
    },

    renameGroup: (id, name) => {
      const n = cleanName(name)
      const g = groupsOf(get().current()).find((x) => x.id === id)
      if (!g || !n || n === g.name) return
      edit((cur) => withGroups(cur, groupsOf(cur).map((x) => (x.id === id ? { ...x, name: n } : x))), null, null, { ownGroups: true })
    },

    toggleGroupSelection: (id) => {
      const s = get().current()
      const g = groupsOf(s).find((x) => x.id === id)
      if (!s || !g) return
      const { selection, partSel, selectedFace } = get()
      const want = heldBy(s, g)
      if (heldState(s, g, heldOf(get())) === 'all') {
        set({
          selection: nextSelection(selection, want.selection, true),
          partSel: nextSelection(partSel, want.partSel, true),
          selectedFace: selectedFace !== null && g.faces.includes(selectedFace) ? null : selectedFace,
          facePick: [],
        })
        return
      }
      // A hidden group shows as it is taken in hand: nothing is held out of sight.
      const key = groupKey(s.id, id)
      set({
        hiddenGroups: get().hiddenGroups.filter((k) => k !== key),
        selection: nextSelection(selection, want.selection, false),
        partSel: nextSelection(partSel, want.partSel, false),
        selectedFace: null,
        facePick: [],
      })
    },

    addSelectionToGroup: (id) => {
      const g = groupsOf(get().current()).find((x) => x.id === id)
      const held = heldOf(get())
      if (!g || !canAdd(g, held)) return
      const m = membersHeld(held)
      edit((cur) => withGroups(cur, groupsOf(cur).map((x) => (x.id === id ? addMembers(x, m) : x))), `Added to ${g.name}.`, null, { ownGroups: true })
    },

    removeSelectionFromGroup: (id) => {
      const g = groupsOf(get().current()).find((x) => x.id === id)
      const held = heldOf(get())
      if (!g || !canRemove(g, held)) return
      const gone = isEmpty(removeMembers(g, allHeld(held)))
      edit((cur) => withGroups(cur, groupsOf(cur).flatMap((x) => (x.id !== id ? [x] : gone ? [] : [removeMembers(x, allHeld(held))]))), gone ? `${g.name} held nothing else, so it went. UNDO brings it back.` : `Taken out of ${g.name}.`, null, { ownGroups: true })
    },

    setGroupHidden: (id, hidden) => {
      const s = get().current()
      const g = groupsOf(s).find((x) => x.id === id)
      if (!s || !g) return
      const key = groupKey(s.id, id)
      const rest = get().hiddenGroups.filter((k) => k !== key)
      if (!hidden) { set({ hiddenGroups: rest }); return }
      // What of it is held is let go: nothing moves or goes out of sight.
      const want = heldBy(s, g)
      const pts = new Set([...g.vertices, ...g.faces.flatMap((k) => s.faces[k] ?? [])])
      const { selection, partSel, selectedFace } = get()
      const faceGoes = selectedFace !== null && (g.faces.includes(selectedFace) || (s.faces[selectedFace] ?? []).some((v) => pts.has(v)))
      set({
        hiddenGroups: [...rest, key],
        selection: selection.filter((i) => !pts.has(i)),
        partSel: nextSelection(partSel, want.partSel, true),
        selectedFace: faceGoes ? null : selectedFace,
        facePick: [],
      })
    },

    duplicateGroup: (id) => {
      const s = get().current()
      const g = groupsOf(s).find((x) => x.id === id)
      if (!s || !g) return null
      const want = heldBy(s, g)
      const clip = clipOf(s, want.selection, want.partSel)
      if (!clip) return null
      const name = copyName(groupsOf(s), g.name)
      // PASTE's own path, without touching the clipboard: on the original, held, its own group.
      const ok = putDown(clip, 'exact', undefined, { notice: `${name} put down on ${g.name}, held.`, name })
      if (!ok) return null
      const after = groupsOf(get().current())
      return after[after.length - 1]?.id ?? null
    },

    deleteGroup: (id) => {
      const g = groupsOf(get().current()).find((x) => x.id === id)
      if (!g) return
      const key = groupKey(get().currentId ?? '', id)
      if (edit((cur) => withGroups(cur, groupsOf(cur).filter((x) => x.id !== id)), `Group ${g.name} deleted. What it held stays.`, null, { ownGroups: true })) set({ hiddenGroups: get().hiddenGroups.filter((k) => k !== key) })
    },

    deleteGroupAndGeometry: (id) => {
      const s = get().current()
      const g = groupsOf(s).find((x) => x.id === id)
      if (!s || !g) return
      const hint: RemapHint = { partsGone: new Set(g.parts.filter((i) => s.parts?.[i])) }
      const done = edit((before) => {
        // Its placed objects first, references nothing places any more with them; then its points, with every face on them; then its own faces.
        const p = g.parts.length ? removeParts(before, g.parts) : before
        const gone = new Set(g.vertices.filter((i) => p.vertices[i]))
        const own = new Set(g.faces)
        const remap = new Map<number, number>()
        p.vertices.forEach((_, i) => { if (!gone.has(i)) remap.set(i, remap.size) })
        const kept = p.faces.map((_, i) => i).filter((i) => !own.has(i) && !p.faces[i].some((v) => gone.has(v)))
        const faces = kept.map((i) => p.faces[i].map((v) => remap.get(v) as number) as [number, number, number])
        const after = seamsFollow(p, { ...p, vertices: gone.size ? p.vertices.filter((_, i) => !gone.has(i)) : p.vertices, faces }, kept)
        return withGroups(after, remapGroups(before, after, groupsOf(before).filter((x) => x.id !== id), { ...hint, faceFrom: kept }))
      }, `${g.name} deleted, with everything it held. UNDO brings it back.`, null, { ownGroups: true })
      if (done) set({ selection: [], partSel: [], selectedFace: null, facePick: [], hiddenGroups: get().hiddenGroups.filter((k) => k !== groupKey(s.id, id)) })
    },

    undo: () => {
      live = null
      const { past, shards, currentId } = get()
      const i = shards.findIndex((s) => s.id === currentId)
      if (i < 0 || !past.length) return
      const list = shards.slice()
      list[i] = past[past.length - 1]
      set({ shards: list, past: past.slice(0, -1), future: [...get().future, shards[i]], selection: [], partSel: [], selectedFace: null, facePick: [], notice: null })
      save(list)
    },

    redo: () => {
      live = null
      const { future, shards, currentId } = get()
      const i = shards.findIndex((s) => s.id === currentId)
      if (i < 0 || !future.length) return
      const list = shards.slice()
      list[i] = future[future.length - 1]
      set({ shards: list, future: future.slice(0, -1), past: [...get().past, shards[i]], selection: [], partSel: [], selectedFace: null, facePick: [], notice: null })
      save(list)
    },

    exportCurrent: () => {
      const s = get().current()
      return s ? JSON.stringify(toPayload(s)) : null
    },

    /**
     * Take a shard someone pasted, or say why it cannot be taken.
     *
     * Every refusal sets `notice`, because this used to return null three
     * different ways and the caller could only guess between them. The one
     * that mattered was the empty shard: a brand new object in either client
     * is zero vertices, copying one produces a payload the format is perfectly
     * happy with, and it imported as a success that put nothing on the bench.
     * "Nothing happens" was the whole of the feedback, and it was accurate.
     *
     * An empty object is already refused when reading the feed and when
     * publishing. This is the third door and it was the one standing open.
     */
    importText: (text) => {
      let raw: unknown
      try { raw = JSON.parse(text) } catch {
        set({ notice: 'That is not JSON. Copy the whole thing, from the first { to the last }.' })
        return null
      }
      const read = fromPayload(raw, uuid())
      // Signed by nobody: no table of it counts (asYours).
      const s = read && asYours(read, false)
      if (!s) {
        set({ notice: 'That is JSON, but not an object this can read. A shard carries v, vertices, colors and faces.' })
        return null
      }
      // An object of nothing but placed others is not empty (DECK-0003 §1.9 rule 13).
      if (s.vertices.length === 0 && !s.parts?.length) {
        set({ notice: `"${s.name}" is empty: no vertices and nothing placed. Copy an object that has something in it.` })
        return null
      }
      const list = [...get().shards, s]
      set({ shards: list, currentId: s.id, viewing: null, address: null, aimKey: s.id, selection: [], partSel: [], selectedFace: null, facePick: [], past: [], future: [], notice: null })
      save(list)
      return s.id
    },

    importShard: (model, credit, id) => {
      // An id already stored is that object, here already: taking it again
      // would put two shards under one id (review of parity #33).
      if (id && get().shards.some((s) => s.id === id)) return id
      const taken = new Set(get().shards.map((s) => s.name))
      // Your own object comes back under its own name: there is no other to be a copy of.
      const name = !id && taken.has(model.name) ? `${model.name} copy` : model.name
      const pk = useNostr.getState().pubkey
      const base: ShardModel = { ...asYours(model, !!pk && model.author === pk), id: id ?? uuid(), name, vertices: model.vertices.map(cloneVertex), faces: model.faces.map((f) => [...f] as [number, number, number]), updatedAt: Date.now() }
      const copy: ShardModel = credit ? withCredit(base, credit) : base
      const list = [...get().shards, copy]
      set({ shards: list }); save(list)
      return copy.id
    },

    addShard: (given, name, id, from) => {
      if (id !== undefined && get().shards.some((s) => s.id === id)) return null
      // An import (a file, a zip): nobody signed it, so nothing it carries is trusted.
      const model = withoutImportMark(asYours(given, false))
      const made: ShardModel = { ...model, id: id ?? uuid(), name: name.slice(0, 64), vertices: model.vertices.map(cloneVertex), faces: model.faces.map((f) => [...f] as [number, number, number]), updatedAt: Date.now() }
      const copy = from === undefined ? made : withImportMark(made, from)
      const list = [...get().shards, copy]
      set({ shards: list })
      save(list)
      return { id: copy.id, saved: saveStored() }
    },

    replaceShard: (id, given, groups, from) => {
      const { shards, currentId, past, viewing } = get()
      const i = shards.findIndex((s) => s.id === id)
      if (i < 0) return Promise.resolve('missing')
      const old = shards[i]
      const made = updatedShard(old, given)
      const list = shards.slice()
      list[i] = from === undefined ? made.next : withImportMark(made.next, from)
      groups?.({ kept: made.kept, dropped: made.dropped })
      // On the bench it is an edit like any other: UNDO brings the old one back.
      if (id === currentId && !viewing) set({ shards: list, past: [...past.slice(-(HISTORY - 1)), old], future: [], selection: [], partSel: [], selectedFace: null, facePick: [] })
      else set({ shards: list })
      save(list)
      return saveStored().then((ok) => (ok ? 'saved' : 'unsaved'))
    },

    markImported: (id, from) => {
      const { shards } = get()
      const i = shards.findIndex((s) => s.id === id)
      if (i < 0) return Promise.resolve(false)
      // Bookkeeping, not an edit: updatedAt and UNDO are left as they are.
      const list = shards.slice()
      list[i] = withImportMark(shards[i], from)
      set({ shards: list })
      save(list)
      return saveStored()
    },

    current: () => get().viewing?.shard ?? get().shards.find((s) => s.id === get().currentId) ?? null,

    target: () => {
      const v = get().viewing
      if (!v) return get().current()
      return (v.own ? get().shards.find((s) => s.id === v.d) : undefined) ?? v.shard
    },
  }
})

attach({
  shards: () => useWorkshop.getState().shards,
  replace: (list) => useWorkshop.setState((s) => ({
    shards: list,
    // A shard that is gone cannot stay the one on the bench.
    currentId: s.currentId !== null && !list.some((x) => x.id === s.currentId) ? null : s.currentId,
  })),
  report: (message) => { if (useWorkshop.getState().storageError !== message) useWorkshop.setState({ storageError: message }) },
  // A shard being VIEWED (your own, read back from the feed, DECK-0003 view())
  // is not yet the one on the bench, but a remote delete of it while it is
  // only viewed would still vanish out from under the tab, and adopt() would
  // then recreate it under the same id on the next edit: a delete undone by
  // an edit that never meant to touch it. Guard the viewed id too, own only:
  // viewing a copy that is not yours names no shard of yours to protect.
  protect: () => {
    const s = useWorkshop.getState()
    if (!s.open) return null
    return s.viewing?.own ? s.viewing.d : s.currentId
  },
  notice: (message) => useWorkshop.setState({ notice: message }),
})

// Remember the model on the bench whenever it changes.
useWorkshop.subscribe((next, prev) => {
  if (next.currentId && next.currentId !== prev.currentId) {
    try { localStorage.setItem(CURRENT_KEY, next.currentId) } catch { /* private mode: this visit only */ }
  }
})

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __workshop?: unknown }).__workshop = useWorkshop
}

/**
 * Nothing hidden is ever held (GROUPS' HIDE, ONOSENDAI's rule): whatever put
 * it in hand (a tap on a stack whose other vertex is hidden, a box, ALL,
 * JOINED), it is let go as it arrives. One place, rather than in every way
 * of selecting.
 */
useWorkshop.subscribe((st, prev) => {
  if (st.hiddenGroups.length === 0) return
  if (st.selection === prev.selection && st.partSel === prev.partSel && st.selectedFace === prev.selectedFace && st.hiddenGroups === prev.hiddenGroups && st.currentId === prev.currentId && st.tool === prev.tool) return
  // LOOK draws every group, hidden or not, and this app's LOOK can hold what a
  // tap lands on: there nothing is hidden, so nothing is let go. Leaving LOOK
  // comes back here (the tool changed) and lets go of what is hidden (review of #65).
  if (st.tool === 'view') return
  const s = st.current()
  if (!s) return
  // The tapped face as it is, not as GROUPS reads it (heldOf): a hidden face is let go even with other points held.
  const held: Held = { selection: st.selection, partSel: st.partSel, selectedFaces: st.selectedFace === null ? [] : [st.selectedFace] }
  const kept = withoutHidden(held, hiddenSets(s, hiddenIn(st.hiddenGroups, s)))
  if (kept === held) return
  useWorkshop.setState({ selection: [...kept.selection], partSel: [...kept.partSel], selectedFace: kept.selectedFaces.length ? st.selectedFace : null })
})
