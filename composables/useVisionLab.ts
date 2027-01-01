/**
 * Storage for the capture tool (`/vision-lab`, spec phase 0): one recording
 * session with its frames in its own IndexedDB database, so a crash or reload
 * in the middle of 300 darts does not lose the work. Exported as a ZIP for
 * `npm run vision:eval`.
 */
import { ref } from 'vue'
import type { LabRecord, LabSession, LabTruth } from '~/core/vision/evaluation'
import type { BoardCalibration, Rect, VisionEvent } from '~/core/vision/types'
import { zipStore } from '~/utils/zipStore'
import type { ZipEntry } from '~/utils/zipStore'

const DB_NAME = 'DartVisionLab'
const FRAMES = 'frames'
const META = 'meta'
const SESSION_KEY = 'session'

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(FRAMES)
      request.result.createObjectStore(META)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const run = async <T>(store: string, mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await openDb()
  try {
    // Resolve on commit, not on the request: a full disk only shows when the transaction aborts
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(store, mode)
      const request = action(transaction.objectStore(store))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error ?? request.error)
      transaction.onerror = () => reject(transaction.error ?? request.error)
    })
  } finally {
    db.close()
  }
}

const frameName = (id: number): string => `frames/${String(id).padStart(4, '0')}.png`

export const useVisionLab = () => {
  const session = ref<LabSession | null>(null)
  const saving = ref(0)
  /** Frames that could not be stored (storage full): the session is incomplete then. */
  const failedFrames = ref(0)

  const persist = async (): Promise<void> => {
    if (!session.value) return
    const plain = JSON.parse(JSON.stringify(session.value)) as LabSession
    await run(META, 'readwrite', store => store.put(plain, SESSION_KEY))
  }

  /** Load a session left over from an earlier visit. */
  const load = async (): Promise<void> => {
    session.value = (await run<LabSession | undefined>(META, 'readonly', store => store.get(SESSION_KEY))) ?? null
  }

  const begin = async (calibration: BoardCalibration, roi: Rect, note: string): Promise<void> => {
    await clear()
    failedFrames.value = 0
    session.value = {
      version: 1,
      createdAt: Date.now(),
      userAgent: navigator.userAgent,
      note,
      video: { width: calibration.imageWidth, height: calibration.imageHeight },
      calibration: JSON.parse(JSON.stringify(calibration)) as BoardCalibration,
      roi: { ...roi },
      records: [],
    }
    await persist()
  }

  /** Keep the PNG of an evaluated frame. Call right after the frame was drawn. */
  const saveFrame = (canvas: HTMLCanvasElement, id: number): void => {
    saving.value++
    canvas.toBlob((blob) => {
      // The buffer is read before the transaction opens: IndexedDB transactions do not survive an await
      const write = blob
        ? blob.arrayBuffer().then(buffer => run(FRAMES, 'readwrite', store => store.put(buffer, id)))
        : Promise.resolve()
      void write.catch(() => {
        failedFrames.value++
      }).finally(() => {
        saving.value--
      })
    }, 'image/png')
  }

  const dropFrame = async (id: number): Promise<void> => {
    await run(FRAMES, 'readwrite', store => store.delete(id))
  }

  /** Result of the live pipeline for frame `id`. */
  const addResult = async (id: number, t: number, events: VisionEvent[], ms: number): Promise<void> => {
    const current = session.value
    if (!current) return
    const empty = current.records.length === 0
    const record: LabRecord = { id, t, frame: frameName(id), events, ms }
    if (empty) record.empty = true
    else if (events.length === 0) {
      record.truth = { kind: 'none' }
      record.autoTruth = true
    }
    current.records.push(record)
    await persist()
  }

  /** A dart the pipeline never noticed (no frame). */
  const addMissed = async (truth: LabTruth): Promise<void> => {
    const current = session.value
    if (!current) return
    // Negative: frame ids count up from 1 and must never collide with these
    const id = -(current.records.length + 1)
    current.records.push({ id, t: Date.now(), frame: null, events: [], truth })
    await persist()
  }

  const setTruth = async (id: number, truth: LabTruth | undefined): Promise<void> => {
    const record = session.value?.records.find(r => r.id === id)
    if (!record) return
    record.truth = truth
    record.autoTruth = undefined
    await persist()
  }

  const setNote = async (note: string): Promise<void> => {
    if (!session.value) return
    session.value.note = note
    await persist()
  }

  const frameBytes = async (id: number): Promise<Uint8Array | null> => {
    const buffer = await run<ArrayBuffer | undefined>(FRAMES, 'readonly', store => store.get(id))
    return buffer ? new Uint8Array(buffer) : null
  }

  const exportZip = async (): Promise<File | null> => {
    const current = session.value
    if (!current) return null
    const entries: ZipEntry[] = [{ name: 'session.json', data: new TextEncoder().encode(JSON.stringify(current, null, 1)) }]
    for (const record of current.records) {
      if (!record.frame) continue
      const bytes = await frameBytes(record.id)
      if (bytes) entries.push({ name: record.frame, data: bytes })
    }
    const stamp = new Date(current.createdAt).toISOString().slice(0, 16).replace(/[-:T]/g, '')
    return new File(zipStore(entries) as BlobPart[], `vision-lab-${stamp}.zip`, { type: 'application/zip' })
  }

  const clear = async (): Promise<void> => {
    await run(FRAMES, 'readwrite', store => store.clear())
    await run(META, 'readwrite', store => store.clear())
    session.value = null
  }

  return { session, saving, failedFrames, load, begin, saveFrame, dropFrame, addResult, addMissed, setTruth, setNote, frameBytes, exportZip, clear }
}
