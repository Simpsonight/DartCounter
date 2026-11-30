import type { Player } from '~/types/player'
import type { Match } from '~/types/match'
import type { Game } from '~/types/game'

const DB_NAME = 'DartCounterDB'
const DB_VERSION = 1

export interface DBSchema {
  players: Player
  matches: Match
  activeGames: Game
  settings: { key: string; value: unknown }
}

export type StoreName = keyof DBSchema

let dbInstance: IDBDatabase | null = null
let openPromise: Promise<IDBDatabase> | null = null

const resetConnection = () => {
  dbInstance = null
  openPromise = null
}

const describeError = (prefix: string, error: DOMException | null | undefined): Error =>
  new Error(error ? `${prefix}: ${error.name}: ${error.message}` : prefix)

const upgrade = (db: IDBDatabase) => {
  if (!db.objectStoreNames.contains('players')) {
    const playerStore = db.createObjectStore('players', { keyPath: 'id' })
    playerStore.createIndex('name', 'name', { unique: false })
    playerStore.createIndex('createdAt', 'createdAt', { unique: false })
  }
  if (!db.objectStoreNames.contains('matches')) {
    const matchStore = db.createObjectStore('matches', { keyPath: 'id' })
    matchStore.createIndex('completedAt', 'completedAt', { unique: false })
    matchStore.createIndex('gameMode', 'gameMode', { unique: false })
    matchStore.createIndex('winnerId', 'winnerId', { unique: false })
  }
  if (!db.objectStoreNames.contains('activeGames')) {
    const gameStore = db.createObjectStore('activeGames', { keyPath: 'id' })
    gameStore.createIndex('startedAt', 'startedAt', { unique: false })
    gameStore.createIndex('status', 'status', { unique: false })
  }
  if (!db.objectStoreNames.contains('settings')) {
    db.createObjectStore('settings', { keyPath: 'key' })
  }
}

export const useIndexedDB = () => {
  /**
   * Open (or reuse) the database connection. Concurrent callers share one
   * pending open. The connection is dropped on `versionchange` so another tab
   * can upgrade the schema.
   */
  const openDB = (): Promise<IDBDatabase> => {
    if (import.meta.server || typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB is not available'))
    }
    if (dbInstance) return Promise.resolve(dbInstance)
    if (openPromise) return openPromise

    openPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION)

      request.onerror = () => {
        resetConnection()
        reject(describeError('Failed to open database', request.error))
      }
      request.onblocked = () => {
        resetConnection()
        reject(new Error('IndexedDB upgrade blocked by another tab'))
      }
      request.onupgradeneeded = (event) => {
        upgrade((event.target as IDBOpenDBRequest).result)
      }
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          db.close()
          resetConnection()
        }
        db.onclose = resetConnection
        dbInstance = db
        resolve(db)
      }
    })
    return openPromise
  }

  /** Run a read request and resolve with its result. */
  const read = async <R>(storeName: StoreName, run: (store: IDBObjectStore) => IDBRequest<R>): Promise<R> => {
    const db = await openDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction([storeName], 'readonly')
      const request = run(tx.objectStore(storeName))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(describeError(`Read from ${storeName} failed`, request.error))
    })
  }

  /**
   * Run one or more write requests in a single transaction. Resolves only when
   * the transaction has committed, so quota or constraint errors surface.
   */
  const write = async <R>(
    storeNames: StoreName[],
    run: (tx: IDBTransaction) => IDBRequest<R> | undefined,
  ): Promise<R | undefined> => {
    const db = await openDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeNames, 'readwrite')
      let result: R | undefined
      const request = run(tx)
      if (request) {
        request.onsuccess = () => {
          result = request.result
        }
      }
      tx.oncomplete = () => resolve(result)
      tx.onerror = () => reject(describeError(`Write to ${storeNames.join(',')} failed`, tx.error))
      tx.onabort = () => reject(describeError(`Write to ${storeNames.join(',')} aborted`, tx.error))
    })
  }

  const add = async <T extends StoreName>(storeName: T, value: DBSchema[T]): Promise<string> =>
    (await write([storeName], tx => tx.objectStore(storeName).add(value))) as string

  const put = async <T extends StoreName>(storeName: T, value: DBSchema[T]): Promise<string> =>
    (await write([storeName], tx => tx.objectStore(storeName).put(value))) as string

  const get = <T extends StoreName>(storeName: T, key: string): Promise<DBSchema[T] | undefined> =>
    read(storeName, store => store.get(key) as IDBRequest<DBSchema[T] | undefined>)

  const getAll = <T extends StoreName>(storeName: T): Promise<DBSchema[T][]> =>
    read(storeName, store => store.getAll() as IDBRequest<DBSchema[T][]>)

  const getAllByIndex = <T extends StoreName>(
    storeName: T,
    indexName: string,
    value: IDBValidKey | IDBKeyRange,
  ): Promise<DBSchema[T][]> =>
    read(storeName, store => store.index(indexName).getAll(value) as IDBRequest<DBSchema[T][]>)

  const remove = async (storeName: StoreName, key: string): Promise<void> => {
    await write([storeName], tx => tx.objectStore(storeName).delete(key))
  }

  const clear = async (storeName: StoreName): Promise<void> => {
    await write([storeName], tx => tx.objectStore(storeName).clear())
  }

  const count = (storeName: StoreName): Promise<number> => read(storeName, store => store.count())

  /**
   * Archive a finished game: store the match and delete the active game in
   * one transaction, so a failure leaves both stores untouched.
   */
  const archiveMatch = async (match: Match, gameId: string): Promise<void> => {
    await write(['matches', 'activeGames'], (tx) => {
      tx.objectStore('matches').put(match)
      tx.objectStore('activeGames').delete(gameId)
      return undefined
    })
  }

  return {
    openDB,
    add,
    put,
    get,
    getAll,
    getAllByIndex,
    remove,
    clear,
    count,
    archiveMatch,
  }
}
