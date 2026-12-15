/**
 * relay.ts - the two relay calls bulk import makes (store/useShardImport.ts),
 * in the shape ONOSENDAI's lib/relay.ts gives them, over this app's pool
 * (lib/pool.ts): ask each relay a question on its own and hear how each one
 * ended, and send one event to every relay and hear whether any took it.
 *
 * ONOSENDAI's publishMany also dials a dead socket again and sends once more;
 * here a send that no relay took is simply a failure, and the import's own
 * retry (RETRY, or a rate limit waited out) sends it again.
 */

import type { Event, Filter } from 'nostr-tools'
import { readEach, type FeedEvent } from 'sno-core/feed'
import { CONNECT_DEADLINE_MS, READ_DEADLINE_MS, authForRead, connectRelay, pool, subscribeOne } from './pool'
import { relaySet } from '../store/useRelays'
import { isRateLimited } from './rateLimit'

/** How one relay answered a question: with its events, or why it did not. */
export interface RelayAnswer {
  url: string
  outcome: 'answered' | 'refused' | 'unreachable'
  reason?: string
  events: Event[]
}

/** How a send went: the relays that took it, or the reason none did, in a relay's own words when one gave them. */
export type PublishResult = { ok: true; accepted: string[] } | { ok: false; reason: string }

/** Options as ONOSENDAI's: `written` asks the relays this app writes to (here every relay is both). */
export interface ReadOptions { written?: boolean }

/** Ask each of your relays on its own; every relay's answer, or why there was none. */
export async function queryEach(filter: Filter, maxWait: number = READ_DEADLINE_MS, _opts: ReadOptions = {}): Promise<RelayAnswer[]> {
  const relays = relaySet()
  const events = new Map<string, Event[]>(relays.map((url) => [url, []]))
  const handle = readEach<Filter>(relays, filter, subscribeOne, (ev: FeedEvent, url: string) => {
    const list = events.get(url)
    if (list) list.push(ev as Event)
    else events.set(url, [ev as Event])
  }, { deadlineMs: maxWait, connectMs: CONNECT_DEADLINE_MS, connect: connectRelay, auth: authForRead })
  const ends = await handle.done
  return relays.map((url) => {
    const end = ends.get(url)
    const got = events.get(url) ?? []
    if (end === 'eose') return { url, outcome: 'answered' as const, events: got }
    if (end === 'closed') return { url, outcome: 'refused' as const, reason: 'closed', events: got }
    return { url, outcome: 'unreachable' as const, reason: end ?? 'unreachable', events: got }
  })
}

/** Why a relay's send failed, in its words. */
function reasonOf(r: PromiseSettledResult<string>): string {
  if (r.status === 'fulfilled') return ''
  const e = r.reason as unknown
  return e instanceof Error ? e.message : typeof e === 'string' ? e : 'no answer'
}

/**
 * The reason a send that no relay took failed: a rate limit when any relay
 * gave one, as ONOSENDAI's publishMany picks it, so the import waits it out
 * rather than marking the row FAILED over another relay's dropped socket;
 * else the first reason any relay gave.
 */
export function failureReason(reasons: string[]): string {
  return reasons.find((r) => r && isRateLimited(r)) ?? reasons.find(Boolean) ?? 'no relay accepted it'
}

/** Send to every relay at once; ok when any took it, else why none did (failureReason). */
export async function publishMany(relays: string[], event: Event): Promise<PublishResult> {
  if (relays.length === 0) return { ok: false, reason: 'no relays configured' }
  const results = await Promise.allSettled(pool.publish(relays, event))
  const accepted = relays.filter((_, i) => results[i]?.status === 'fulfilled')
  if (accepted.length > 0) return { ok: true, accepted }
  return { ok: false, reason: failureReason(results.map(reasonOf)) }
}
