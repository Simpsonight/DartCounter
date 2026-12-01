export type { Turn, Dart, ScoreEntryResult, ScoreEntryResult as ScoreEntry } from '~/core/game/types'

export interface CheckoutSuggestion {
  score: number
  combinations: CheckoutCombination[]
}

export interface CheckoutCombination {
  darts: string[]
  description: string
  difficulty: 'easy' | 'medium' | 'hard'
}
