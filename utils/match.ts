import type { Game } from '~/core/game/types'
import type { Match, MatchPlayer } from '~/types/match'
import { legsWonFromTurns } from '~/core/game/reducer'

/** Summarize a completed game as a Match record for the local history. */
export const buildMatch = (game: Game): Match => {
  if (game.completedAt === undefined || !game.winnerId) {
    throw new Error('Game is not completed')
  }

  const highestTurnScores = new Map<string, number>()
  for (const turn of game.turns) {
    highestTurnScores.set(turn.playerId, Math.max(highestTurnScores.get(turn.playerId) ?? 0, turn.totalScore))
  }

  const players: MatchPlayer[] = game.players.map(player => ({
    playerId: player.playerId,
    playerName: player.playerName,
    playerAvatar: player.playerAvatar,
    finalScore: player.remainingScore,
    turnCount: player.turnCount,
    dartCount: player.dartCount,
    averageScore: player.averageScore,
    highestTurnScore: highestTurnScores.get(player.playerId) ?? 0,
    checkoutAttempts: player.checkoutAttempts,
    successfulCheckouts: player.successfulCheckouts,
  }))

  const winnerSetsWon = game.setsWon[game.winnerId] ?? 0
  const opponentSetsWon = Math.max(
    0,
    ...Object.entries(game.setsWon)
      .filter(([id]) => id !== game.winnerId)
      .map(([, count]) => count),
  )

  return {
    id: game.id,
    gameMode: game.mode,
    players,
    winnerId: game.winnerId,
    turns: game.turns,
    duration: game.completedAt - game.startedAt,
    startedAt: game.startedAt,
    completedAt: game.completedAt,
    syncedToSupabase: false,
    totalSets: game.settings.sets,
    totalLegs: game.settings.legs,
    finalSetScore: `${winnerSetsWon}-${opponentSetsWon}`,
    setsWon: game.setsWon,
    legsWon: legsWonFromTurns(game.turns),
  }
}
