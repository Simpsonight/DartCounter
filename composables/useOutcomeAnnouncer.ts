/** Toasts and sounds for a finished turn. Shared by the local game page and the online guest view. */
import type { Game, TurnOutcome } from '~/core/game/types'
import { setsWonByOthers } from '~/core/game/display'
import { useToast } from '~/composables/useToast'
import { useSound } from '~/composables/useSound'

export const useOutcomeAnnouncer = () => {
  const toast = useToast()
  const sound = useSound()

  /** `game` is the state after the turn was applied. */
  const announce = (outcome: TurnOutcome, game: Game): void => {
    const pid = outcome.turn.playerId
    const name = game.players.find(p => p.playerId === pid)?.playerName ?? 'Player'

    if (outcome.isBust) {
      sound.playBust()
      toast.warning(`${name}'s turn was void. Score remains at ${outcome.turn.scoreBeforeTurn}.`, 'BUST!')
      return
    }

    if (outcome.matchWon) {
      sound.playWinMatch()
      toast.success(`${name} wins the match ${game.setsWon[pid] ?? 0}-${setsWonByOthers(game.setsWon, pid)}!`, '🏆 MATCH WON!')
      return
    }

    if (outcome.setWon) {
      sound.playCheckout()
      toast.success(
        `${name} wins Set ${outcome.setNumber}! Score: ${outcome.setScore?.winner ?? 0}-${setsWonByOthers(game.setsWon, pid)}`,
        '🎯 SET WON!',
      )
      return
    }

    if (outcome.legWon) {
      sound.playCheckout()
      if (game.settings.legs > 1) {
        toast.success(`${name} wins Leg ${outcome.legNumber} with a checkout of ${outcome.turn.totalScore}!`, '✓ LEG WON!')
      } else {
        toast.success(`${name} wins with a checkout of ${outcome.turn.totalScore}!`, 'CHECKOUT!')
      }
      return
    }

    const total = outcome.turn.totalScore
    if (total === 180) {
      sound.play180()
      toast.success(`${name} scores ONE HUNDRED AND EIGHTY!`, '🎯 180!')
    } else if (total >= 140) {
      sound.playHighScore()
    } else if (total >= 100) {
      sound.playConfirm()
    }
  }

  return { announce }
}
