/**
 * faceColorsInStep.test.ts - face colors (SEAM) stay one per face through
 * every workshop edit that takes faces away or adds them (ONOSENDAI #501,
 * ported with its tests; snocrash holds one face at a time).
 *
 * `facecolors` is one entry per face, in the order `faces` gives them
 * (DECK-0003 §1.4a), and a list of any other length is a defect: sno-core
 * leaves it off the wire and draws every face from its corners, so a list
 * left one short silently loses every seam on the object, not just the one
 * face. These build a strip with a different seam on each face, take a face
 * away or add one, and check that every face still standing shows exactly the
 * color it had, on the bench, in the published event, and that UNDO and REDO
 * give back exactly what was there.
 */

import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'

import { TICKS_PER_UNIT as T, fromPayload, hexToRgb, newShard, pointKey, rgbToHex, ticksOf, toPayload, vertexAt, type ShardModel } from 'sno-core/shards'
import { BUILT_IN, hexAt } from 'sno-core/snoPalette'
import { useWorkshop } from './useWorkshop'
import { objectTemplate } from './useNostr'
import { groupsOf, makeGroup, withGroups } from '../lib/shardGroups'

const w = () => useWorkshop.getState()
const cur = (): ShardModel => w().current()!
const RED = hexAt(BUILT_IN, 238)
const BLUE = hexAt(BUILT_IN, 239)
const GREEN = hexAt(BUILT_IN, 246)
const GOLD = hexAt(BUILT_IN, 40)
const WHITE = hexAt(BUILT_IN, 225)

/**
 * A flat strip two units long on the floor, two quads of two triangles, every
 * corner white and every face its own seam:
 *
 *   3---4---5
 *   | \ | \ |
 *   0---1---2
 */
function strip(): ShardModel {
  const at = (x: number, z: number) => vertexAt([x * T, 0, z * T], hexToRgb(WHITE))
  const s: ShardModel = {
    ...newShard('Strip'),
    mode: 'solid',
    vertices: [at(0, 0), at(1, 0), at(2, 0), at(0, 1), at(1, 1), at(2, 1)],
    faces: [[0, 1, 4], [0, 4, 3], [1, 2, 5], [1, 5, 4]],
    facecolors: [RED, BLUE, GREEN, GOLD].map(hexToRgb),
  }
  useWorkshop.setState({ shards: [s], currentId: s.id, viewing: null, selection: [], partSel: [], selectedFace: null, facePick: [], clip: null, past: [], future: [], notice: null, color: hexToRgb(WHITE), level: 0, stampKind: 'block', stampSize: 1, stampFacing: 0 })
  return s
}

/** A face by where its corners stand, in order, so it is the same face after the vertices renumber. */
const where = (s: ShardModel, f: [number, number, number]): string => f.map((i) => pointKey(ticksOf(s.vertices[i]))).join(' ')

/** Each face's seam, by where it stands. Fails when the list is out of step, which is the bug. */
function seams(s: ShardModel): Map<string, string> {
  expect(s.facecolors).toBeDefined()
  expect(s.facecolors).toHaveLength(s.faces.length)
  return new Map(s.faces.map((f, i) => [where(s, f), rgbToHex(s.facecolors![i])]))
}

/** The seams again after the shard has been to the wire and back. */
function onTheWire(s: ShardModel): Map<string, string> {
  const payload = toPayload(s)
  expect(payload.facecolors).toBeDefined()
  const back = fromPayload(JSON.parse(JSON.stringify(payload)), 'x')
  expect(back).not.toBeNull()
  return seams(back!)
}

/** The seams in the event PUBLISH signs, read back as any reader reads it. */
function published(s: ShardModel): Map<string, string> {
  const back = fromPayload(JSON.parse(objectTemplate(s, 1).content), 'x')
  expect(back).not.toBeNull()
  return seams(back!)
}

/** Every face that was there before and still is shows the color it had, on the bench, on the wire and in what is published. */
function keptSeams(before: ShardModel, after: ShardModel): void {
  const was = seams(before)
  const now = seams(after)
  const wire = onTheWire(after)
  const pub = published(after)
  for (const [k, hex] of now) {
    if (!was.has(k)) continue
    expect(hex).toBe(was.get(k))
    expect(wire.get(k)).toBe(was.get(k))
    expect(pub.get(k)).toBe(was.get(k))
  }
}

/** UNDO gives back exactly the shard before the edit, and REDO exactly the one after. */
function undoRedoExact(before: ShardModel, after: ShardModel): void {
  w().undo()
  expect(cur().faces).toEqual(before.faces)
  expect(cur().facecolors).toEqual(before.facecolors)
  expect(cur().vertices).toEqual(before.vertices)
  expect(toPayload(cur())).toEqual(toPayload(before))
  w().redo()
  expect(cur().faces).toEqual(after.faces)
  expect(cur().facecolors).toEqual(after.facecolors)
  expect(toPayload(cur())).toEqual(toPayload(after))
}

beforeEach(() => { strip() })

describe('taking faces away', () => {
  it('deleting a middle face leaves every other face\'s color unchanged', () => {
    const before = cur()
    w().removeFace(1)
    const after = cur()
    expect(after.faces).toHaveLength(3)
    // Out of step, the wire carried no seams at all: every face lost its color, not just this one.
    expect(toPayload(after).facecolors).toEqual([238, 246, 40])
    keptSeams(before, after)
    expect([...seams(after).values()]).toEqual([RED, GREEN, GOLD])
    undoRedoExact(before, after)
  })

  it('DELETE on the held face (deleteSelectedFace) keeps them too; UNDO puts the face back with its own color, REDO takes it again', () => {
    const before = cur()
    useWorkshop.setState({ selectedFace: 2 })
    w().deleteSelectedFace()
    const after = cur()
    keptSeams(before, after)
    expect([...seams(after).values()]).toEqual([RED, BLUE, GOLD])
    undoRedoExact(before, after)
    w().undo()
    expect([...seams(cur()).values()]).toEqual([RED, BLUE, GREEN, GOLD])
  })

  it('deleting points takes the faces on them and keeps the rest\'s colors, through the renumbering', () => {
    const before = cur()
    // Point 2 stands on face 2 only; point 0 on faces 0 and 1.
    useWorkshop.setState({ selection: [0, 2] })
    w().deleteSelected()
    const after = cur()
    expect(after.vertices).toHaveLength(4)
    expect(after.faces).toHaveLength(1)
    keptSeams(before, after)
    expect([...seams(after).values()]).toEqual([GOLD])
    undoRedoExact(before, after)
  })

  it('deleting one point keeps the colors of the three faces that do not touch it', () => {
    const before = cur()
    useWorkshop.setState({ selection: [2] })
    w().deleteSelected()
    const after = cur()
    expect(after.faces).toHaveLength(3)
    keptSeams(before, after)
    expect([...seams(after).values()]).toEqual([RED, BLUE, GOLD])
    undoRedoExact(before, after)
  })

  it('CUT keeps the colors of what stays', () => {
    const before = cur()
    useWorkshop.setState({ selection: [0] })
    w().cutSelection()
    const after = cur()
    expect(after.faces).toHaveLength(2)
    keptSeams(before, after)
    undoRedoExact(before, after)
  })

  it('a group\'s DELETE CONTENTS keeps the colors of the faces it did not hold', () => {
    // A group of point 5 and face 0: point 5 takes faces 2 and 3 with it, the group's own face 0 goes too.
    useWorkshop.setState((st) => ({ shards: st.shards.map((x) => withGroups(x, [makeGroup(x, 'Corner', { vertices: [5], faces: [0], parts: [] })!])) }))
    const before = cur()
    w().deleteGroupAndGeometry(groupsOf(before)[0].id)
    const after = cur()
    expect(after.faces).toHaveLength(1)
    keptSeams(before, after)
    expect([...seams(after).values()]).toEqual([BLUE])
    undoRedoExact(before, after)
    w().undo()
    expect(groupsOf(cur())).toHaveLength(1)
  })
})

describe('adding faces', () => {
  it('FILL keeps every color, and the new face takes the flat average of its corners, as PASTE does', () => {
    useWorkshop.setState({ color: hexToRgb(RED) })
    w().addVertex([0, 0, 2 * T])
    const before = cur()
    useWorkshop.setState({ selection: [3, 4, 6] })
    w().fillSelection()
    const after = cur()
    expect(after.faces).toHaveLength(5)
    keptSeams(before, after)
    // Two white corners and a red one: the average, not any one corner's color.
    const corners = after.faces[4].map((i) => after.vertices[i].c)
    after.facecolors![4].forEach((n, k) => expect(n).toBeCloseTo((corners[0][k] + corners[1][k] + corners[2][k]) / 3, 9))
    expect(rgbToHex(after.facecolors![4])).not.toBe(WHITE)
    expect(rgbToHex(after.facecolors![4])).not.toBe(RED)
    undoRedoExact(before, after)
  })

  it('a face picked corner by corner keeps every color', () => {
    w().addVertex([0, 0, 2 * T])
    const before = cur()
    useWorkshop.setState({ tool: 'face', facePick: [] })
    w().pickForFace(3); w().pickForFace(4); w().pickForFace(6)
    w().fill()
    const after = cur()
    expect(after.faces).toHaveLength(5)
    keptSeams(before, after)
  })

  it('a stamp keeps every color, and its own faces take its color', () => {
    const before = cur()
    useWorkshop.setState({ color: hexToRgb(RED) })
    w().placeStamp([5 * T, 0, 5 * T])
    const after = cur()
    expect(after.faces.length).toBeGreaterThan(4)
    keptSeams(before, after)
    after.facecolors!.slice(4).forEach((c) => expect(rgbToHex(c)).toBe(RED))
    undoRedoExact(before, after)
  })

  it('a stamp that culls a shared wall keeps the colors of the faces it did not cull', () => {
    useWorkshop.setState({ shards: [{ ...newShard('Blocks'), id: 'b' }], currentId: 'b' })
    w().placeStamp([0, 0, 0])
    const one = cur()
    one.faces.forEach((_, i) => w().colorFace(i, hexToRgb(hexAt(BUILT_IN, (i * 8) % 192))))
    const before = cur()
    // On the -X side, so the wall culled from the first block sits in the
    // middle of its faces, not at the end: a map that took the first n faces
    // for the old ones would hand the faces after it their neighbours' colors.
    useWorkshop.setState({ color: hexToRgb(RED) })
    w().placeStamp([-T, 0, 0])
    const after = cur()
    // The wall the two blocks share went from both: two of the first block's faces among them.
    expect(after.faces.length).toBe(2 * one.faces.length - 4)
    keptSeams(before, after)
    const kept = one.faces.length - 2
    after.facecolors!.slice(kept).forEach((c) => expect(rgbToHex(c)).toBe(RED))
    undoRedoExact(before, after)
  })
})

describe('when there is nothing left to keep in step', () => {
  it('the list goes with the last face, so a later FILL does not seam the object for good', () => {
    for (let n = 0; n < 4; n++) w().removeFace(0)
    expect(cur().faces).toHaveLength(0)
    expect(cur().facecolors).toBeUndefined()
    useWorkshop.setState({ selection: [0, 1, 3] })
    w().fillSelection()
    const after = cur()
    expect(after.faces).toHaveLength(1)
    expect(after.facecolors).toBeUndefined()
    expect(toPayload(after).facecolors).toBeUndefined()
  })

  it('the list goes when every point is deleted, too', () => {
    useWorkshop.setState({ selection: [0, 1, 2, 3, 4, 5] })
    w().deleteSelected()
    expect(cur().faces).toHaveLength(0)
    expect(cur().facecolors).toBeUndefined()
  })
})

describe('an object an older build left out of step', () => {
  // What removeFace(1) used to leave: three faces, four colors, BLUE's entry
  // still there, so GREEN and GOLD each sit one place late.
  function damaged(): ShardModel {
    const s = strip()
    const hurt: ShardModel = { ...s, faces: [s.faces[0], s.faces[2], s.faces[3]] }
    useWorkshop.setState({ shards: [hurt] })
    return hurt
  }

  it('a FILL that brings the lengths level again does not hand each face its neighbour\'s color', () => {
    damaged()
    useWorkshop.setState({ selection: [0, 3, 4] })
    w().fillSelection()
    const after = cur()
    expect(after.faces).toHaveLength(4)
    // Drawn from its corners, as every reader already drew it, rather than [RED, BLUE, GREEN, GOLD] on the wrong faces.
    expect(after.facecolors).toBeUndefined()
    expect(toPayload(after).facecolors).toBeUndefined()
  })

  it('a delete does not carry the stale list on either', () => {
    damaged()
    w().removeFace(0)
    expect(cur().facecolors).toBeUndefined()
  })

  it('a stamp does not either', () => {
    damaged()
    w().placeStamp([5 * T, 0, 5 * T])
    expect(cur().facecolors).toBeUndefined()
  })
})
