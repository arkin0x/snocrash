/**
 * The workshop's shell, ONOSENDAI's five fixed places (2026-12-15): the top
 * bar's areas in ONOSENDAI's order, the dock's tools and printed keys, the
 * strip turning into the held bar while something is held, MORE's WELD, and
 * Esc putting a question on the strip away before the sheet under it.
 */

import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { useWorkshop } from '../store/useWorkshop'
import { workshopEscape } from './escape'
import { DOCK, Dock, toolForKey } from './shell/Dock'
import { heldCount } from './shell/HeldBar'
import { Strip } from './shell/Strip'
import { AREAS } from './shell/TopBar'
import WORKSHOP from './Workshop.tsx?raw'
import STRIP from './shell/Strip.tsx?raw'
import HELD from './shell/HeldBar.tsx?raw'
import MORE from './sheets/MoreSheet.tsx?raw'

const none = { sheet: false, confirm: false, confirmBusy: false, login: false, loginBusy: false, menu: false, making: true, typing: false, panel: false, viewOpen: false, holding: false }

beforeEach(() => {
  useWorkshop.setState({ shards: [], currentId: null, selection: [], partSel: [], selectedFace: null, facePick: [], tool: 'view', clip: null })
})

describe('the top bar', () => {
  it('has ONOSENDAI\'s areas in its order, SHARD called OBJECT here', () => {
    expect(AREAS.map((a) => a.label)).toEqual(['MENU', 'OBJECT', 'MOTION', 'AVATAR', 'GRID'])
  })
  it('stands with the rail, the view ball, the strip and the dock, the dock last', () => {
    for (const part of ['<TopBar', '<Rail', '<ViewBall', '<Strip', '<Dock']) expect(WORKSHOP).toContain(part)
    expect(WORKSHOP.indexOf('<Dock')).toBeGreaterThan(WORKSHOP.indexOf('<Strip'))
    expect(WORKSHOP.indexOf('<Strip')).toBeGreaterThan(WORKSHOP.indexOf('className="ws__bottom"'))
  })
})

describe('the dock', () => {
  it('is LOOK, STAMP, SELECT, ADD, FACE with ONOSENDAI\'s keys, 4 kept for PAINT', () => {
    expect(DOCK.map((d) => `${d.label}${d.key}`)).toEqual(['LOOK1', 'STAMP2', 'SELECT3', 'ADD5', 'FACE6'])
    expect(toolForKey('Digit1')).toBe('view')
    expect(toolForKey('Digit3')).toBe('select')
    expect(toolForKey('Digit4')).toBeNull()
    expect(toolForKey('Digit5')).toBe('add')
    expect(toolForKey('Digit6')).toBe('face')
    expect(toolForKey('KeyQ')).toBeNull()
  })
  it('draws every tool with its key, then the color in hand', () => {
    const html = renderToStaticMarkup(<Dock onColor={() => {}} colorOpen={false} />)
    const at = ['LOOK', 'STAMP', 'SELECT', 'ADD', 'FACE'].map((l) => html.indexOf(`<span>${l}</span>`))
    expect(at.every((i, k) => i > -1 && (k === 0 || i > at[k - 1]))).toBe(true)
    expect(html.indexOf('ws__colorchip')).toBeGreaterThan(at[4])
  })
})

// Rendered on the server, a store hook reads the store as it was made (zustand's server snapshot), so what
// the strip and MORE show for a held selection is read from their source here, and the parts are pure.
describe('the strip', () => {
  it('shows the tool\'s options, then the held bar while something is held and the tool is not LOOK', () => {
    expect(STRIP).toMatch(/if \(holding && tool !== 'view'\) \{[\s\S]{0,120}<HeldBar onMore=\{onMore\}/)
    expect(HELD).toMatch(/s\.selection\.length > 0 \|\| s\.partSel\.length > 0 \|\| s\.selectedFace !== null/)
    for (const slot of ['LEFT', 'RIGHT', 'COPY', 'PASTE', 'COLOR', 'DELETE', 'MORE']) expect(HELD).toContain(`<span>${slot}</span>`)
    // The slots stand in this order, always: a hand learns where each one is.
    const at = ['LEFT', 'RIGHT', 'COPY', 'PASTE', 'COLOR', 'DELETE', 'MORE'].map((l) => HELD.indexOf(`<span>${l}</span>`))
    expect(at.every((i, k) => k === 0 || i > at[k - 1])).toBe(true)
  })
  it('counts held points by place, a face as a face', () => {
    expect(heldCount(2, 0, 0)).toMatchObject({ n: 2, word: 'PTS' })
    expect(heldCount(0, 1, 0)).toMatchObject({ n: 1, word: 'OBJ' })
    expect(heldCount(0, 0, 1)).toMatchObject({ n: 1, word: 'FACE' })
  })
  it('shows LOOK\'s options with nothing held', () => {
    const html = renderToStaticMarkup(<Strip onMore={() => {}} moreBadge={0} />)
    expect(html).toContain('LOOK options')
    expect(html).toContain('<span>HOME</span>')
    expect(html).toContain('<span>MORE</span>')
  })
})

describe('MORE', () => {
  it('offers WELD with the count while points are stacked, where the bench\'s weld row used to stand', () => {
    expect(MORE).toMatch(/stacked\.spots > 0[\s\S]{0,80}label=\{`WELD \$\{stacked\.spots\}`\}/)
  })
})

describe('Esc', () => {
  it('puts a question on the strip away before the sheet, the view menu and what is held', () => {
    expect(workshopEscape({ ...none, popup: true, panel: true, viewOpen: true, holding: true })).toBe('popup')
    expect(workshopEscape({ ...none, popup: false, panel: true, holding: true })).toBe('panel')
    // The app's menu and the key's modal come first; a field being typed in keeps the key.
    expect(workshopEscape({ ...none, popup: true, menu: true })).toBe('menu')
    expect(workshopEscape({ ...none, popup: true, typing: true })).toBeNull()
  })
})
