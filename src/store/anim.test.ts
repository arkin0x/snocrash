/**
 * anim.test.ts - the workshop's MOTION (DECK-0003 §1.14): setAnim is one
 * undoable step that stores only what a reader reads, canonically; none
 * removes the field; what is published carries it; the bench's preview clock
 * plays, pauses and scrubs; the preview stops on another tool; and a path
 * that faces its travel (§1.14, Facing a path) is stored, published, read
 * back and drawn turned, as the bench and the feed's objects play it
 * (scene/animMotion.tsx: motionPose and composeRender).
 */

import { beforeEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { fromPayload, newShard, toPayload, type ShardModel } from 'sno-core/shards'
import { animOf, composeRender, motionPose, newPose, phaseAt } from 'sno-core/anim'
import { useWorkshop } from './useWorkshop'
import { useAnimPreview } from './animPreview'
import { benchClock } from '../ui/Bench'

const w = () => useWorkshop.getState()
const cur = () => w().current() as ShardModel
const wire = () => JSON.parse(JSON.stringify(toPayload(cur()))) as Record<string, unknown>

beforeEach(() => {
  const s: ShardModel = { ...newShard('Hoop'), mode: 'solid', vertices: [{ p: [0, 0, 0], c: [0, 0, 1] }, { p: [1, 0, 0], c: [0, 0, 1] }, { p: [0, 0, 1], c: [0, 0, 1] }], faces: [[0, 1, 2]] }
  useWorkshop.setState({ shards: [s], currentId: s.id, past: [], future: [], selection: [], partSel: [], tool: 'view' })
  useAnimPreview.getState().stop()
})

describe('MOTION', () => {
  it('sets motions in one undoable step, canonically', () => {
    w().setAnim([['turn', 'y', 2, 40, 0]])
    expect(wire().anim).toEqual([['turn', 'y', 1, 20, 0]])
    expect(w().past).toHaveLength(1)
    w().undo()
    expect(wire()).not.toHaveProperty('anim')
  })

  it('stores nothing a reader would ignore, and none removes the field', () => {
    w().setAnim([['turn', 'y', 1, 20, 0], ['spin', 'y', 1, 1, 0], ['turn', 'y', 9, 1, 0]])
    expect(wire().anim).toEqual([['turn', 'y', 1, 20, 0]])
    w().setAnim(undefined)
    expect(wire()).not.toHaveProperty('anim')
  })

  it('is no step when nothing changes', () => {
    w().setAnim([['turn', 'y', 1, 20, 0]])
    w().setAnim([['turn', 'y', 1, 20, 0]])
    expect(w().past).toHaveLength(1)
  })

  it('is what the published payload carries, and reads back', () => {
    w().setAnim([['lift', 'y', 1440, 25, 1, 20, 0]])
    const back = fromPayload(wire(), 'x')!
    expect(animOf(back).map((m) => m.word)).toEqual(['lift'])
  })
})

describe('a path that faces its travel', () => {
  // A square driven nose first every twenty seconds: +X, -Z, -X, +Z (the spec's car).
  const CAR = ['path', 1, 20, 0, [1920, 0, 0, 1], [1920, 0, -1920, 1], [0, 0, -1920, 1], [0, 0, 0, 1]]
  const T0 = 1_795_132_800
  /** Where the nose, one unit ahead of the origin, is drawn at Unix time t, in ticks: the matrix AnimGroups writes. */
  const nose = (s: ShardModel, t: number): number[] => {
    const motions = animOf(s)
    const poses = motions.map((m) => motionPose(m, phaseAt(m, t), newPose()))
    const e = new Array<number>(16)
    composeRender(poses, poses.length, e)
    return [0, 1, 2].map((k) => (e[8 + k] * -1 + e[12 + k]) * 120)
  }

  it('is stored and published right after its path, and reads back with its facing', () => {
    w().setAnim([CAR, ['face', 'path']])
    expect(wire().anim).toEqual([CAR, ['face', 'path']])
    const back = fromPayload(wire(), 'x')!
    expect(animOf(back).map((m) => [m.word, m.face])).toEqual([['path', 'path']])
  })

  it('plays nose first, where the same path without it travels sideways', () => {
    w().setAnim([CAR, ['face', 'path']])
    const faced = nose(fromPayload(wire(), 'x')!, T0 + 2.5)
    w().setAnim([CAR])
    const plain = nose(fromPayload(wire(), 'x')!, T0 + 2.5)
    // A quarter of the first leg (+X): turned, the nose leads along +X; unturned, it still points -Z.
    ;[1080, 0, 0].forEach((v, k) => expect(faced[k]).toBeCloseTo(v, 5))
    ;[960, 0, -120].forEach((v, k) => expect(plain[k]).toBeCloseTo(v, 5))
  })
})

describe('the bench preview clock', () => {
  const shared = { t: 1_795_132_801.5, version: 3, nowS: 9, chosen: false }
  it('plays on the world clock, holds a pause, and scrubs through the longest cycle as a time chosen by hand', () => {
    w().setAnim([['turn', 'y', 1, 6, 0], ['slide', 'x', 120, 1, 2, 0]])
    expect(benchClock(shared)).toMatchObject({ t: shared.t, chosen: false })
    useAnimPreview.setState({ on: true, playing: false, frozen: 1000, scrub: null })
    expect(benchClock(shared).t).toBe(1000)
    useAnimPreview.getState().setScrub(0.5)
    expect(benchClock(shared)).toMatchObject({ t: 3, chosen: true, version: 3 })
  })
  it('stops on another tool', () => {
    useAnimPreview.getState().play()
    w().setTool('select')
    expect(useAnimPreview.getState().on).toBe(false)
  })
})
