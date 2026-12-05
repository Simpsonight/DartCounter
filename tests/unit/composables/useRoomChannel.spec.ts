import { describe, it, expect, vi } from 'vitest'
import { createRoomChannel, roomTopic, type ChannelClient, type PresenceMeta } from '~/composables/useRoomChannel'

type Status = 'SUBSCRIBED' | 'TIMED_OUT' | 'CLOSED' | 'CHANNEL_ERROR'
type Binding = { type: string; filter: { event: string }; cb: (payload: unknown) => void }

/** Minimal stand-in for a supabase RealtimeChannel. */
const fakeChannel = () => {
  const bindings: Binding[] = []
  let statusCb: ((status: Status) => void) | undefined
  let state: Record<string, Array<PresenceMeta & { presence_ref: string }>> = {}
  const channel = {
    bindings,
    on: vi.fn((type: string, filter: { event: string }, cb: (payload: unknown) => void) => {
      bindings.push({ type, filter, cb })
      return channel
    }),
    subscribe: vi.fn((cb: (status: Status) => void) => {
      statusCb = cb
      return channel
    }),
    track: vi.fn(async () => 'ok'),
    send: vi.fn(async () => 'ok'),
    presenceState: vi.fn(() => state),
    // test helpers
    fire: (status: Status) => statusCb?.(status),
    setPresence: (s: typeof state) => {
      state = s
      bindings.filter(b => b.type === 'presence').forEach(b => b.cb({}))
    },
    broadcast: (event: string, payload: unknown) => {
      bindings.filter(b => b.type === 'broadcast' && b.filter.event === event).forEach(b => b.cb({ type: 'broadcast', event, payload }))
    },
  }
  return channel
}

const fakeClient = (channel = fakeChannel()) => {
  const client = {
    channel: vi.fn(() => channel),
    removeChannel: vi.fn(async () => 'ok'),
  }
  return { client: client as unknown as ChannelClient, raw: client, channel }
}

const host: PresenceMeta = { playerId: 'p1', name: 'Anna', role: 'host' }

describe('createRoomChannel', () => {
  it('joins the room topic with the player id as presence key and tracks the meta', async () => {
    const { client, raw, channel } = fakeClient()
    const room = createRoomChannel(client, 'ABCD23')
    const joined = room.join(host)
    expect(raw.channel).toHaveBeenCalledWith(roomTopic('ABCD23'), expect.objectContaining({ config: expect.objectContaining({ presence: { key: 'p1' } }) }))
    expect(room.status.value).toBe('connecting')
    channel.fire('SUBSCRIBED')
    await joined
    expect(room.status.value).toBe('connected')
    expect(channel.track).toHaveBeenCalledWith(host)
  })

  it('reflects status changes and re-tracks + notifies on every SUBSCRIBED', async () => {
    const { client, channel } = fakeClient()
    const room = createRoomChannel(client, 'ABCD23')
    const onConnected = vi.fn()
    room.onConnected(onConnected)
    const joined = room.join(host)
    channel.fire('SUBSCRIBED')
    await joined
    channel.fire('CHANNEL_ERROR')
    expect(room.status.value).toBe('error')
    channel.fire('SUBSCRIBED')
    await Promise.resolve()
    expect(room.status.value).toBe('connected')
    expect(onConnected).toHaveBeenCalledTimes(2)
    expect(channel.track).toHaveBeenCalledTimes(2)
    channel.fire('CLOSED')
    expect(room.status.value).toBe('idle')
  })

  it('resolves join on a failed subscribe so callers can read the status', async () => {
    const { client, channel } = fakeClient()
    const room = createRoomChannel(client, 'ABCD23')
    const joined = room.join(host)
    channel.fire('TIMED_OUT')
    await joined
    expect(room.status.value).toBe('error')
  })

  it('flattens presence state into one meta per key', async () => {
    const { client, channel } = fakeClient()
    const room = createRoomChannel(client, 'ABCD23')
    const joined = room.join(host)
    channel.fire('SUBSCRIBED')
    await joined
    channel.setPresence({
      p1: [{ ...host, presence_ref: 'r1' }],
      p2: [{ playerId: 'p2', name: 'Ben', role: 'guest', presence_ref: 'r2' }, { playerId: 'p2', name: 'Ben', role: 'guest', presence_ref: 'r3' }],
    })
    expect(room.presence.value).toEqual([host, { playerId: 'p2', name: 'Ben', role: 'guest' }])
  })

  it('delivers broadcast payloads to handlers registered before and after join', async () => {
    const { client, channel } = fakeClient()
    const room = createRoomChannel(client, 'ABCD23')
    const before = vi.fn()
    const after = vi.fn()
    room.on('intent', before)
    const joined = room.join(host)
    channel.fire('SUBSCRIBED')
    await joined
    room.on('sync', after)
    channel.broadcast('intent', { type: 'dart' })
    channel.broadcast('sync', { from: 'p2' })
    expect(before).toHaveBeenCalledWith({ type: 'dart' })
    expect(after).toHaveBeenCalledWith({ from: 'p2' })
  })

  it('sends broadcasts and leaves via removeChannel', async () => {
    const { client, raw, channel } = fakeClient()
    const room = createRoomChannel(client, 'ABCD23')
    const joined = room.join(host)
    channel.fire('SUBSCRIBED')
    await joined
    await room.send('state', { phase: 'lobby' })
    expect(channel.send).toHaveBeenCalledWith({ type: 'broadcast', event: 'state', payload: { phase: 'lobby' } })
    await room.leave()
    expect(raw.removeChannel).toHaveBeenCalledTimes(1)
    expect(room.status.value).toBe('idle')
    expect(room.presence.value).toEqual([])
  })

  it('ignores send before join', async () => {
    const { client } = fakeClient()
    const room = createRoomChannel(client, 'ABCD23')
    await expect(room.send('state', {})).resolves.toBeUndefined()
  })
})
