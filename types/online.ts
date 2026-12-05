import type { Dart, Game, GameMode, GameSettings } from '~/core/game/types'
import type { BotDifficulty } from './bot'

export type RoomPhase = 'lobby' | 'active' | 'completed' | 'abandoned'

export interface RoomConfig {
  mode: GameMode
  settings: GameSettings
  bots: BotDifficulty[]
}

export type RoomConfigPatch = Partial<Omit<RoomConfig, 'settings'>> & { settings?: Partial<GameSettings> }

/** What the host broadcasts after every change; guests render exactly this. */
export interface RoomState {
  phase: RoomPhase
  config: RoomConfig
  game: Game | null
  pendingDarts: Dart[]
}

/** What a guest asks the host to do. `from` is the guest's playerId. */
export type Intent =
  | { from: string; type: 'dart'; dart: Dart }
  | { from: string; type: 'submit' }
  | { from: string; type: 'undo' }

export const DEFAULT_ROOM_CONFIG: RoomConfig = {
  mode: '501',
  settings: { doubleIn: false, doubleOut: true, sets: 1, legs: 1 },
  bots: [],
}

export const MAX_ROOM_PLAYERS = 4
