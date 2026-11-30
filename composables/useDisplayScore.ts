import { provisionalScore, turnTotal } from '~/core/game/display'

/**
 * Thin composable wrapper. The logic lives in core/game/display.ts.
 */
export const useDisplayScore = () => ({
  calculateProvisionalScore: provisionalScore,
  calculateTurnTotal: turnTotal,
})
