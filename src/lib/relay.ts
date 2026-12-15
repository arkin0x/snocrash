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

/** Send to every relay at once; ok when any took it, else the first reason a relay gave. */
export async function publishMany(relays: string[], event: Event): Promise<PublishResult> {
  if (relays.length === 0) return { ok: false, reason: 'no relays configured' }
  const results = await Promise.allSettled(pool.publish(relays, event))
  const accepted = relays.filter((_, i) => results[i]?.status === 'fulfilled')
  if (accepted.length > 0) return { ok: true, accepted }
  const reason = results.map(reasonOf).find(Boolean)
  return { ok: false, reason: reason || 'no relay accepted it' }
}
