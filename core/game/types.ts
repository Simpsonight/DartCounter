/**
 * Core game types. Pure data, JSON-serializable (timestamps are epoch ms).
 * No Vue/Nuxt imports allowed in core/.
 */
import type { BotDifficulty } from '~/types/bot'

export type GameMode = '301' | '501' | '701'

export type GameStatus = 'setup' | 'active' | 'paused' | 'completed'

export interface GameSettings {
  doubleIn: boolean
  doubleOut: boolean
  sets: number
  legs: number
}

export interface Dart {
  score: number // 0-20, 25
  multiplier: 1 | 2 | 3 // Single, Double, Triple
  totalValue: number // score * multiplier
  segment: string // e.g., 'T20', 'D16', 'Bull', '20'
}

export interface Turn {
  id: string
  gameId: string
  playerId: string
  turnNumber: number // Turn number within the current leg (resets each leg)
  setNumber: number // 1-based
  legNumber: number // 1-based
  darts: Dart[]
  scoreBeforeTurn: number
  scoreAfterTurn: number
  totalScore: number
  isBust: boolean
  isCheckout: boolean
  timestamp: number // epoch ms
}

export interface GamePlayer {
  playerId: string
  playerName: string
  playerAvatar?: string
  remainingScore: number
  turnCount: number
  dartCount: number
  pointsScored: number
  averageScore: number // 3-dart average over the whole match
  checkoutAttempts: number
  successfulCheckouts: number
  hasStarted: boolean // For double-in rule: true after first double hit
  isBot?: boolean
  botDifficulty?: BotDifficulty
}

export interface Game {
  id: string
  mode: GameMode
  status: GameStatus
  players: GamePlayer[]
  currentPlayerIndex: number
  startingPlayerIndex: number // who started leg 1; leg N starts at (start + N - 1) % n
  turns: Turn[]
  settings: GameSettings
  startedAt: number
  completedAt?: number
  winnerId?: string
  currentSet: number // 1-based
  currentLeg: number // 1-based
  setsWon: Record<string, number> // playerId -> sets won
  legsWon: Record<string, number> // playerId -> legs won in current set
  online?: OnlineInfo // set for games hosted online; carried along, never read by the rules
}

/** Room the game is hosted in, so the host can rejoin after a reload. */
export interface OnlineInfo {
  code: string
  hostPlayerId: string
}

export interface PlayerInit {
  playerId: string
  playerName: string
  playerAvatar?: string
  isBot?: boolean
  botDifficulty?: BotDifficulty
}

export interface GameContext {
  now: number
  id: () => string
}

export interface TurnOutcome {
  turn: Turn
  isBust: boolean
  isCheckout: boolean
  legWon: boolean
  setWon: boolean
  matchWon: boolean
  legNumber: number // leg that was being played when the turn happened
  setNumber: number
  setScore?: { winner: number; best: number }
}

export interface ScoreEntryResult {
  darts: Dart[]
  totalScore: number
  isValid: boolean
  isBust: boolean
  isCheckout: boolean
  errorMessage?: string
}
