/**
 * relay.ts: the two relay calls bulk import makes, over this app's pool.
 * How each relay's end is read (answered only on EOSE), and which reason a
 * send that no relay took reports (a rate limit first, so the import waits
 * it out; review of #61).
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Event } from 'nostr-tools'

const relays = ['wss://a.test', 'wss://b.test', 'wss://c.test']

vi.mock('../store/useRelays', () => ({ relaySet: () => relays }))
vi.mock('sno-core/feed', () => ({
  readEach: (_relays: string[], _filter: unknown, _sub: unknown, onEvent: (ev: unknown, url: string) => void) => {
    onEvent({ id: 'e1' }, 'wss://a.test')
    onEvent({ id: 'e2' }, 'wss://b.test')
    return { done: Promise.resolve(new Map([['wss://a.test', 'eose'], ['wss://b.test', 'closed'], ['wss://c.test', 'timeout']])) }
  },
}))

import { failureReason, publishMany, queryEach } from './relay'
import { pool } from './pool'

afterEach(() => { vi.restoreAllMocks() })

describe('queryEach', () => {
  it('counts a relay as answered only when it finished its reply', async () => {
    const got = await queryEach({ kinds: [33331] })
    expect(got.map((r) => r.outcome)).toEqual(['answered', 'refused', 'unreachable'])
    expect(got[0].events.map((e) => e.id)).toEqual(['e1'])
    // A relay that closed the subscription said no, and what it sent before that is kept but not trusted as an answer.
    expect(got[1].reason).toBe('closed')
    expect(got[2].reason).toBe('timeout')
  })
})

describe('failureReason', () => {
  it('prefers a rate limit over any other reason, wherever it stands', () => {
    expect(failureReason(['connection failure', 'rate-limited: slow down'])).toBe('rate-limited: slow down')
  })
  it('else the first reason a relay gave, else a plain one', () => {
    expect(failureReason(['', 'blocked: no', 'connection failure'])).toBe('blocked: no')
    expect(failureReason(['', ''])).toBe('no relay accepted it')
  })
})

describe('publishMany', () => {
  const event = { id: 'x' } as Event
  it('is ok when any relay took it, naming the ones that did', async () => {
    vi.spyOn(pool, 'publish').mockReturnValue([Promise.reject(new Error('connection failure')), Promise.resolve('ok'), Promise.resolve('ok')])
    expect(await publishMany(relays, event)).toEqual({ ok: true, accepted: ['wss://b.test', 'wss://c.test'] })
  })
  it('reports the rate limit when no relay took it and one said so', async () => {
    vi.spyOn(pool, 'publish').mockReturnValue([Promise.reject(new Error('connection failure')), Promise.reject(new Error('rate-limited: too fast')), Promise.reject('blocked')])
    expect(await publishMany(relays, event)).toEqual({ ok: false, reason: 'rate-limited: too fast' })
  })
  it('says so when there are no relays at all', async () => {
    expect(await publishMany([], event)).toEqual({ ok: false, reason: 'no relays configured' })
  })
})
