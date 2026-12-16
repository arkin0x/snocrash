/**
 * portal.ts - a shard's `portal` flag (DECK-0003 §1.20): the object is a
 * portal surface, its own faces a window. Where it leads is not in the
 * payload; it is set where the object is placed (in Cyberspace, the hidden
 * item's `portal` tag), which this app does not do. This app draws a portal
 * as the object it is, as a reader without §1.20 does, and only writes and
 * keeps the flag. Ported from ONOSENDAI's lib/portal.ts (the flag only),
 * 2026-12-16.
 */

import type { ShardModel } from 'sno-core/shards'

/** The payload field (§1.20). */
export const PORTAL_FIELD = 'portal'

/** Whether a model is a portal surface: `portal` exactly `true` (§1.20 rule 23). */
export function isPortal(s: Pick<ShardModel, 'extra'> | null | undefined): boolean {
  if (!s) return false
  const top = (s as { portal?: unknown }).portal
  return (top !== undefined ? top : s.extra?.[PORTAL_FIELD]) === true
}

/** `s` marked as a portal surface, or unmarked: the field is written only as `true`, never `false`. */
export function withPortalFlag<T extends ShardModel>(s: T, on: boolean): T {
  const top = (s as { portal?: unknown }).portal
  if (isPortal(s) === on && top === undefined && (on ? s.extra?.[PORTAL_FIELD] === true : s.extra?.[PORTAL_FIELD] === undefined)) return s
  // A top-level field goes too, as withOrigin does: read first (isPortal), it would outvote what is written here (review of #64).
  const { extra, portal: _lifted, ...rest } = s as T & { portal?: unknown }
  void _lifted
  const kept = extra ? Object.entries(extra).filter(([k]) => k !== PORTAL_FIELD) : []
  if (on) kept.push([PORTAL_FIELD, true])
  return (kept.length ? { ...rest, extra: Object.fromEntries(kept) } : { ...rest }) as T
}
