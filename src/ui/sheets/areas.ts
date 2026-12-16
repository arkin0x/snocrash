/**
 * areas.ts - the workshop's top-level areas, each a button in the top bar and
 * a sheet of its own, and what else opens as a sheet: MORE, and GROUPS
 * (opened from the rail's key, or G). One sheet at a time. ONOSENDAI's workshop redesign (phase 1, workshop/sheets/areas.ts),
 * ported 2026-12-15, with this app's word for a shard: OBJECT.
 */

/** A top-level area in the top bar. */
export type Area = 'menu' | 'shard' | 'motion' | 'avatar' | 'grid'

/** Everything that opens as a sheet over the dock: an area, MORE, or GROUPS. */
export type SheetKind = Area | 'more' | 'groups'

/** The words on each area's button and sheet header. */
export const AREA_LABEL: Record<Area, string> = { menu: 'MENU', shard: 'OBJECT', motion: 'MOTION', avatar: 'AVATAR', grid: 'GRID' }

/** The accessible names of the area sheets. */
export const AREA_REGION: Record<Area, string> = { menu: 'Menu', shard: 'Object', motion: 'Motion', avatar: 'Avatar', grid: 'Grid' }

export const isArea = (s: SheetKind | null): s is Area => s !== null && s !== 'more' && s !== 'groups'
