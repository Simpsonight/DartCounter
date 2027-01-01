/**
 * Rear camera stream for camera scoring: start/stop, screen wake lock and
 * recovery after the app was in the background.
 */
import { onBeforeUnmount, ref, shallowRef } from 'vue'

interface WakeLockSentinelLike {
  release: () => Promise<void>
}

export const useCamera = () => {
  const stream = shallowRef<MediaStream | null>(null)
  const error = ref<string | null>(null)
  const starting = ref(false)
  /** Counts returns from the background; consumers refresh their reference frame on change. */
  const resumed = ref(0)
  let highRes = false
  let wakeLock: WakeLockSentinelLike | null = null
  /** Bumped by every stop(): a stream that arrives after that belongs to nobody and is closed again. */
  let generation = 0

  const isSupported = (): boolean => !!import.meta.client && !!navigator.mediaDevices?.getUserMedia

  const requestWakeLock = async () => {
    try {
      const api = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> } }).wakeLock
      if (api && document.visibilityState === 'visible') wakeLock = await api.request('screen')
    } catch {
      // Not available (e.g. low power mode): the screen may dim, scoring still works
    }
  }

  const releaseWakeLock = () => {
    void wakeLock?.release().catch(() => {})
    wakeLock = null
  }

  const open = async (): Promise<MediaStream> =>
    navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: highRes ? 3840 : 1920 },
        height: { ideal: highRes ? 2160 : 1080 },
      },
    })

  const describeError = (e: unknown): string => {
    const name = e instanceof DOMException ? e.name : ''
    if (name === 'NotAllowedError') return 'Kamera-Zugriff wurde nicht erlaubt. Bitte in den Einstellungen freigeben.'
    if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Keine passende Kamera gefunden.'
    if (name === 'NotReadableError') return 'Die Kamera wird gerade von einer anderen App verwendet.'
    return 'Die Kamera konnte nicht gestartet werden.'
  }

  const handleVisibility = async () => {
    if (document.visibilityState !== 'visible' || !stream.value) return
    await requestWakeLock()
    // iOS ends the track when the app goes to the background or the phone is locked
    const track = stream.value.getVideoTracks()[0]
    if (!track || track.readyState === 'ended') {
      const mine = generation
      try {
        const reopened = await open()
        if (mine !== generation) {
          reopened.getTracks().forEach(t => t.stop())
          return
        }
        stream.value = reopened
      } catch (e) {
        if (mine !== generation) return
        error.value = describeError(e)
        stream.value = null
        return
      }
    }
    resumed.value++
  }

  const start = async (options: { highRes?: boolean } = {}): Promise<boolean> => {
    if (!isSupported()) {
      error.value = 'Dieser Browser gibt keinen Zugriff auf die Kamera (HTTPS nötig).'
      return false
    }
    if (starting.value) return false
    stop()
    highRes = options.highRes ?? false
    starting.value = true
    error.value = null
    const mine = generation
    try {
      const opened = await open()
      if (mine !== generation) {
        // Stopped or unmounted while the permission prompt was open
        opened.getTracks().forEach(t => t.stop())
        return false
      }
      stream.value = opened
      document.addEventListener('visibilitychange', handleVisibility)
      await requestWakeLock()
      return true
    } catch (e) {
      if (mine === generation) error.value = describeError(e)
      return false
    } finally {
      starting.value = false
    }
  }

  const stop = (): void => {
    generation++
    if (import.meta.client) document.removeEventListener('visibilitychange', handleVisibility)
    stream.value?.getTracks().forEach(track => track.stop())
    stream.value = null
    releaseWakeLock()
  }

  /** Show the stream in a video element (muted, inline, playing). */
  const attach = (video: HTMLVideoElement | null, source: MediaStream | null = stream.value): void => {
    if (!video) return
    if (video.srcObject !== source) video.srcObject = source
    if (source) void video.play().catch(() => {})
  }

  onBeforeUnmount(stop)

  return { stream, error, starting, resumed, isSupported, start, stop, attach }
}
