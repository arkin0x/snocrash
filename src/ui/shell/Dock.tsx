/**
 * Dock.tsx - the workshop's fifth fixed place, along the bottom: the tools in
 * a fixed order, each with its key printed where there is a keyboard, then
 * the color in hand, which opens the palette. ONOSENDAI's dock
 * (workshop/shell/Dock.tsx), ported 2026-12-15, with ONOSENDAI's order and
 * keys: LOOK 1, STAMP 2, SELECT 3, ADD 5, FACE 6. ONOSENDAI's PAINT (4) is
 * not in this app yet, so 4 is free until it is.
 */

import { Eye, MousePointer2, Plus, Stamp, Triangle, type LucideIcon } from 'lucide-react'
import { rgbToHex } from 'sno-core/shards'
import { useWorkshop, type Tool } from '../../store/useWorkshop'

export interface ToolSlot { tool: Tool; label: string; icon: LucideIcon; key: string }

/** The dock, left to right, and the key each tool answers to (Bench Keys). */
export const DOCK: ToolSlot[] = [
  { tool: 'view', label: 'LOOK', icon: Eye, key: '1' },
  { tool: 'stamp', label: 'STAMP', icon: Stamp, key: '2' },
  { tool: 'select', label: 'SELECT', icon: MousePointer2, key: '3' },
  { tool: 'add', label: 'ADD', icon: Plus, key: '5' },
  { tool: 'face', label: 'FACE', icon: Triangle, key: '6' },
]

/** The tool's slot, for the strip's first chip. */
export const slotOf = (tool: Tool): ToolSlot => DOCK.find((d) => d.tool === tool) ?? DOCK[0]

/** The tool a number key picks (Bench Keys), or null for a key no tool has. */
export function toolForKey(code: string): Tool | null {
  const m = /^Digit(\d)$/.exec(code)
  return m ? DOCK.find((d) => d.key === m[1])?.tool ?? null : null
}

export function Dock({ onColor, colorOpen }: { onColor: () => void; colorOpen: boolean }): JSX.Element {
  const tool = useWorkshop((s) => s.tool)
  const hex = rgbToHex(useWorkshop((s) => s.color))
  const w = useWorkshop.getState
  return (
    <nav className="ws__dock" aria-label="Tools">
      {DOCK.map(({ tool: t, label, icon: Icon, key }) => (
        <button key={t} className={`ws__dockbtn${tool === t ? ' is-on' : ''}`} aria-pressed={tool === t} onClick={() => w().setTool(t)} title={`${label} (${key})`}>
          <Icon size={20} strokeWidth={2} aria-hidden />
          <span>{label}</span>
          <kbd className="ws__key" aria-hidden>{key}</kbd>
        </button>
      ))}
      <button
        className={`ws__colorchip${colorOpen ? ' is-on' : ''}`}
        style={{ background: hex }}
        onClick={onColor}
        aria-expanded={colorOpen}
        title={`${hex}. Tap for all 256.`}
        aria-label={`Color ${hex}, tap to open the palette`}
      />
    </nav>
  )
}
