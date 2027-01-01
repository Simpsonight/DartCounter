/**
 * Spoken announcements via the Web Speech API. iOS only speaks after a user
 * gesture: call `unlock()` from a tap handler once.
 */
import { computed } from 'vue'
import { useSettingsStore } from '~/stores/settings'

let unlocked = false

export const useSpeech = () => {
  const isSupported = computed(() => import.meta.client && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window)

  const isEnabled = computed(() => {
    if (!isSupported.value) return false
    try {
      return useSettingsStore().settings.speakDarts
    } catch {
      return true
    }
  })

  const utter = (text: string, volume: number): boolean => {
    try {
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = 'de-DE'
      utterance.rate = 1.1
      utterance.volume = volume
      window.speechSynthesis.cancel() // never build up a backlog behind the game
      window.speechSynthesis.speak(utterance)
      return true
    } catch {
      return false
    }
  }

  /** Call from a tap handler so later announcements are allowed. */
  const unlock = (): void => {
    if (unlocked || !isSupported.value) return
    unlocked = utter(' ', 0)
  }

  /** Returns false if nothing was spoken (disabled or unsupported), so the caller can play a tone instead. */
  const speak = (text: string): boolean => {
    if (!isEnabled.value) return false
    return utter(text, 1)
  }

  return { isSupported, isEnabled, unlock, speak }
}
