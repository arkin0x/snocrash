/**
 * originPortal.test.tsx - LINE UP WITH BLOCKS (DECK-0003 §1.21) and PORTAL
 * (§1.20), ONOSENDAI's rows (2026-12-16): a new object is written with
 * "origin": "corner"; an object already made, a copy and an import keep what
 * they say; the switches write and take away exactly the field; the payload
 * carries it; and the rows press the store.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type Host, type Mounted } from '../test/elementRoot'

// Radix's switch reaches for the DOM (HTMLFormElement), which this root has none of: a plain stand-in with the same props.
vi.mock('../ui/Switch', () => ({
  Switch: (props: Record<string, unknown>) => <button type="button" {...props} />,
  Field: ({ children }: { children: unknown }) => <>{children}</>,
}))

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { newShard, toPayload, type ShardModel } from 'sno-core/shards'
import { useWorkshop } from './useWorkshop'
import { isPortal, withPortalFlag } from '../lib/portal'
import { originIsCorner } from '../lib/shardOrigin'
import { LineUpRow, PortalRow } from '../ui/sheets/ShardSheet'

const w = useWorkshop.getState
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 5))
const all = (m: Mounted): Host[] => m.all()
const byLabel = (m: Mounted, label: string): Host | undefined => all(m).find((h) => h.props['aria-label'] === label)
const byText = (m: Mounted, text: string): Host | undefined => all(m).find((h) => h.type === 'button' && h.props.children === text)

beforeEach(() => {
  useWorkshop.setState({ shards: [], currentId: null, viewing: null, past: [], future: [], notice: null })
})

describe('a new object lines up with blocks', () => {
  it('create() writes "origin": "corner", and the payload carries it', () => {
    w().create('fresh')
    const s = w().current()!
    expect(originIsCorner(s)).toBe(true)
    expect((toPayload(s) as unknown as Record<string, unknown>).origin).toBe('corner')
  })

  it('an object already made keeps having no field', () => {
    const old: ShardModel = { ...newShard('old'), vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }] }
    useWorkshop.setState({ shards: [old], currentId: old.id })
    w().setOpacity(50)
    expect(originIsCorner(w().current())).toBe(false)
    expect('origin' in (toPayload(w().current()!) as unknown as Record<string, unknown>)).toBe(false)
  })

  it('a word this app does not know is kept as found', () => {
    const odd: ShardModel = { ...newShard('odd'), extra: { origin: 'centre-top' } }
    useWorkshop.setState({ shards: [odd], currentId: odd.id })
    w().setOpacity(50)
    expect(w().current()!.extra?.origin).toBe('centre-top')
    expect(originIsCorner(w().current())).toBe(false)
  })
})

describe('the switches', () => {
  it('LINE UP off takes the field away, on writes "corner", each one undo step', () => {
    w().create('s')
    w().setLineUp(false)
    expect(w().current()!.extra?.origin).toBeUndefined()
    expect(w().past.length).toBe(1)
    w().setLineUp(false)
    expect(w().past.length).toBe(1)
    w().setLineUp(true)
    expect(w().current()!.extra?.origin).toBe('corner')
    w().undo()
    expect(originIsCorner(w().current())).toBe(false)
  })

  it('PORTAL on writes portal: true, off takes it away, never false', () => {
    w().create('p')
    w().setPortal(true)
    expect(isPortal(w().current())).toBe(true)
    expect((toPayload(w().current()!) as unknown as Record<string, unknown>).portal).toBe(true)
    w().setPortal(false)
    expect(w().current()!.extra?.portal).toBeUndefined()
    expect('portal' in (toPayload(w().current()!) as unknown as Record<string, unknown>)).toBe(false)
  })

  it('a portal that is not exactly true is not a portal', () => {
    for (const v of [false, 1, 'true', [], {}, null]) expect(isPortal({ extra: { portal: v } })).toBe(false)
    const s = withPortalFlag(newShard('x'), false)
    expect(s.extra?.portal).toBeUndefined()
  })

  it('on an object opened from the feed, a switch that changes nothing adopts nothing', () => {
    const theirs: ShardModel = { ...newShard('theirs'), vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }] }
    useWorkshop.setState({ viewing: { shard: theirs, d: 'd1', own: false } })
    w().setLineUp(false)
    w().setPortal(false)
    expect(w().viewing).not.toBeNull()
    w().setPortal(true)
    expect(w().viewing).toBeNull()
    expect(isPortal(w().current())).toBe(true)
  })
})

describe('the rows', () => {
  it('LINE UP WITH BLOCKS shows the object\'s setting and switches it', async () => {
    w().create('r')
    const m = await mount(<LineUpRow />)
    const sw = all(m).find((h) => h.props.id === 'ws-line-up')!
    expect(sw.props.checked).toBe(true)
    ;(sw.props.onCheckedChange as (v: boolean) => void)(false)
    await settle()
    expect(originIsCorner(w().current())).toBe(false)
    expect(all(m).find((h) => h.props.id === 'ws-line-up')!.props.checked).toBe(false)
    await m.unmount()
  })

  it('PORTAL OFF and ON press the store; the line under it keeps its place', async () => {
    w().create('r')
    const m = await mount(<PortalRow />)
    expect(byLabel(m, 'Portal')).toBeDefined()
    ;(byText(m, 'ON')!.props.onClick as () => void)()
    await settle()
    expect(isPortal(w().current())).toBe(true)
    expect(byText(m, 'ON')!.props['aria-pressed']).toBe(true)
    const line = all(m).find((h) => h.props.className === 'ws__explain')!
    expect((line.props.style as { visibility: string }).visibility).toBe('visible')
    ;(byText(m, 'OFF')!.props.onClick as () => void)()
    await settle()
    expect(isPortal(w().current())).toBe(false)
    await m.unmount()
  })
})
