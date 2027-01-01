import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import type { Dart } from '~/core/game/types'
import type { Player } from '~/types/player'
import type { Match } from '~/types/match'
import { useGameStore } from '~/stores/game'

// In-memory fake of the IndexedDB composable
type Row = { id: string } & Record<string, unknown>
const stores: Record<string, Map<string, Row>> = {}
const table = (name: string) => (stores[name] ??= new Map())
const fakeDb = {
  openDB: vi.fn(async () => ({})),
  add: vi.fn(async (name: string, value: Row) => {
    if (table(name).has(value.id)) throw new Error('ConstraintError')
    table(name).set(value.id, value)
    return value.id
  }),
  put: vi.fn(async (name: string, value: Row) => {
    table(name).set(value.id, value)
    return value.id
  }),
  get: vi.fn(async (name: string, key: string) => table(name).get(key)),
  getAll: vi.fn(async (name: string) => [...table(name).values()]),
  remove: vi.fn(async (name: string, key: string) => {
    table(name).delete(key)
  }),
  archiveMatch: vi.fn(async (match: Match, gameId: string) => {
    table('matches').set(match.id, match as unknown as Row)
    table('activeGames').delete(gameId)
  }),
}
vi.mock('~/composables/useIndexedDB', () => ({ useIndexedDB: () => fakeDb }))

const d = (score: number, m: 1 | 2 | 3 = 1): Dart => ({ score, multiplier: m, totalValue: score * m, segment: '' })
const T20x3 = [d(20, 3), d(20, 3), d(20, 3)]
const player = (id: string, name: string): Player => ({
  id,
  name,
  createdAt: new Date(),
  updatedAt: new Date(),
  stats: { gamesPlayed: 0, gamesWon: 0, totalDarts: 0, totalScore: 0, averageScore: 0, highestCheckout: 0, checkoutPercentage: 0 },
})
const std = { doubleIn: false, doubleOut: true, sets: 1, legs: 1 }

const throwTurn = async (store: ReturnType<typeof useGameStore>, darts: Dart[]) => {
  for (const dart of darts) store.addDart(dart)
  return store.submitTurn()
}

describe('game store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    for (const t of Object.values(stores)) t.clear()
    vi.clearAllMocks()
  })

  it('submitTurn applies pending darts and returns outcome', async () => {
    const store = useGameStore()
    await store.createGame('501', [player('a', 'A'), player('b', 'B')], std)
    const outcome = await throwTurn(store, T20x3)
    expect(outcome?.isBust).toBe(false)
    expect(store.pendingDarts).toEqual([])
    expect(store.currentGame?.players[0].remainingScore).toBe(321)
    const saved = table('activeGames').get(store.currentGame!.id) as unknown as { turns: unknown[] }
    expect(saved.turns).toHaveLength(1)
  })

  it('submitTurn returns null without pending darts', async () => {
    const store = useGameStore()
    await store.createGame('501', [player('a', 'A')], std)
    expect(await store.submitTurn()).toBeNull()
  })

  it('submitTurn is ignored while submitting', async () => {
    const store = useGameStore()
    await store.createGame('501', [player('a', 'A'), player('b', 'B')], std)
    for (const dart of T20x3) store.addDart(dart)
    const [first, second] = await Promise.all([store.submitTurn(), store.submitTurn()])
    expect(first).not.toBeNull()
    expect(second).toBeNull()
    expect(store.currentGame?.turns).toHaveLength(1)
  })

  it('addDart ignores a fourth dart', async () => {
    const store = useGameStore()
    await store.createGame('501', [player('a', 'A')], std)
    for (const dart of [...T20x3, d(5)]) store.addDart(dart)
    expect(store.pendingDarts).toHaveLength(3)
  })

  it('addDart ignores darts once the turn is already complete (bust or checkout)', async () => {
    const store = useGameStore()
    await store.createGame('301', [player('a', 'A'), player('b', 'B')], std)
    await throwTurn(store, T20x3) // a 301 → 121
    await throwTurn(store, [d(5)]) // b
    store.addDart(d(20, 3)) // 121 → 61
    store.addDart(d(20, 3)) // 61 → 1 with double-out = bust, turn complete
    store.addDart(d(5)) // tapped during the auto-submit window → ignored
    expect(store.pendingDarts).toHaveLength(2)
    const outcome = await store.submitTurn()
    expect(outcome?.isBust).toBe(true)
    expect(store.currentGame?.players[0].dartCount).toBe(5)
  })

  it('undoLastDart pops pending first', async () => {
    const store = useGameStore()
    await store.createGame('501', [player('a', 'A')], std)
    store.addDart(d(20, 3))
    store.addDart(d(19, 3))
    await store.undoLastDart()
    expect(store.pendingDarts).toEqual([d(20, 3)])
    expect(store.currentGame?.turns).toHaveLength(0)
  })

  it('undoLastDart on committed turn yields pending darts', async () => {
    const store = useGameStore()
    await store.createGame('501', [player('a', 'A'), player('b', 'B')], std)
    await throwTurn(store, [d(20, 3), d(19, 3), d(5)])
    await store.undoLastDart()
    expect(store.pendingDarts).toEqual([d(20, 3), d(19, 3)])
    expect(store.currentGame?.turns).toHaveLength(0)
    expect(store.currentGame?.currentPlayerIndex).toBe(0)
    expect(store.currentGame?.players[0].remainingScore).toBe(501)
  })

  it('undoLastTurn restores previous state and persists', async () => {
    const store = useGameStore()
    await store.createGame('501', [player('a', 'A'), player('b', 'B')], std)
    await throwTurn(store, T20x3)
    await store.undoLastTurn()
    expect(store.currentGame?.turns).toHaveLength(0)
    expect(store.currentGame?.players[0].remainingScore).toBe(501)
    const saved = table('activeGames').get(store.currentGame!.id) as unknown as { turns: unknown[] }
    expect(saved.turns).toHaveLength(0)
  })

  it('match won archives in one call', async () => {
    const store = useGameStore()
    await store.createGame('301', [player('a', 'A'), player('b', 'B')], std)
    await throwTurn(store, T20x3) // a 301 → 121
    await throwTurn(store, T20x3) // b
    await throwTurn(store, [d(20, 3), d(13, 1), d(4, 2)]) // a 121 → 40 (60 + 13 + 8)
    await throwTurn(store, T20x3) // b
    const outcome = await throwTurn(store, [d(20, 2)]) // a checkout
    expect(outcome?.matchWon).toBe(true)
    expect(fakeDb.archiveMatch).toHaveBeenCalledTimes(1)
    expect(table('activeGames').size).toBe(0)
    const matches = [...table('matches').values()] as unknown as Match[]
    expect(matches).toHaveLength(1)
    expect(matches[0].winnerId).toBe('a')
    expect(matches[0].legsWon).toEqual({ a: 1 })
    expect(matches[0].players[0].finalScore).toBe(0)
    expect(typeof matches[0].completedAt).toBe('number')
    expect(store.currentGame?.status).toBe('completed')
    expect(store.canUndo).toBe(false)
  })

  it('loadGame normalizes legacy record and replays', async () => {
    const legacy = {
      id: 'legacy-1',
      mode: '501',
      status: 'active',
      players: [
        { playerId: 'a', playerName: 'A', remainingScore: 999, turnCount: 0, dartCount: 0, averageScore: 0, checkoutAttempts: 0, successfulCheckouts: 0, hasStarted: true },
        { playerId: 'b', playerName: 'B', remainingScore: 999, turnCount: 0, dartCount: 0, averageScore: 0, checkoutAttempts: 0, successfulCheckouts: 0, hasStarted: true },
      ],
      currentPlayerIndex: 0,
      turns: [
        { id: 't1', gameId: 'legacy-1', playerId: 'a', turnNumber: 1, setNumber: 1, legNumber: 1, darts: T20x3, scoreBeforeTurn: 501, scoreAfterTurn: 321, totalScore: 180, isBust: false, isCheckout: false, timestamp: new Date() },
        { id: 't2', gameId: 'legacy-1', playerId: 'b', turnNumber: 1, setNumber: 1, legNumber: 1, darts: [d(5)], scoreBeforeTurn: 501, scoreAfterTurn: 496, totalScore: 5, isBust: false, isCheckout: false, timestamp: new Date() },
      ],
      settings: { doubleIn: false, doubleOut: true },
      startedAt: new Date(0),
      currentSet: 1,
      currentLeg: 1,
      setsWon: { a: 0, b: 0 },
      legsWon: { a: 0, b: 0 },
    }
    table('activeGames').set(legacy.id, legacy as unknown as Row)

    const store = useGameStore()
    const game = await store.loadGame('legacy-1')
    expect(game).toBeDefined()
    expect(store.currentGame?.startedAt).toBe(0)
    expect(store.currentGame?.startingPlayerIndex).toBe(0)
    expect(store.currentGame?.settings).toEqual(std)
    expect(typeof store.currentGame?.turns[0].timestamp).toBe('number')
    // derived state is rebuilt from turns, not trusted from the record
    expect(store.currentGame?.players[0].remainingScore).toBe(321)
    expect(store.currentGame?.players[0].pointsScored).toBe(180)
    expect(store.currentGame?.players[1].remainingScore).toBe(496)
    expect(store.currentGame?.currentPlayerIndex).toBe(0)
    expect(store.pendingDarts).toEqual([])
  })

  it('replacePendingDart corrects one dart of the turn in progress', async () => {
    const store = useGameStore()
    await store.createGame('501', [player('a', 'A')], std)
    store.addDart(d(20, 3)); store.addDart(d(5)); store.addDart(d(1))
    store.replacePendingDart(1, d(20))
    expect(store.pendingDarts.map(x => x.totalValue)).toEqual([60, 20, 1])
    const outcome = await store.submitTurn()
    expect(outcome?.turn.totalScore).toBe(81)
  })

  it('replacePendingDart drops darts after a replacement that ends the turn', async () => {
    const store = useGameStore()
    await store.createGame('301', [player('a', 'A')], std)
    await throwTurn(store, T20x3) // 121
    await throwTurn(store, [d(20, 3), d(20), d(1)]) // 40
    store.addDart(d(20)); store.addDart(d(5)); store.addDart(d(5))
    store.replacePendingDart(0, d(20, 2)) // the first dart was the checkout
    expect(store.pendingDarts).toHaveLength(1)
    const outcome = await store.submitTurn()
    expect(outcome?.matchWon).toBe(true)
  })

  it('fillWithMisses completes the turn with misses and stops at three darts', async () => {
    const store = useGameStore()
    await store.createGame('501', [player('a', 'A')], std)
    store.addDart(d(20, 3))
    store.fillWithMisses()
    expect(store.pendingDarts.map(x => x.segment)).toEqual(['', 'Miss', 'Miss'])
    store.fillWithMisses()
    expect(store.pendingDarts).toHaveLength(3)
    const outcome = await store.submitTurn()
    expect(outcome?.turn.totalScore).toBe(60)
  })

  it('abandonGame removes the active game', async () => {
    const store = useGameStore()
    await store.createGame('501', [player('a', 'A')], std)
    const id = store.currentGame!.id
    await store.abandonGame()
    expect(store.currentGame).toBeNull()
    expect(table('activeGames').has(id)).toBe(false)
  })
})
