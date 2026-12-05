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
    expect(lastState(room).pendingDarts).toEqual([{ score: 20, multiplier: 3, totalValue: 60, segment: 'T20' }])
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

  it('undo intent: the thrower of the last turn gets it back with the last dart removed; others may not', async () => {
    const { room, gameStore } = await hostGame()
    for (const dart of [d(20, 3), d(19, 3), d(5)]) intent(room, { from: 'anna', type: 'dart', dart })
    intent(room, { from: 'anna', type: 'submit' })
    await flush()
    expect(gameStore.currentPlayer?.playerId).toBe('ben')
    intent(room, { from: 'ben', type: 'undo' })
    await flush()
    expect(gameStore.currentGame?.turns).toHaveLength(1)
    intent(room, { from: 'anna', type: 'undo' })
    await flush()
    expect(gameStore.currentGame?.turns).toHaveLength(0)
    expect(gameStore.currentPlayer?.playerId).toBe('anna')
    expect(gameStore.pendingDarts).toMatchObject([{ score: 20, multiplier: 3 }, { score: 19, multiplier: 3 }])
    expect(lastState(room).pendingDarts).toHaveLength(2)
  })

  it('undo intent with pending darts removes the last pending dart of the thrower', async () => {
    const { room, gameStore } = await hostGame()
    intent(room, { from: 'anna', type: 'dart', dart: d(20, 3) })
    intent(room, { from: 'anna', type: 'dart', dart: d(19, 3) })
    intent(room, { from: 'anna', type: 'undo' })
    await flush()
    expect(gameStore.pendingDarts).toMatchObject([{ score: 20, multiplier: 3, totalValue: 60 }])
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

describe('online store · guest', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    for (const t of Object.values(tables)) t.clear()
    rooms.length = 0
    vi.clearAllMocks()
  })

  const ben = player('ben', 'Ben')

  /** A finished 301 game between anna and ben, built with the real reducer. */
  const buildGames = async () => {
    const gameStore = useGameStore()
    const game0 = await gameStore.createGame('301', [anna, ben], { doubleIn: false, doubleOut: true, sets: 1, legs: 1 }, { code: 'ABCD23', hostPlayerId: 'anna' })
    const snapshots = [JSON.parse(JSON.stringify(game0))]
    const play = async (darts: Dart[]) => {
      for (const dart of darts) gameStore.addDart(dart)
      await gameStore.submitTurn()
      snapshots.push(JSON.parse(JSON.stringify(gameStore.currentGame)))
    }
    await play([d(20, 3), d(20, 3), d(20, 3)]) // anna 121
    await play([d(5)]) // ben 296
    await play([d(20, 3), d(13), d(4, 2)]) // anna 40
    await play([d(5)]) // ben 291
    await play([d(20, 2)]) // anna checkout
    table('matches').clear()
    table('activeGames').clear()
    return snapshots
  }

  const state = (over: Partial<RoomState>): RoomState => ({
    phase: 'active',
    config: { mode: '301', settings: { doubleIn: false, doubleOut: true, sets: 1, legs: 1 }, bots: [] },
    game: null,
    pendingDarts: [],
    ...over,
  })

  const guestJoined = async () => {
    const online = useOnlineStore()
    await online.join('ABCD23', ben)
    const room = rooms[0]!
    room.setPresence([{ playerId: 'anna', name: 'Anna', role: 'host' }, { playerId: 'ben', name: 'Ben', role: 'guest' }])
    return { online, room }
  }

  it('join subscribes as guest and asks the host for a sync', async () => {
    const { online, room } = await guestJoined()
    expect(online.role).toBe('guest')
    expect(online.code).toBe('ABCD23')
    expect(room.joined).toEqual({ playerId: 'ben', name: 'Ben', role: 'guest' })
    expect(room.sent).toEqual([{ event: 'sync', payload: { from: 'ben' } }])
    expect(online.hostPresent).toBe(true)
  })

  it('mirrors state: phase, config, game and the host\'s pending darts', async () => {
    const [g0] = await buildGames()
    const { online, room } = await guestJoined()
    room.emit('state', state({ phase: 'lobby', game: null }))
    expect(online.phase).toBe('lobby')
    expect(online.config.mode).toBe('301')
    room.emit('state', state({ game: g0, pendingDarts: [d(20, 3)] }))
    expect(online.mirrorGame?.id).toBe(g0.id)
    expect(online.guestPending).toEqual([d(20, 3)])
    expect(online.isMyTurn).toBe(false) // anna is on throw
  })

  it('sendDart appends locally for instant feedback and sends an intent', async () => {
    const [, g1] = await buildGames()
    const { online, room } = await guestJoined()
    room.emit('state', state({ game: g1 })) // ben on throw
    expect(online.isMyTurn).toBe(true)
    online.sendDart(d(5))
    online.sendDart(d(5))
    expect(online.guestPending).toEqual([d(5), d(5)])
    expect(room.sent.filter(m => m.event === 'intent').map(m => m.payload)).toEqual([
      { from: 'ben', type: 'dart', dart: d(5) },
      { from: 'ben', type: 'dart', dart: d(5) },
    ])
  })

  it('a stale echo (prefix of the local pending darts) does not shrink them; the turn still completes', async () => {
    const [, g1, g2] = await buildGames()
    const { online, room } = await guestJoined()
    room.emit('state', state({ game: g1 }))
    online.sendDart(d(5))
    online.sendDart(d(5))
    online.sendDart(d(5))
    room.emit('state', state({ game: g1, pendingDarts: [d(5)] })) // echo of the first tap arrives late
    expect(online.guestPending).toEqual([d(5), d(5), d(5)])
    room.emit('state', state({ game: g1, pendingDarts: [d(5), d(5), d(5)] }))
    expect(online.guestPending).toEqual([d(5), d(5), d(5)])
    room.emit('state', state({ game: g2, pendingDarts: [] })) // host played the turn
    expect(online.guestPending).toEqual([])
  })

  it('a conflicting echo from the host wins over the local pending darts', async () => {
    const [, g1] = await buildGames()
    const { online, room } = await guestJoined()
    room.emit('state', state({ game: g1 }))
    online.sendDart(d(5))
    online.sendDart(d(5))
    room.emit('state', state({ game: g1, pendingDarts: [d(20, 3)] })) // host entered for me
    expect(online.guestPending).toEqual([d(20, 3)])
  })

  it('an empty echo clears local darts once the tap window has passed (host cleared them)', async () => {
    vi.useFakeTimers()
    try {
      const [, g1] = await buildGames()
      const { online, room } = await guestJoined()
      room.emit('state', state({ game: g1 }))
      online.sendDart(d(5))
      room.emit('state', state({ game: g1, pendingDarts: [] })) // stale: within the window, keep local
      expect(online.guestPending).toEqual([d(5)])
      vi.advanceTimersByTime(2000)
      room.emit('state', state({ game: g1, pendingDarts: [] })) // real: host removed my dart
      expect(online.guestPending).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('sendSubmit and sendUndo send intents; undo pops the local pending dart', async () => {
    const [, g1] = await buildGames()
    const { online, room } = await guestJoined()
    room.emit('state', state({ game: g1 }))
    online.sendDart(d(5))
    online.sendUndo()
    expect(online.guestPending).toEqual([])
    online.sendSubmit()
    const intents = room.sent.filter(m => m.event === 'intent').map(m => (m.payload as Intent).type)
    expect(intents).toEqual(['dart', 'undo', 'submit'])
  })

  it('derives the outcome of exactly one newly appended turn', async () => {
    const [g0, g1, g2] = await buildGames()
    const { online, room } = await guestJoined()
    room.emit('state', state({ game: g0 }))
    expect(online.lastMirrorOutcome).toBeNull() // first state: no toast
    room.emit('state', state({ game: g1 }))
    expect(online.lastMirrorOutcome?.turn.totalScore).toBe(180)
    room.emit('state', state({ game: g0 })) // undo: no outcome
    expect(online.lastMirrorOutcome).toBeNull()
    room.emit('state', state({ game: g2 })) // two turns at once (reconnect): no outcome
    expect(online.lastMirrorOutcome).toBeNull()
  })

  it('stores the finished match locally exactly once', async () => {
    const snapshots = await buildGames()
    const finished = snapshots.at(-1)!
    const { online, room } = await guestJoined()
    room.emit('state', state({ phase: 'completed', game: finished }))
    await flush()
    room.emit('state', state({ phase: 'completed', game: finished }))
    await flush()
    expect(online.phase).toBe('completed')
    expect(fakeDb.put.mock.calls.filter(([store]) => store === 'matches')).toHaveLength(1)
    const match = table('matches').get(finished.id) as unknown as Match
    expect(match.winnerId).toBe('anna')
    expect(match.players.map(p => p.playerId)).toEqual(['anna', 'ben'])
  })

  it('abandoned state is mirrored and leave resets the store', async () => {
    const { online, room } = await guestJoined()
    room.emit('state', state({ phase: 'abandoned' }))
    expect(online.phase).toBe('abandoned')
    await online.leave()
    expect(room.left).toBe(true)
    expect(online.role).toBeNull()
    expect(online.mirrorGame).toBeNull()
  })
})

describe('online store · review fixes', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    for (const t of Object.values(tables)) t.clear()
    rooms.length = 0
    vi.clearAllMocks()
  })

  it('lobby state does not carry a previous local game', async () => {
    const gameStore = useGameStore()
    await gameStore.createGame('501', [anna], { doubleIn: false, doubleOut: true, sets: 1, legs: 1 })
    const online = useOnlineStore()
    await online.createRoom(anna)
    const room = rooms[0]!
    expect(lastState(room).phase).toBe('lobby')
    expect(lastState(room).game).toBeNull()
  })

  it('rebuilds a dart intent from score and multiplier and drops invalid ones', async () => {
    const online = useOnlineStore()
    await online.createRoom(anna)
    const room = rooms[0]!
    room.setPresence([{ playerId: 'anna', name: 'Anna', role: 'host' }, guestMeta])
    await online.start()
    const gameStore = useGameStore()
    intent(room, { from: 'anna', type: 'dart', dart: { score: 20, multiplier: 3, totalValue: 500, segment: 'X' } })
    intent(room, { from: 'anna', type: 'dart', dart: { score: 25, multiplier: 3, totalValue: 75, segment: 'T25' } })
    intent(room, { from: 'anna', type: 'dart', dart: { score: 99, multiplier: 1, totalValue: 99, segment: '99' } })
    room.emit('intent', { from: 'anna', type: 'nonsense' })
    room.emit('intent', { type: 'dart', dart: d(5) })
    room.emit('intent', null)
    await flush()
    expect(gameStore.pendingDarts).toEqual([{ score: 20, multiplier: 3, totalValue: 60, segment: 'T20' }])
  })

  it('deriveOutcome ignores an appended turn that does not belong to the expected thrower', async () => {
    const gameStore = useGameStore()
    const ben = player('ben', 'Ben')
    const g0 = JSON.parse(JSON.stringify(await gameStore.createGame('301', [anna, ben], { doubleIn: false, doubleOut: true, sets: 1, legs: 1 })))
    for (const dart of [d(20, 3), d(20, 3), d(20, 3)]) gameStore.addDart(dart)
    await gameStore.submitTurn()
    const g1 = JSON.parse(JSON.stringify(gameStore.currentGame))
    gameStore.addDart(d(5))
    await gameStore.submitTurn()
    const g2 = JSON.parse(JSON.stringify(gameStore.currentGame))
    // a "g1-like" state whose last turn was thrown by ben although anna was on throw in g0
    const forged = { ...g1, turns: [g2.turns[1]] }
    const online = useOnlineStore()
    await online.join('ABCD23', ben)
    const room = rooms[0]!
    const st = (game: unknown) => ({ phase: 'active', config: { mode: '301', settings: g0.settings, bots: [] }, game, pendingDarts: [] })
    room.emit('state', st(g0))
    room.emit('state', st(forged))
    expect(online.lastMirrorOutcome).toBeNull()
    room.emit('state', st(g0))
    room.emit('state', st(g1))
    expect(online.lastMirrorOutcome?.turn.totalScore).toBe(180)
  })
})
