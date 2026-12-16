/**
 * animFacing.test.tsx - FOLLOW PATH's FACING in the MOTION sheet (DECK-0003
 * §1.14, Facing a path; ONOSENDAI #1225's workshop/__tests__/animEditor
 * cases, ported 2026-12-16): ALIGN TO PATH writes a `face` entry after the
 * path, UPRIGHT is greyed until ALIGN is on, ALIGN off clears UPRIGHT, the
 * facing takes one of the four entries, and only a path has the row, which
 * stands after START and before the path's POINTS, as in ONOSENDAI.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const { mount, textOf } = await import('../test/elementRoot')
const { AnimEditor } = await import('./AnimEditor')
const { useWorkshop } = await import('../store/useWorkshop')
const { useAnimPreview } = await import('../store/animPreview')
const { newShard, toPayload } = await import('sno-core/shards')
const EDITOR = (await import('./AnimEditor.tsx?raw')).default as string

const anim = (): unknown => (JSON.parse(JSON.stringify(toPayload(useWorkshop.getState().current()!))) as { anim?: unknown }).anim
const PATH = ['path', 1, 60, 0, [600, 0, 0, 1], [0, 0, 0, 1]]

beforeEach(() => {
  vi.stubGlobal('window', globalThis)
  const s = { ...newShard('Car'), mode: 'solid' as const, vertices: [{ p: [0, 0, 0] as [number, number, number], c: [0, 0, 1] as [number, number, number] }, { p: [1, 0, 0] as [number, number, number], c: [0, 0, 1] as [number, number, number] }, { p: [0, 0, 1] as [number, number, number], c: [0, 0, 1] as [number, number, number] }], faces: [[0, 1, 2]] as Array<[number, number, number]> }
  useWorkshop.setState({ shards: [s], currentId: s.id, past: [], future: [], selection: [], partSel: [], tool: 'view' })
  useAnimPreview.getState().stop()
})
afterEach(() => {
  useAnimPreview.getState().stop()
  vi.unstubAllGlobals()
})

describe('FOLLOW PATH\'s FACING', () => {
  it('UPRIGHT is greyed until ALIGN TO PATH is on, and ALIGN off clears it', async () => {
    const m = await mount(<AnimEditor />)
    await m.press('FOLLOW PATH')
    // The preset is sized for the object; read the path it wrote.
    const path = (anim() as unknown[])[0]
    expect((path as unknown[])[0]).toBe('path')
    expect(m.buttons('UPRIGHT')[0].props.disabled).toBe(true)
    expect(m.buttons('ALIGN TO PATH')[0].props['aria-pressed']).toBe(false)
    await m.press('ALIGN TO PATH')
    expect(anim()).toEqual([path, ['face', 'path']])
    expect(m.buttons('ALIGN TO PATH')[0].props['aria-pressed']).toBe(true)
    expect(m.buttons('UPRIGHT')[0].props.disabled).toBe(false)
    await m.press('UPRIGHT')
    expect(anim()).toEqual([path, ['face', 'upright']])
    expect(m.buttons('UPRIGHT')[0].props['aria-pressed']).toBe(true)
    await m.press('ALIGN TO PATH')
    expect(anim()).toEqual([path])
    expect(m.buttons('UPRIGHT')[0].props.disabled).toBe(true)
    expect(m.buttons('UPRIGHT')[0].props['aria-pressed']).toBe(false)
    // Each press is one undoable step.
    expect(useWorkshop.getState().past).toHaveLength(4)
    // The face entry is read, not counted as an entry that cannot be read.
    await m.press('ALIGN TO PATH')
    expect(m.says('cannot be read')).toBe(false)
    await m.unmount()
  })

  it('only a path has the row, and the facing takes one of the four', async () => {
    const m = await mount(<AnimEditor />)
    await m.press('FOLLOW PATH')
    await m.press('ALIGN TO PATH')
    await m.press('SPIN')
    expect(m.buttons('ALIGN TO PATH')).toHaveLength(1)
    await m.press('BOB')
    expect(m.buttons('PENDULUM')[0].props.disabled).toBe(true)
    expect(m.says('Up to 4 motions, and facing a path takes one')).toBe(true)
    // ALIGN stays pressable while on, to turn it off; then a fourth motion fits again.
    expect(m.buttons('ALIGN TO PATH')[0].props.disabled).toBeFalsy()
    await m.press('ALIGN TO PATH')
    expect(m.buttons('PENDULUM')[0].props.disabled).toBeFalsy()
    await m.unmount()
  })

  it('ALIGN TO PATH greys like the presets when the four are full, and wakes when one goes', async () => {
    const m = await mount(<AnimEditor />)
    for (const p of ['FOLLOW PATH', 'SPIN', 'BOB', 'PENDULUM']) await m.press(p)
    expect(m.buttons('ALIGN TO PATH')[0].props.disabled).toBe(true)
    expect(m.buttons('SPIN')[0].props.disabled).toBe(true)
    const remove = m.all().find((h) => h.type === 'button' && h.props['aria-label'] === 'Remove PENDULUM')
    expect(remove).toBeDefined()
    ;(remove!.props.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 20))
    expect(m.buttons('ALIGN TO PATH')[0].props.disabled).toBeFalsy()
    await m.unmount()
  })

  it('an object with a facing path from elsewhere shows it lit', async () => {
    useWorkshop.getState().setAnim([PATH, ['face', 'upright']])
    const m = await mount(<AnimEditor />)
    expect(m.buttons('ALIGN TO PATH')[0].props['aria-pressed']).toBe(true)
    expect(m.buttons('UPRIGHT')[0].props['aria-pressed']).toBe(true)
    expect(textOf(m.all()[0])).not.toContain('cannot be read')
    await m.unmount()
  })

  it('stands after START and before the path\'s POINTS, as ONOSENDAI\'s does, with its words', () => {
    const start = EDITOR.indexOf('aria-label="Start"')
    const facing = EDITOR.indexOf('aria-label="Facing"')
    const points = EDITOR.indexOf('<PathPoints m={m}')
    expect(start).toBeGreaterThan(-1)
    expect(facing).toBeGreaterThan(start)
    expect(points).toBeGreaterThan(facing)
    expect(EDITOR).toContain('>FACING</span>')
    expect(EDITOR).toContain('>ALIGN TO PATH</button>')
    expect(EDITOR).toContain('>UPRIGHT</button>')
    expect(EDITOR).not.toContain('—')
  })
})
