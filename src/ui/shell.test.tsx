/**
 * The workshop's shell, ONOSENDAI's five fixed places (2026-12-15): the top
 * bar's areas in ONOSENDAI's order, the dock's tools and printed keys, the
 * strip turning into the held bar while something is held, MORE's WELD, and
 * Esc putting a question on the strip away before the sheet under it.
 */

import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { useWorkshop } from '../store/useWorkshop'
import { closeAllPopups, closePopup, popupOpen, pushPopup, workshopEscape } from './escape'
import { DOCK, Dock, toolForKey } from './shell/Dock'
import { heldCount } from './shell/HeldBar'
import { Strip } from './shell/Strip'
import { AREAS } from './shell/TopBar'
import WORKSHOP from './Workshop.tsx?raw'
import STRIP from './shell/Strip.tsx?raw'
import HELD from './shell/HeldBar.tsx?raw'
import MORE from './sheets/MoreSheet.tsx?raw'
import { readFileSync } from 'node:fs'

// Vite hands CSS to tests empty, ?raw or not, so the sheet is read from disk.
const STYLES = readFileSync(new URL('../styles.css', import.meta.url), 'utf8')
const SOURCES = import.meta.glob(['./shell/*.tsx', './sheets/*.tsx', './OrbitSphere.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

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

describe('the popup stack', () => {
  it('closes the newest first, and the older still answers Esc after it', () => {
    const closed: string[] = []
    const offs: Array<() => void> = []
    const open = (name: string): void => { const off = pushPopup(() => { closed.push(name); off() }); offs.push(off) }
    open('help')
    open('tiles')
    expect(closePopup()).toBe(true)
    expect(closed).toEqual(['tiles'])
    expect(popupOpen()).toBe(true)
    expect(closePopup()).toBe(true)
    expect(closed).toEqual(['tiles', 'help'])
    expect(popupOpen()).toBe(false)
    expect(closePopup()).toBe(false)
    for (const off of offs) off()
  })

  it('closes every one when a sheet opens over them', () => {
    const closed: string[] = []
    for (const name of ['help', 'tiles', 'paste']) { const off = pushPopup(() => { closed.push(name); off() }) }
    closeAllPopups()
    expect(closed).toEqual(['paste', 'tiles', 'help'])
    expect(popupOpen()).toBe(false)
  })

  it('a sheet, the palette: both put the questions away before they open', () => {
    expect(WORKSHOP).toMatch(/const toggle = \(s: SheetKind\): void => \{ closeAllPopups\(\);/)
    expect(WORKSHOP).toMatch(/const tapColor = [^\n]*closeAllPopups\(\); setSheet\(null\); setPickerOpen\(true\)/)
  })
})

describe('rules from the review of #62', () => {
  it('a drag from any key in a sheet scrolls the sheet (owner item #72)', () => {
    expect(STYLES).toMatch(/\.workshop :is\(\.ws__sheet-body, \.palettes\.ws__sheet, \.ws__viewmenu\) \* \{ touch-action: pan-y; \}/)
  })
  it('the feed\'s top bar is only as wide as its key', () => {
    expect(STYLES).toMatch(/\.ws__topbar\.ws__topbar--feed \{ right: auto; \}/)
  })
  it('ALL is under SELECT only, REMOVE under SELECT and FACE (arkinox, 2026-10-10)', () => {
    expect(MORE).toMatch(/\{tool === 'select' && <Key icon=\{Waypoints\} label="ALL"/)
    expect(MORE).toMatch(/\(tool === 'select' \|\| tool === 'face'\) &&/)
  })
  it('DELETE greys in FACE while only points are held', () => {
    expect(HELD).toMatch(/const noDelete = tool === 'face' && !faceHeld/)
    expect(HELD).toMatch(/ws__heldbtn--danger" disabled=\{noDelete\}/)
  })
})

/**
 * The body of every top-level component: past its parameter list (matched
 * parens, so destructured props with their types are skipped), past any
 * return type, to the "{" that ends the line, then by brace matching.
 */
function components(src: string): Array<{ name: string; body: string }> {
  const out: Array<{ name: string; body: string }> = []
  const re = /^(?:export )?function ([A-Z]\w*)\(/gm
  for (let m = re.exec(src); m; m = re.exec(src)) {
    let k = m.index + m[0].length
    for (let parens = 1; parens > 0 && k < src.length; k++) {
      if (src[k] === '(') parens++
      else if (src[k] === ')') parens--
    }
    const open = src.indexOf('{\n', k)
    let depth = 0
    let j = open
    for (; j < src.length; j++) {
      if (src[j] === '{') depth++
      else if (src[j] === '}' && --depth === 0) break
    }
    out.push({ name: m[1], body: src.slice(open, j) })
  }
  return out
}

describe('hooks', () => {
  it('finds each component body past its props and return type', () => {
    const src = 'export function A({ a }: { a: number }): JSX.Element | null {\n  const x = useX()\n  if (!a) return null\n  return <b />\n}\nfunction B(): JSX.Element {\n  if (q) return <i />\n  const y = useY()\n  return <i />\n}\n'
    const found = components(src)
    expect(found.map((c) => c.name)).toEqual(['A', 'B'])
    expect(found[0].body).toContain('useX()')
    expect(found[0].body).not.toContain('function B')
    expect(found[1].body).toContain('useY()')
  })

  it('no hook comes after an early return in any shell or sheet component (React #310; no ESLint here)', () => {
    const files = Object.entries(SOURCES)
    expect(files.length).toBeGreaterThan(10)
    let checked = 0
    for (const [file, raw] of files) {
      const src = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
      for (const { name, body } of components(src)) {
        expect(body.startsWith('{\n'), `${file} ${name} body`).toBe(true)
        // One line (`if (x) return null`) or a block that returns (`if (x) {` ... `    return`).
        const early = body.search(/^ {2}if \([^\n]*\) (?:return\b|\{\n(?: {4,}[^\n]*\n)*? {4}return\b)/m)
        if (early < 0) continue
        checked++
        const after = body.slice(early)
        expect(after.match(/\buse[A-Z]\w*\(/)?.[0] ?? null, `${file} ${name}`).toBeNull()
      }
    }
    expect(checked).toBeGreaterThanOrEqual(7)
  })
})
