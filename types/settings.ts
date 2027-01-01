import type { GameMode } from './game'
import type { BotDifficulty } from './bot'

export interface AppSettings {
  // Game defaults
  defaultGameMode: GameMode
  defaultDoubleIn: boolean
  defaultDoubleOut: boolean
  defaultSets: number
  defaultLegs: number

  // Bot settings
  defaultBotDifficulty: BotDifficulty

  // UI preferences
  soundEnabled: boolean
  hapticEnabled: boolean
  showCheckoutHints: boolean

  // Camera scoring
  /** Announce every dart the camera detects. */
  speakDarts: boolean
  /** Last calibration: the four taps as fractions of the camera image, so it survives a resolution change. */
  cameraCalibration?: Array<{ x: number; y: number }>

  // Theme (for future use)
  theme: 'dark' | 'light' | 'system'

  // Online play: the local player this device plays as
  onlinePlayerId?: string
}

export const DEFAULT_SETTINGS: AppSettings = {
  // Game defaults
  defaultGameMode: '501',
  defaultDoubleIn: false,
  defaultDoubleOut: true,
  defaultSets: 1,
  defaultLegs: 1,

  // Bot settings
  defaultBotDifficulty: 'medium',

  // UI preferences
  soundEnabled: true,
  hapticEnabled: true,
  showCheckoutHints: true,

  // Camera scoring
  speakDarts: true,

  // Theme
  theme: 'dark'
}
