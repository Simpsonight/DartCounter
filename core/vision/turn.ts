/**
 * How camera events meet the game rules (spec §7.4). Pure decisions; the
 * composable `useCameraScoring` carries them out on the game store.
 */
import type { Dart, GameSettings } from '~/core/game/types'
import { validateScoreEntry } from '~/core/game/validation'
import { isTurnComplete, turnTotal } from '~/core/game/display'
import { DARTS_PER_TURN } from '~/utils/constants'

export interface TurnState {
  remainingScore: number
  hasStarted: boolean
  settings: GameSettings
  pendingDarts: Dart[]
  /** Parallel to `pendingDarts`: true for darts the camera was not sure about. */
  uncertain: boolean[]
}

export type TakeoutDecision =
  /** Nothing thrown: only refresh the reference. */
  | { action: 'ignore' }
  | { action: 'submit' }
  /** Bust or checkout with an uncertain dart: a finished match cannot be taken back. */
  | { action: 'confirm'; result: 'bust' | 'checkout' }
  /** Fewer than three darts and the turn is not over. */
  | { action: 'incomplete'; count: number }

export const decideTakeout = (state: TurnState): TakeoutDecision => {
  const { pendingDarts, remainingScore, settings, hasStarted } = state
  if (pendingDarts.length === 0) return { action: 'ignore' }
  if (!isTurnComplete(remainingScore, pendingDarts, settings, hasStarted)) {
    return { action: 'incomplete', count: pendingDarts.length }
  }
  const result = validateScoreEntry(pendingDarts, remainingScore, settings, hasStarted)
  if ((result.isBust || result.isCheckout) && state.uncertain.some(Boolean)) {
    return { action: 'confirm', result: result.isBust ? 'bust' : 'checkout' }
  }
  return { action: 'submit' }
}

const permutations = <T>(items: T[]): T[][] =>
  items.length <= 1
    ? [items]
    : items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map(rest => [item, ...rest]))

/**
 * Several darts arrived in one difference image, so their order is unknown.
 * True if the order changes the outcome (bust, checkout, double-in) or they do not fit the turn.
 */
export const orderMatters = (state: Omit<TurnState, 'uncertain'>, darts: Dart[]): boolean => {
  const { pendingDarts, remainingScore, settings, hasStarted } = state
  if (darts.length < 2) return false
  if (pendingDarts.length + darts.length > DARTS_PER_TURN) return true
  const outcomes = permutations(darts).map((order) => {
    const all = [...pendingDarts, ...order]
    // A bust or checkout before the last of these darts: the later ones could not have been thrown
    const endsEarly = order.slice(0, -1).some((_, i) =>
      isTurnComplete(remainingScore, all.slice(0, pendingDarts.length + i + 1), settings, hasStarted))
    const result = validateScoreEntry(all, remainingScore, settings, hasStarted)
    return { endsEarly, key: `${turnTotal(all, settings, hasStarted)}|${result.isBust}|${result.isCheckout}` }
  })
  return outcomes.some(outcome => outcome.endsEarly || outcome.key !== outcomes[0]!.key)
}

/**
 * Darts of the turn after replacing one of them. A replacement can end the turn
 * earlier (bust, checkout); darts after that point are dropped.
 */
export const replaceDart = (state: Omit<TurnState, 'uncertain'>, index: number, dart: Dart): Dart[] => {
  const { pendingDarts, remainingScore, settings, hasStarted } = state
  if (index < 0 || index >= pendingDarts.length) return pendingDarts
  const next: Dart[] = []
  for (let i = 0; i < pendingDarts.length; i++) {
    next.push(i === index ? { ...dart } : pendingDarts[i]!)
    if (isTurnComplete(remainingScore, next, settings, hasStarted)) break
  }
  return next
}
