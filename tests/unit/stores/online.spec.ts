import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, nextTick } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
import type { Dart } from '~/core/game/types'
import type { Player } from '~/types/player'
import type { Match } from '~/types/match'
import type { PresenceMeta, RoomChannel } from '~/composables/useRoomChannel'
import type { Intent, RoomState } from '~/types/online'
import { useOnlineStore } from '~/stores/online'
import { useGameStore } from '~/stores/game'

// ---- fakes -----------------------------------------------------------------
type Row = { id: string } & Record<string, unknown>
const tables: Record<string, Map<string, Row>> = {}
const table = (name: string) => (tables[name] ??= new Map())
const fakeDb = {
  openDB: vi.fn(async () => ({})),
  put: vi.fn(async (name: string, value: Row) => {
    table(name).set(value.id, value)
    return value.id
  }),
  get: vi.fn(async (name: string, key: string) => table(name).get(key)),
  remove: vi.fn(async (name: string, key: string) => {
    table(name).delete(key)
  }),
  archiveMatch: vi.fn(async (match: Match, gameId: string) => {
    table('matches').set(match.id, match as unknown as Row)
    table('activeGames').delete(gameId)
  }),
}
vi.mock('~/composables/useIndexedDB', () => ({ useIndexedDB: () => fakeDb }))
vi.mock('~/composables/useSupabase', () => ({ useSupabase: () => ({ isConfigured: true, getClient: () => ({}) }) }))

type FakeRoom = RoomChannel & {
  sent: Array<{ event: string; payload: unknown }>
  emit: (event: string, payload: unknown) => void
  setPresence: (list: PresenceMeta[]) => void
  joined: PresenceMeta | null
  left: boolean
}
const rooms: FakeRoom[] = []
const makeRoom = (): FakeRoom => {
  const handlers = new Map<string, Array<(p: unknown) => void>>()
  const connected: Array<() => void> = []
  const room: FakeRoom = {
    status: ref('idle'),
    presence: ref<PresenceMeta[]>([]),
    sent: [],
    joined: null,
    left: false,
    join: vi.fn(async (meta: PresenceMeta) => {
      room.joined = meta
      room.status.value = 'connected'
      room.presence.value = [meta]
      connected.forEach(h => h())
    }),
    leave: vi.fn(async () => {
      room.left = true
      room.status.value = 'idle'
    }),
    send: vi.fn(async (event: string, payload: unknown) => {
      room.sent.push({ event, payload: JSON.parse(JSON.stringify(payload)) })
    }),
    on: (event, handler) => {
      handlers.set(event, [...(handlers.get(event) ?? []), handler])
    },
    onConnected: handler => {
      connected.push(handler)
    },
    emit: (event, payload) => handlers.get(event)?.forEach(h => h(payload)),
    setPresence: list => {
      room.presence.value = list
    },
  }
  rooms.push(room)
  return room
}
vi.mock('~/composables/useRoomChannel', () => ({ createRoomChannel: vi.fn(() => makeRoom()) }))

const d = (score: number, m: 1 | 2 | 3 = 1): Dart => ({ score, multiplier: m, totalValue: score * m, segment: '' })
const player = (id: string, name: string): Player => ({
  id,
  name,
  createdAt: new Date(),
  updatedAt: new Date(),
  stats: { gamesPlayed: 0, gamesWon: 0, totalDarts: 0, totalScore: 0, averageScore: 0, highestCheckout: 0, checkoutPercentage: 0 },
})
const anna = player('anna', 'Anna')
const guestMeta: PresenceMeta = { playerId: 'ben', name: 'Ben', role: 'guest' }
const flush = async () => {
  await nextTick()
  await new Promise(r => setTimeout(r, 0))
}
const lastState = (room: FakeRoom): RoomState => room.sent.filter(m => m.event === 'state').at(-1)!.payload as RoomState
const intent = (room: FakeRoom, i: Intent) => room.emit('intent', i)

describe('online store · host', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    for (const t of Object.values(tables)) t.clear()
    rooms.length = 0
    vi.clearAllMocks()
  })

  const hostLobby = async () => {
    const online = useOnlineStore()
    const code = await online.createRoom(anna)
    const room = rooms[0]!
    room.setPresence([{ playerId: 'anna', name: 'Anna', role: 'host' }, guestMeta])
    return { online, room, code }
  }

  const hostGame = async (mode: '301' | '501' = '301') => {
    const ctx = await hostLobby()
    ctx.online.updateConfig({ mode })
    const game = await ctx.online.start()
    ctx.room.sent.length = 0
    return { ...ctx, game, gameStore: useGameStore() }
  }

  it('createRoom joins as host with a valid code and announces the lobby', async () => {
    const { online, room, code } = await hostLobby()
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/)
    expect(online.role).toBe('host')
    expect(online.code).toBe(code)
    expect(room.joined).toEqual({ playerId: 'anna', name: 'Anna', role: 'host' })
    expect(lastState(room).phase).toBe('lobby')
    expect(online.status).toBe('connected')
  })

  it('updateConfig merges settings and broadcasts', async () => {
    const { online, room } = await hostLobby()
    online.updateConfig({ settings: { legs: 3 }, bots: ['pro'] })
    await flush()
    const state = lastState(room)
    expect(state.config.settings).toEqual({ doubleIn: false, doubleOut: true, sets: 1, legs: 3 })
    expect(state.config.bots).toEqual(['pro'])
  })

  it('start builds the game: host first, guests, then bots; game carries the room code', async () => {
    const { online, room, code } = await hostLobby()
    online.updateConfig({ mode: '501', bots: ['easy'] })
    const game = await online.start()
    expect(game.players.map(p => p.playerId)).toEqual(['anna', 'ben', expect.stringMatching(/^bot-easy-/)])
    expect(game.players[2].isBot).toBe(true)
    expect(game.online).toEqual({ code, hostPlayerId: 'anna' })
    expect(online.phase).toBe('active')
    const state = lastState(room)
    expect(state.phase).toBe('active')
    expect(state.game?.id).toBe(game.id)
  })

  it('applies a dart intent from the current thrower and broadcasts the pending darts', async () => {
    const { room, gameStore } = await hostGame()
    intent(room, { from: 'anna', type: 'dart', dart: d(20, 3) })
    await flush()
    expect(gameStore.pendingDarts).toHaveLength(1)
    expect(lastState(room).pendingDarts).toEqual([d(20, 3)])
  })

  it('ignores dart and submit intents from a player who is not on throw', async () => {
    const { room, gameStore } = await hostGame()
    intent(room, { from: 'ben', type: 'dart', dart: d(20, 3) })
    intent(room, { from: 'ben', type: 'submit' })
    await flush()
    expect(gameStore.pendingDarts).toHaveLength(0)
    expect(gameStore.currentGame?.turns).toHaveLength(0)
    expect(room.sent.filter(m => m.event === 'state')).toHaveLength(0)
  })

  it('submit intent plays the turn and exposes the outcome for toasts', async () => {
    const { online, room, gameStore } = await hostGame()
    for (const dart of [d(20, 3), d(20, 3), d(20, 3)]) intent(room, { from: 'anna', type: 'dart', dart })
    intent(room, { from: 'anna', type: 'submit' })
    await flush()
    expect(gameStore.currentGame?.turns).toHaveLength(1)
    expect(online.lastRemoteOutcome?.turn.totalScore).toBe(180)
    expect(lastState(room).game?.players[0].remainingScore).toBe(121)
  })

  it('undo intent: thrower of the last turn may take it back, others may not', async () => {
    const { room, gameStore } = await hostGame()
    for (const dart of [d(20, 3), d(20, 3), d(20, 3)]) intent(room, { from: 'anna', type: 'dart', dart })
    intent(room, { from: 'anna', type: 'submit' })
    await flush()
    intent(room, { from: 'ben', type: 'undo' })
    await flush()
    expect(gameStore.currentGame?.turns).toHaveLength(1)
    intent(room, { from: 'anna', type: 'undo' })
    await flush()
    expect(gameStore.currentGame?.turns).toHaveLength(0)
    expect(gameStore.pendingDarts).toHaveLength(0)
  })

  it('undo intent with pending darts removes the last pending dart of the thrower', async () => {
    const { room, gameStore } = await hostGame()
    intent(room, { from: 'anna', type: 'dart', dart: d(20, 3) })
    intent(room, { from: 'anna', type: 'dart', dart: d(19, 3) })
    intent(room, { from: 'anna', type: 'undo' })
    await flush()
    expect(gameStore.pendingDarts).toEqual([d(20, 3)])
  })

  it('answers sync with the current state', async () => {
    const { room } = await hostGame()
    room.emit('sync', { from: 'ben' })
    await flush()
    expect(room.sent.filter(m => m.event === 'state')).toHaveLength(1)
    expect(lastState(room).phase).toBe('active')
  })

  it('a finished game switches the phase to completed and broadcasts it', async () => {
    const { online, room } = await hostGame('301')
    const play = async (from: string, darts: Dart[]) => {
      for (const dart of darts) intent(room, { from, type: 'dart', dart })
      intent(room, { from, type: 'submit' })
      await flush()
    }
    await play('anna', [d(20, 3), d(20, 3), d(20, 3)]) // 121
    await play('ben', [d(5)])
    await play('anna', [d(20, 3), d(13), d(4, 2)]) // 40
    await play('ben', [d(5)])
    await play('anna', [d(20, 2)]) // checkout
    expect(online.phase).toBe('completed')
    expect(lastState(room).phase).toBe('completed')
    expect(lastState(room).game?.status).toBe('completed')
  })

  it('abandon broadcasts the phase and leaves the room', async () => {
    const { online, room } = await hostGame()
    await online.abandon()
    expect(lastState(room).phase).toBe('abandoned')
    expect(room.left).toBe(true)
    expect(online.role).toBeNull()
  })

  it('rehost rejoins an existing online game as host and announces it', async () => {
    const { online, code, gameStore } = await hostGame()
    await online.abandon()
    rooms.length = 0
    // the game still lives in the game store (host reloaded the game page)
    await online.rehost(code, anna)
    const room = rooms[0]!
    expect(room.joined?.role).toBe('host')
    expect(online.phase).toBe('active')
    expect(lastState(room).game?.id).toBe(gameStore.currentGame?.id)
  })
})
