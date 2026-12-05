/**
 * Thin wrapper around one Supabase Realtime channel per online room.
 * The only file that knows the transport: broadcast for messages, presence for
 * who is in the room. supabase-js reconnects the socket and rejoins the channel
 * by itself; we only mirror the status and re-run `onConnected` handlers on
 * every (re)join so callers can re-sync.
 */
import { ref, type Ref } from 'vue'
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'

export type ChannelStatus = 'idle' | 'connecting' | 'connected' | 'error'

export interface PresenceMeta {
  playerId: string
  name: string
  avatar?: string
  role: 'host' | 'guest'
}

export type ChannelClient = Pick<SupabaseClient, 'channel' | 'removeChannel'>

export interface RoomChannel {
  status: Ref<ChannelStatus>
  presence: Ref<PresenceMeta[]>
  /** Subscribe and announce `meta`. Resolves after the first subscribe result (see `status`). */
  join(meta: PresenceMeta): Promise<void>
  leave(): Promise<void>
  send(event: string, payload: unknown): Promise<void>
  on(event: string, handler: (payload: unknown) => void): void
  /** Runs after every successful (re)subscribe. */
  onConnected(handler: () => void): void
}

export const roomTopic = (code: string): string => `room:${code}`

type PresenceEntry = PresenceMeta & { presence_ref: string }

const toMeta = ({ playerId, name, avatar, role }: PresenceEntry): PresenceMeta =>
  avatar === undefined ? { playerId, name, role } : { playerId, name, avatar, role }

export function createRoomChannel(client: ChannelClient, code: string): RoomChannel {
  const status = ref<ChannelStatus>('idle')
  const presence = ref<PresenceMeta[]>([])
  const handlers = new Map<string, Set<(payload: unknown) => void>>()
  const connectedHandlers = new Set<() => void>()
  const boundEvents = new Set<string>()
  let channel: RealtimeChannel | null = null
  let meta: PresenceMeta | null = null

  const bind = (event: string) => {
    if (!channel || boundEvents.has(event)) return
    boundEvents.add(event)
    channel.on('broadcast', { event }, (message: { payload?: unknown }) => {
      handlers.get(event)?.forEach(handler => handler(message.payload))
    })
  }

  const on: RoomChannel['on'] = (event, handler) => {
    if (!handlers.has(event)) handlers.set(event, new Set())
    handlers.get(event)!.add(handler)
    bind(event)
  }

  const onConnected: RoomChannel['onConnected'] = (handler) => {
    connectedHandlers.add(handler)
  }

  const join: RoomChannel['join'] = (m) =>
    new Promise<void>((resolve) => {
      meta = m
      const ch = client.channel(roomTopic(code), {
        config: { broadcast: { self: false }, presence: { key: m.playerId } },
      })
      channel = ch
      ch.on('presence', { event: 'sync' }, () => {
        presence.value = Object.values(ch.presenceState<PresenceEntry>())
          .map(entries => entries[0])
          .filter((entry): entry is PresenceEntry => Boolean(entry))
          .map(toMeta)
      })
      for (const event of handlers.keys()) bind(event)

      let settled = false
      const settle = () => {
        if (!settled) {
          settled = true
          resolve()
        }
      }
      status.value = 'connecting'
      ch.subscribe(async (state) => {
        if (state === 'SUBSCRIBED') {
          status.value = 'connected'
          if (meta) await ch.track(meta)
          connectedHandlers.forEach(handler => handler())
        } else if (state === 'CLOSED') {
          status.value = 'idle'
        } else {
          status.value = 'error'
        }
        settle()
      })
    })

  const leave: RoomChannel['leave'] = async () => {
    const ch = channel
    channel = null
    boundEvents.clear()
    presence.value = []
    status.value = 'idle'
    if (ch) await client.removeChannel(ch)
  }

  const send: RoomChannel['send'] = async (event, payload) => {
    if (!channel) return
    await channel.send({ type: 'broadcast', event, payload })
  }

  return { status, presence, join, leave, send, on, onConnected }
}
