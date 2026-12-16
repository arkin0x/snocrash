/**
 * moveHandlesDrag.test.tsx - a drag on a move handle (review of #67): one
 * UNDO for the whole drag, also on an object opened from the feed, whose
 * first step makes it yours; a drag out past the grid's edge and back ends
 * where it began, since only steps that land count; a press that does not
 * travel is one step. And BY SIZE stays out of LOOK, where this app can still
 * move what is held by the keys.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type Host } from '../test/elementRoot'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const { mount } = await import('../test/elementRoot')
const { MoveHandles } = await import('./shell/MoveHandles')
const { reportHandles } = await import('./benchAxes')
const { useWorkshop } = await import('../store/useWorkshop')
const { newShard, ticksOf, TICKS_PER_UNIT: T } = await import('sno-core/shards')

const cls = (h: Host): string => String(h.props.className ?? '')

/** A 2-unit block with its low corner at x0 units, on a grid of `extent`. */
function block(x0: number, extent: number) {
  const s = newShard('Block')
  const vertices: Array<{ p: [number, number, number]; c: [number, number, number] }> = []
  for (const x of [x0, x0 + 2]) for (const y of [0, 2]) for (const z of [0, 2]) vertices.push({ p: [x, y, z], c: [1, 1, 1] })
  return { ...s, extent, vertices }
}
const minX = (): number => Math.min(...useWorkshop.getState().current()!.vertices.map((v) => ticksOf(v)[0]))

/** Mounts the handles with a frame where one unit of X is 10px to the right, and returns the +X knob's handlers. */
async function handles() {
  const m = await mount(<MoveHandles />)
  // The test renderer's hosts have no style or attributes: give them some, so the frame can be drawn.
  for (const h of m.all()) Object.assign(h, { style: {}, setAttribute: () => {}, clientWidth: 1000, clientHeight: 800 })
  reportHandles({ center: [500, 400], perUnit: [[10, 0], [0, -10], [-7, 7]] })
  const knob = m.all().find((h) => cls(h).includes('ws__handle--x'))!
  const ev = (x: number) => ({ pointerType: 'mouse', button: 0, pointerId: 1, clientX: x, clientY: 0, type: 'pointermove', preventDefault: () => {}, stopPropagation: () => {}, currentTarget: { setPointerCapture: () => {} } })
  const p = knob.props as Record<string, (e: unknown) => void>
  return {
    m,
    down: () => p.onPointerDown(ev(0)),
    to: (x: number) => p.onPointerMove(ev(x)),
    up: (x: number) => p.onPointerUp({ ...ev(x), type: 'pointerup' }),
  }
}

let mounted: { unmount: () => Promise<void> | void } | null = null
beforeEach(() => {
  const s = block(0, 8)
  useWorkshop.setState({ open: true, shards: [s], currentId: s.id, viewing: null, tool: 'select', selection: [0, 1, 2, 3, 4, 5, 6, 7], partSel: [], selectedFace: null, facePick: [], past: [], future: [], division: 1, stepBySize: false, notice: null })
})
afterEach(async () => { await mounted?.unmount(); mounted = null; reportHandles(null) })

describe('a drag on a move handle', () => {
  it('moves in grid steps and is one UNDO', async () => {
    const h = await handles(); mounted = h.m
    h.down(); h.to(12); h.to(25); h.to(41); h.up(41)
    expect(minX()).toBe(4 * T)
    expect(useWorkshop.getState().past).toHaveLength(1)
    useWorkshop.getState().undo()
    expect(minX()).toBe(0)
  })

  it('out past the grid\'s edge and back ends where it began', async () => {
    const h = await handles(); mounted = h.m
    // The block runs 0..2 on a grid of 8: four steps fit, then the edge.
    h.down(); h.to(100); h.to(300); h.to(0); h.up(0)
    expect(minX()).toBe(0)
    h.down(); h.to(300); h.up(300)
    expect(minX()).toBe(6 * T)
  })

  it('a press that does not travel is one step', async () => {
    const h = await handles(); mounted = h.m
    h.down(); h.up(1)
    expect(minX()).toBe(T)
  })

  it('on an object opened from the feed, the first step makes it yours and the drag is still one UNDO', async () => {
    const theirs = { ...block(0, 8), id: 'feed-copy', author: 'f'.repeat(64) }
    useWorkshop.setState({ viewing: { shard: theirs, d: 'feed-copy', own: false } })
    const h = await handles(); mounted = h.m
    h.down(); h.to(10); h.to(20); h.to(30); h.up(30)
    const st = useWorkshop.getState()
    expect(st.viewing).toBeNull()
    expect(minX()).toBe(3 * T)
    expect(st.past).toHaveLength(1)
    st.undo()
    expect(minX()).toBe(0)
  })
})

describe('BY SIZE and LOOK', () => {
  it('steps by the snap in LOOK, and turns about the points there', () => {
    useWorkshop.getState().setStepBySize(true)
    expect(useWorkshop.getState().moveStep(0)).toBe(2 * T)
    useWorkshop.setState({ tool: 'view' })
    expect(useWorkshop.getState().moveStep(0)).toBe(T)
    useWorkshop.getState().setStepBySize(false)
  })
})
