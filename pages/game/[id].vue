<template>
  <div class="min-h-screen bg-slate-950 safe-top">
    <!-- Loading State -->
    <UiPageLoading v-if="loading" text="Loading game..." />

    <!-- Game Not Found -->
    <div v-else-if="!currentGame" class="flex items-center justify-center min-h-screen">
      <div class="card text-center max-w-md">
        <div class="text-6xl mb-4">🤷</div>
        <h2 class="text-2xl font-bold text-white mb-2">Game Not Found</h2>
        <p class="text-slate-400 mb-6">
          This game doesn't exist or has been deleted.
        </p>
        <UiButton variant="primary" @click="navigateTo('/')">
          Back to Home
        </UiButton>
      </div>
    </div>

    <!-- Active Game -->
    <GameScreen
      v-else-if="isGameActive"
      :game="currentGame"
      :pending-darts="pendingDarts"
      :can-delete="canUndo"
      :input-mode="inputMode"
      :title="`${currentGame.mode} Game`"
      @dart="handleDart"
      @submit="handleSubmit"
      @delete="handleDeleteLast"
      @exit="showExitConfirm = true"
    />

    <!-- Game Completed -->
    <GameCompletedScreen
      v-else-if="currentGame.status === 'completed'"
      :winner="winner"
      :players="currentGame.players"
      :turns="currentGame.turns"
      @new-game="navigateTo('/game/new')"
      @view-history="navigateTo('/history')"
      @go-home="navigateTo('/')"
    />

    <!-- Exit Confirmation Modal -->
    <UiModal
      :is-open="showExitConfirm"
      title="Exit Game"
      @close="showExitConfirm = false"
    >
      <div class="space-y-4">
        <p class="text-slate-300">
          Are you sure you want to exit this game? Your progress will be lost.
        </p>

        <div class="flex gap-3 pt-2">
          <UiButton
            variant="danger"
            @click="handleAbandonGame"
            full-width
          >
            Exit Game
          </UiButton>
          <UiButton
            variant="ghost"
            @click="showExitConfirm = false"
          >
            Cancel
          </UiButton>
        </div>
      </div>
    </UiModal>

  </div>
</template>

<script setup lang="ts">
import type { NavigationGuardNext, RouteLocationNormalized } from 'vue-router'
import type { Dart, TurnOutcome } from '~/core/game/types'
import { setsWonByOthers } from '~/core/game/display'
import type { GameInputMode } from '~/components/game/GameScreen.vue'

const route = useRoute()
const gameId = route.params.id as string

const gameStore = useGameStore()
const {
  currentGame,
  pendingDarts,
  loading,
  currentPlayer,
  isGameActive,
  isCurrentPlayerBot,
  winner,
  canUndo,
} = storeToRefs(gameStore)
const { executeBotTurn, isExecuting: isBotExecuting, cancel: cancelBot } = useBotPlayer()
const toast = useToast()
const sound = useSound()

useHead({
  title: () => currentGame.value ? `${currentGame.value.mode} Game` : 'Game',
})

const showExitConfirm = ref(false)

/** Who gets the bottom area: a throwing bot, a bot about to start, or the numpad. */
const inputMode = computed<GameInputMode>(() => {
  if (!isCurrentPlayerBot.value) return 'numpad'
  return isBotExecuting.value ? 'bot' : 'waiting'
})

// Turn handling
const handleDart = (dart: Dart) => {
  gameStore.addDart(dart)
}

const handleSubmit = async () => {
  try {
    const outcome = await gameStore.submitTurn()
    if (outcome) announceOutcome(outcome)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Failed to submit score', 'Error')
  }
}

const handleDeleteLast = async () => {
  try {
    await gameStore.undoLastDart()
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Failed to undo', 'Error')
  }
}

const announceOutcome = (outcome: TurnOutcome) => {
  const game = currentGame.value
  if (!game) return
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

// Bot turns
let botStartTimer: ReturnType<typeof setTimeout> | null = null

const clearBotStartTimer = () => {
  if (botStartTimer) {
    clearTimeout(botStartTimer)
    botStartTimer = null
  }
}

const runBotTurn = async () => {
  const game = currentGame.value
  const bot = currentPlayer.value
  if (!game || !bot || !isGameActive.value || !bot.isBot || !bot.botDifficulty || isBotExecuting.value) return

  await executeBotTurn({
    remainingScore: bot.remainingScore,
    difficulty: bot.botDifficulty,
    settings: game.settings,
    hasStarted: bot.hasStarted,
    onDartThrown: dart => gameStore.addDart(dart),
    onTurnComplete: () => handleSubmit(),
  })
}

/** Start the bot after a short pause so the player switch is visible. */
const scheduleBotTurn = () => {
  if (!isGameActive.value || !isCurrentPlayerBot.value || isBotExecuting.value || botStartTimer) return
  botStartTimer = setTimeout(() => {
    botStartTimer = null
    void runBotTurn()
  }, 500)
}

// isBotExecuting is a source on purpose: when the bot's own checkout starts a leg the bot
// opens, the game changes while the bot is still flagged as executing, so the true → false
// transition has to re-run the scheduler.
watch(
  [() => currentGame.value?.currentPlayerIndex, () => currentGame.value?.turns.length, isGameActive, isBotExecuting],
  scheduleBotTurn,
)

// Lifecycle
let notFoundTimer: ReturnType<typeof setTimeout> | null = null

const handleBeforeUnload = (event: BeforeUnloadEvent) => {
  if (isGameActive.value) event.preventDefault()
}

onMounted(async () => {
  window.addEventListener('beforeunload', handleBeforeUnload)
  await gameStore.loadGame(gameId)
  if (!currentGame.value) {
    notFoundTimer = setTimeout(() => navigateTo('/'), 2000)
    return
  }
  scheduleBotTurn()
})

onBeforeUnmount(() => {
  clearBotStartTimer()
  cancelBot()
  if (notFoundTimer) clearTimeout(notFoundTimer)
  window.removeEventListener('beforeunload', handleBeforeUnload)
})

const handleAbandonGame = async () => {
  clearBotStartTimer()
  cancelBot()
  await gameStore.abandonGame()
  navigateTo('/')
}

// Prevent accidental navigation
onBeforeRouteLeave((_to: RouteLocationNormalized, _from: RouteLocationNormalized, next: NavigationGuardNext) => {
  if (isGameActive.value && !showExitConfirm.value) {
    showExitConfirm.value = true
    next(false)
  } else {
    next()
  }
})
</script>
