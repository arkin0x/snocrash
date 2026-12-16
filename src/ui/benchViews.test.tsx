/**
 * benchViews.test.tsx - the bench's views and framing, ONOSENDAI's workshop
 * redesign phase 1 (ported 2026-12-16): the view ball's menu asks for HOME,
 * FIT, TOP, FRONT and SIDE, and a view picked puts the menu away; LOOK's
 * strip has FIT beside HOME; and the bench frames the object in the part of
 * the screen the bars and a sheet leave (benchAxes frameOffset, frameZoom),
 * keeping the scale it always had at rest. ONOSENDAI's framing cases from
 * workshop/__tests__/workshopShell.test.tsx.
 */

import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { type Host } from '../test/elementRoot'

// Nothing here draws: the compass and the ball are WebGL and pointer capture.
vi.mock('./Compass3D', () => ({ Compass3D: () => null }))
vi.mock('./OrbitSphere', () => ({ OrbitSphere: () => null }))
// Radix's switch reaches for the DOM's form classes, which this renderer has none of.
vi.mock('./Switch', () => ({ Field: ({ children }: { children: unknown }) => children, Switch: () => null }))

const { mount, textOf } = await import('../test/elementRoot')
const { ViewBall } = await import('./shell/ViewBall')
const { Strip } = await import('./shell/Strip')
const { useWorkshop } = await import('../store/useWorkshop')
const { VIEW_DIRS, frameOffset, frameZoom, useBenchView } = await import('./benchAxes')
const { DOT_MIN_PX, dotRadiusPx, perPixelAt1 } = await import('./handleDots')
const { minDistanceFor } = await import('./benchReach')
const BENCH = (await import('./Bench.tsx?raw')).default as string
const WORKSHOP = (await import('./Workshop.tsx?raw')).default as string

const buttons = (all: Host[]): Host[] => all.filter((h) => h.type === 'button')

describe('the view ball\'s menu', () => {
  it('asks for HOME, FIT, TOP, FRONT and SIDE, and a view picked puts the menu away', async () => {
    let closed = 0
    const m = await mount(<ViewBall open onToggle={() => {}} onClose={() => { closed++ }} />)
    const words = buttons(m.all()).map((b) => textOf(b))
    for (const w of ['HOME', 'FIT', 'TOP', 'FRONT', 'SIDE', 'RESET']) expect(words).toContain(w)
    for (const kind of ['top', 'front', 'side', 'fit', 'home'] as const) {
      const b = buttons(m.all()).find((h) => textOf(h) === kind.toUpperCase())!
      ;(b.props.onClick as () => void)()
      expect(useBenchView.getState().request?.kind).toBe(kind)
    }
    expect(closed).toBe(5)
    await m.unmount()
  })
  it('looks down each axis from the side HOME opens on, TOP a hair off the vertical', () => {
    expect(VIEW_DIRS.top[1]).toBe(1)
    expect(VIEW_DIRS.top[2]).toBeGreaterThan(0)
    expect(VIEW_DIRS.front).toEqual([0, 0, 1])
    expect(VIEW_DIRS.side).toEqual([1, 0, 0])
  })
  it('turns the camera for each kind in the bench, FIT and HOME from the sphere Reach measures', () => {
    expect(BENCH).toContain("request.kind === 'fit'")
    expect(BENCH).toContain('VIEW_DIRS[request.kind]')
    expect(BENCH).toContain('<ViewDriver sphere={sphere} />')
    expect(BENCH).toContain('<Reach sphere={sphere} />')
  })
})

describe('LOOK\'s strip', () => {
  it('has FIT beside HOME', () => {
    useWorkshop.setState({ tool: 'view', selection: [], partSel: [], selectedFace: null })
    const html = renderToStaticMarkup(<Strip onMore={() => {}} moreBadge={0} />)
    expect(html).toContain('<span>HOME</span>')
    expect(html).toContain('<span>FIT</span>')
    expect(html.indexOf('<span>HOME</span>')).toBeLessThan(html.indexOf('<span>FIT</span>'))
  })
})

describe('the bench framing (benchAxes frameOffset, frameZoom)', () => {
  it('keeps the scale the bench always had at rest, and shrinks it by the share a sheet takes', () => {
    const rest = { top: 62, bottom: 116, rest: 116 }
    const o = frameOffset(375, 812, rest)!
    const z = frameZoom(812, o.fullHeight, rest)
    // Shown field = fov over fullHeight, times height / fullHeight, over zoom: the same as fov over height.
    expect((812 / o.fullHeight) / z).toBeCloseTo(1, 12)
    // A sheet up: what fitted in the resting band fits in what is left.
    const up = { top: 62, bottom: 450, rest: 116 }
    const s = frameOffset(375, 812, up)!
    const zs = frameZoom(812, s.fullHeight, up)
    expect((812 / s.fullHeight) / zs).toBeCloseTo((812 - 62 - 116) / (812 - 62 - 450), 12)
    expect(frameZoom(812, 812, { top: 0, bottom: 0, rest: 0 })).toBe(1)
  })
  it('centres the object in the band the bars and a sheet leave', () => {
    expect(frameOffset(375, 812, { top: 0, bottom: 0 })).toBeNull()
    expect(frameOffset(375, 812, { top: 60, bottom: 60 })).toBeNull()
    const o = frameOffset(375, 812, { top: 62, bottom: 420 })!
    const shift = 420 - 62
    expect(o).toEqual({ fullWidth: 375, fullHeight: 812 + shift, x: 0, y: shift, width: 375, height: 812 })
    expect(o.fullHeight / 2 - o.y).toBe((62 + (812 - 420)) / 2)
    const t = frameOffset(375, 812, { top: 300, bottom: 100 })!
    expect(t.y).toBe(0)
    expect(t.fullHeight / 2).toBe((300 + (812 - 100)) / 2)
  })
  it('never frames into nothing', () => {
    expect(frameOffset(0, 812, { top: 0, bottom: 400 })).toBeNull()
    expect(frameOffset(375, 812, { top: 0, bottom: 900 })).toBeNull()
  })
  it('frames beside a column on the right as well as above a sheet', () => {
    const o = frameOffset(1440, 900, { top: 60, bottom: 130, rest: 130, right: 404 })!
    expect(o.x).toBe(404)
    expect(o.fullWidth).toBe(1440 + 404)
    expect(o.fullWidth / 2 - o.x).toBe((1440 - 404) / 2)
    // A wide window fits an object by its height, so a column beside it shrinks nothing.
    const z = frameZoom(900, o.fullHeight, { top: 60, bottom: 130, rest: 130, right: 404 }, 1440)
    expect((900 / o.fullHeight) / z).toBeCloseTo(1, 10)
    // Where the width was the smaller side, the column shrinks the object by what it takes of it.
    const n = frameOffset(600, 900, { top: 60, bottom: 130, rest: 130, right: 300 })!
    const zn = frameZoom(900, n.fullHeight, { top: 60, bottom: 130, rest: 130, right: 300 }, 600)
    expect((900 / n.fullHeight) / zn).toBeCloseTo(2, 10)
  })
  it('is wired: the workshop measures, the bench frames, and handles keep their size on screen', () => {
    expect(WORKSHOP).toContain('useBenchInsets(root, sheet, pickerOpen, open, view === \'make\', !!shard)')
    expect(WORKSHOP).toContain('ref={root}')
    expect(BENCH).toContain('<Framer />')
    // A dot or a handle's size divides by the field the camera spans, not the canvas alone.
    expect(BENCH).not.toMatch(/perPixel = 2 \* Math\.tan\(\(cam\.fov \* Math\.PI\) \/ 360\) \/ state\.size\.height/)
    expect(BENCH).toContain('fieldHeight(state.camera as PerspectiveCamera, state.size.height)')
  })
})

describe('ADD\'s aim at the closest zoom (review of #66)', () => {
  it('stays inside its own 1/120 cell at the closest the orbit comes, and keeps its full size at a whole unit', () => {
    for (const h of [700, 844, 900]) {
      const d = minDistanceFor(120, 50)
      const perPixel = d * perPixelAt1(50, h)
      const cellPx = 1 / 120 / perPixel
      const r = dotRadiusPx(cellPx, 8)
      expect(2 * r).toBeLessThan(cellPx)
      expect(r).toBeGreaterThanOrEqual(DOT_MIN_PX)
    }
    // A whole unit from the opening view: the full 8px.
    expect(dotRadiusPx(1 / (18 * perPixelAt1(50, 844)), 8)).toBe(8)
    expect(BENCH).toContain("if (tool === 'add') return <GhostDot")
    expect(BENCH).not.toContain('<sphereGeometry args={[0.1, 12, 12]} />')
  })
  it('measures the object with the same self and author it draws with', () => {
    expect(BENCH).toContain('useResolved(shard ?? null, refs.self, refs.author)')
    expect(BENCH).toContain('self={benchRefs(shard, me).self}')
  })
})
