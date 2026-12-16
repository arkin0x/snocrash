/**
 * TopBar.tsx - the workshop's first fixed place: one row along the top, never
 * wrapped, never hidden. ONOSENDAI's top bar (workshop/shell/TopBar.tsx,
 * workshop redesign phase 1), ported 2026-12-15, with this app's own ends:
 *
 * - The round key at the left is the app's menu (key, feed, relays), where
 *   ONOSENDAI has ✕: this workshop is the app's home and has nothing to close
 *   back to. With an object opened from the feed it is the way back there.
 * - The areas, in ONOSENDAI's order: MENU, OBJECT (ONOSENDAI's SHARD),
 *   MOTION, AVATAR, GRID. Each opens its sheet, and a second tap shuts it.
 * - PUBLISH where ONOSENDAI has PLACE: the one thing done with a finished
 *   object here. While it is being signed or sent it says so, and a tap calls
 *   it off until it is going out to the relays.
 */

import { useMemo } from 'react'
import { ArrowLeft, Box, FolderOpen, Grid3x3, Orbit, Send, VenetianMask, type LucideIcon } from 'lucide-react'
import { useRoute } from '../../lib/route'
import { STATE_HELP, publishState, shardFingerprint } from '../../lib/published'
import { useNostr } from '../../store/useNostr'
import { useWorkshop } from '../../store/useWorkshop'
import type { Area } from '../sheets/areas'

/** The areas in the bar, left to right (ONOSENDAI's order). */
export const AREAS: Array<{ area: Area; label: string; icon: LucideIcon }> = [
  { area: 'menu', label: 'MENU', icon: FolderOpen },
  { area: 'shard', label: 'OBJECT', icon: Box },
  { area: 'motion', label: 'MOTION', icon: Orbit },
  { area: 'avatar', label: 'AVATAR', icon: VenetianMask },
  { area: 'grid', label: 'GRID', icon: Grid3x3 },
]

/** The app's menu, or the way back to the feed when an object was opened from it. */
export function WayOut({ menuOpen, onMenu, backToFeed }: { menuOpen: boolean; onMenu: () => void; backToFeed: boolean }): JSX.Element {
  return backToFeed ? (
    <button className="ws__topbtn ws__topbtn--close ws__topbtn--back" onClick={() => useRoute.getState().back()} title="Back to the feed, where you left it" aria-label="Back to the feed">
      <ArrowLeft size={20} strokeWidth={2.25} aria-hidden />
    </button>
  ) : (
    <button className={`ws__topbtn ws__topbtn--close ws__burger${menuOpen ? ' is-on' : ''}`} aria-expanded={menuOpen} onClick={onMenu} title="Key, feed and relays" aria-label="Menu">
      <span className="hamburger-icon" aria-hidden><span /><span /><span /></span>
    </button>
  )
}

/** PUBLISH, or while it runs what it is doing, which a tap calls off. */
function PublishKey(): JSX.Element {
  const shard = useWorkshop((s) => s.current())
  const signedIn = useNostr((s) => s.signedIn)
  const publishing = useNostr((s) => s.publishing)
  const retracting = useNostr((s) => s.retracting)
  const sending = useNostr((s) => s.sending)
  const ledger = useNostr((s) => s.published)
  const pubkey = useNostr((s) => s.pubkey)
  const hasContent = shard !== null && (shard.vertices.length > 0 || (shard.parts?.length ?? 0) > 0)
  // Where the object stands with the relays, for the key's tooltip: the whole
  // object hashed, so only when it, the ledger or the key changes. Every hook
  // above the early return below (React counts them).
  const state = useMemo(
    () => publishState(shard ? ledger[shard.id] : undefined, shard ? shardFingerprint(shard, ledger[shard.id]?.pubkey ?? pubkey) : '', pubkey),
    [shard, ledger, pubkey],
  )
  if (publishing || retracting) {
    // A bunker that never answers would otherwise hold it, and every PUBLISH,
    // for good. Once it is going out to the relays it is too late, and the key
    // says so (review of parity #35).
    const word = sending ? 'SENDING' : retracting ? 'RETRACTING' : 'PUBLISHING'
    return (
      <button
        className="ws__topbtn ws__topbtn--deploy is-working"
        aria-live="polite"
        disabled={sending}
        onClick={() => useNostr.getState().cancelPublish()}
        title={sending ? 'Too late to cancel: it is going out.' : 'Tap to cancel'}
        aria-label={sending ? 'Sending to the relays. Too late to cancel.' : `${retracting ? 'Retracting' : 'Publishing'}. Tap to cancel.`}
      >
        <Send size={18} strokeWidth={2} aria-hidden />
        <span>{word}</span>
        <span className="ws__topbtn-ring" aria-hidden />
      </button>
    )
  }
  return (
    <button
      className="ws__topbtn ws__topbtn--deploy"
      disabled={!hasContent || !signedIn}
      onClick={() => { const mine = useWorkshop.getState().adopt(); if (mine) void useNostr.getState().publish(mine) }}
      title={!signedIn ? 'Choose a key in the menu first' : STATE_HELP[state]}
    >
      <Send size={18} strokeWidth={2} aria-hidden />
      <span>PUBLISH</span>
    </button>
  )
}

export function TopBar({ open, onArea, menuOpen, onMenu, backToFeed }: { open: Area | null; onArea: (a: Area) => void; menuOpen: boolean; onMenu: () => void; backToFeed: boolean }): JSX.Element {
  return (
    <header className="ws__topbar" role="toolbar" aria-label="Workshop">
      <WayOut menuOpen={menuOpen} onMenu={onMenu} backToFeed={backToFeed} />
      {AREAS.map(({ area, label, icon: Icon }) => (
        <button
          key={area}
          className={`ws__topbtn${open === area ? ' is-on' : ''}`}
          aria-pressed={open === area}
          onClick={() => onArea(area)}
          title={label}
        >
          <Icon size={18} strokeWidth={2} aria-hidden />
          <span>{label}</span>
        </button>
      ))}
      <PublishKey />
    </header>
  )
}
