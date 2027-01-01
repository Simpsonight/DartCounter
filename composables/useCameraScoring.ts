/**
 * Camera mode of the local game: turns vision events into game actions
 * (spec §7.4). The decisions themselves are pure functions in `core/vision/turn.ts`.
 */
import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import type { Dart } from '~/core/game/types'
import type { BoardCalibration, DetectedDart, VisionEvent } from '~/core/vision/types'
import { isUncertain } from '~/core/vision/types'
import { decideTakeout, orderMatters } from '~/core/vision/turn'
import type { TurnState } from '~/core/vision/turn'
import { sameField } from '~/core/vision/board'
import { useGameStore } from '~/stores/game'
import { useSettingsStore } from '~/stores/settings'
import { useCamera } from '~/composables/useCamera'
import { useDartVision } from '~/composables/useDartVision'
import { useSpeech } from '~/composables/useSpeech'
import { useSound } from '~/composables/useSound'
import { useToast } from '~/composables/useToast'
import { dartToSpeech } from '~/utils/dartSpeech'

/** What the camera knows about a dart of the turn in progress (parallel to `pendingDarts`). */
export interface CameraDartMeta {
  uncertain: boolean
  /** Field across the nearest wire, offered as a one-tap correction. */
  alternative?: Dart
}

export type CameraDialog =
  | { kind: 'incomplete'; count: number }
  | { kind: 'confirm'; result: 'bust' | 'checkout' }

const CERTAIN: CameraDartMeta = { uncertain: false }

export const useCameraScoring = (options: { submit: () => Promise<void> }) => {
  const gameStore = useGameStore()
  const settingsStore = useSettingsStore()
  const { currentGame, currentPlayer, pendingDarts, isGameActive, isCurrentPlayerBot } = storeToRefs(gameStore)
  const camera = useCamera()
  const speech = useSpeech()
  const sound = useSound()
  const toast = useToast()

  /** Camera mode is on (stream running, calibrated or calibrating). */
  const active = ref(false)
  const calibrating = ref(false)
  const meta = ref<CameraDartMeta[]>([])
  const dialog = ref<CameraDialog | null>(null)
  /** Asks the panel to open the numpad (a dart has to be entered by hand). */
  const numpadRequested = ref(0)

  const turnState = (): TurnState | null => {
    const game = currentGame.value
    const player = currentPlayer.value
    if (!game || !player) return null
    return {
      remainingScore: player.remainingScore,
      hasStarted: player.hasStarted,
      settings: game.settings,
      pendingDarts: pendingDarts.value,
      uncertain: pendingDarts.value.map((_, i) => meta.value[i]?.uncertain ?? false),
    }
  }

  /** Events only count while a human is on throw and nothing waits for an answer. */
  const listening = computed(() => active.value && isGameActive.value && !isCurrentPlayerBot.value)

  const addDetected = (detected: DetectedDart): void => {
    const before = pendingDarts.value.length
    gameStore.addDart(detected.dart)
    if (pendingDarts.value.length === before) return // turn already complete
    const uncertain = isUncertain(detected)
    const alternative = detected.alternative && !sameField(detected.alternative, detected.dart) ? detected.alternative : undefined
    meta.value[before] = { uncertain, alternative: uncertain ? alternative : undefined }
    if (!speech.speak(dartToSpeech(detected.dart, uncertain))) {
      if (uncertain) sound.playTone(330, 0.18, 'triangle', 0.25)
      else if (detected.dart.multiplier === 3) sound.playTriple()
      else if (detected.dart.multiplier === 2) sound.playDouble()
      else sound.playTap()
    }
  }

  const askForManualEntry = (message: string): void => {
    sound.playTone(330, 0.25, 'triangle', 0.3)
    speech.speak('Dart nicht erkannt')
    toast.warning(message, 'Kamera')
    numpadRequested.value++
  }

  const handleTakeout = async (): Promise<void> => {
    const state = turnState()
    if (!state) return
    const decision = decideTakeout(state)
    if (decision.action === 'submit') {
      await options.submit()
    } else if (decision.action === 'confirm') {
      dialog.value = { kind: 'confirm', result: decision.result }
      sound.playTone(330, 0.25, 'triangle', 0.3)
    } else if (decision.action === 'incomplete') {
      dialog.value = { kind: 'incomplete', count: decision.count }
      sound.playTone(330, 0.25, 'triangle', 0.3)
    }
  }

  const handleEvents = (events: VisionEvent[]): void => {
    if (events.some(event => event.type === 'moved')) {
      toast.error('Kamera oder Board wurden bewegt. Bitte neu kalibrieren.', 'Kamera')
      sound.playTone(220, 0.4, 'triangle', 0.3)
      return
    }
    if (!listening.value || calibrating.value) return
    if (dialog.value) {
      // An open question belongs to the previous turn: a dart thrown now must not be added to it
      if (events.some(event => event.type === 'dart')) {
        toast.warning('Dart nicht übernommen: erst die Frage zum letzten Zug beantworten.', 'Kamera')
        sound.playTone(330, 0.25, 'triangle', 0.3)
      }
      return
    }

    const darts = events.flatMap(event => (event.type === 'dart' ? [event.detected] : []))
    const state = turnState()
    if (darts.length > 1 && state && orderMatters(state, darts.map(d => d.dart))) {
      askForManualEntry('Mehrere Darts auf einmal erkannt. Bitte von Hand eintragen.')
    } else {
      darts.forEach(addDetected)
    }

    for (const event of events) {
      if (event.type === 'takeout') void handleTakeout()
      else if (event.type === 'unclear' && event.reason === 'shape') askForManualEntry('Dart nicht erkannt, bitte eintragen.')
      else if (event.type === 'unclear') toast.info('Am Board fehlt ein Dart. Bitte prüfen.', 'Kamera')
    }
  }

  const vision = useDartVision({ onEvents: handleEvents })

  // Keep `meta` as long as the turn in progress (numpad entries and restored turns are certain)
  watch(() => pendingDarts.value.length, (length) => {
    const next = meta.value.slice(0, length)
    while (next.length < length) next.push(CERTAIN)
    meta.value = next
    if (length === 0) dialog.value = null
  })

  // While a bot "throws" nothing happens at the board; afterwards start from a fresh reference
  watch(listening, (now, before) => {
    if (now && !before && vision.status.value !== 'off') vision.rebase()
  })
  watch(camera.resumed, () => {
    if (vision.status.value !== 'off') vision.rebase()
  })
  watch(isGameActive, (isActive) => {
    if (!isActive) disable()
  })
  // The camera could not be reopened after the app was in the background
  watch(camera.error, (message) => {
    if (!message || !active.value) return
    toast.error(message, 'Kamera')
    disable()
  })

  /** Switch camera mode on: ask for the camera, then calibrate. Call from a tap handler. */
  const enable = async (): Promise<void> => {
    speech.unlock()
    if (!(await camera.start())) {
      toast.error(camera.error.value ?? 'Die Kamera konnte nicht gestartet werden.', 'Kamera')
      return
    }
    active.value = true
    calibrating.value = true
  }

  const disable = (): void => {
    vision.stop()
    camera.stop()
    active.value = false
    calibrating.value = false
    dialog.value = null
    meta.value = meta.value.map(() => CERTAIN)
  }

  /** Detection keeps its state until a new calibration is confirmed, so "Abbrechen" returns to the running mode. */
  const recalibrate = (): void => {
    calibrating.value = true
  }

  /** Calibration confirmed: remember it and start watching `video` (the page's persistent video element). */
  const finishCalibration = async (calibration: BoardCalibration, video: HTMLVideoElement | null): Promise<void> => {
    calibrating.value = false
    if (!video || !vision.start(video, calibration)) {
      toast.error('Mit dieser Kalibrierung kann die Kamera nicht starten.', 'Kamera')
      calibrating.value = true
      return
    }
    await settingsStore.updateSetting('cameraCalibration', calibration.points.map(point => ({
      x: point.x / calibration.imageWidth,
      y: point.y / calibration.imageHeight,
    })))
  }

  const cancelCalibration = (): void => {
    // Without a running detection there is no camera mode to return to
    if (vision.status.value === 'off') {
      disable()
      return
    }
    calibrating.value = false
    vision.rebase()
  }

  /** The user corrected dart `index` (alternative chip or numpad). */
  const replace = (index: number, dart: Dart): void => {
    gameStore.replacePendingDart(index, dart)
    if (meta.value[index]) meta.value[index] = CERTAIN
  }

  const acceptAlternative = (index: number): void => {
    const alternative = meta.value[index]?.alternative
    if (alternative) replace(index, alternative)
  }

  /** Dialog "only n darts seen": the rest were misses. */
  const submitWithMisses = async (): Promise<void> => {
    dialog.value = null
    gameStore.fillWithMisses()
    await options.submit()
  }

  /** Dialog "confirm bust/checkout". */
  const confirmSubmit = async (): Promise<void> => {
    dialog.value = null
    await options.submit()
  }

  const closeDialog = (): void => {
    dialog.value = null
    numpadRequested.value++
  }

  return {
    active,
    calibrating,
    meta,
    dialog,
    numpadRequested,
    status: vision.status,
    stream: camera.stream,
    attach: camera.attach,
    storedCalibration: computed(() => settingsStore.settings.cameraCalibration),
    enable,
    disable,
    recalibrate,
    finishCalibration,
    cancelCalibration,
    replace,
    acceptAlternative,
    submitWithMisses,
    confirmSubmit,
    closeDialog,
  }
}
