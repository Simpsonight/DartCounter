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
    <div v-else-if="isGameActive" class="flex flex-col h-screen">
      <!-- Header (fixed height) -->
      <GameHeader
        :title="`${currentGame.mode} Game`"
        @exit="showExitConfirm = true"
      />

      <!-- Scrollable Content Area -->
      <div ref="scrollContainerRef" class="flex-1 overflow-y-auto overscroll-contain">
        <div class="max-w-2xl mx-auto px-4 pt-4 pb-6 space-y-3">
          <!-- Player Cards -->
          <div class="space-y-2">
            <GamePlayerCard
              v-for="(player, index) in currentGame.players"
              :key="player.playerId"
              :ref="el => setPlayerCardRef(el, index)"
              :player="player"
              :is-active="index === currentGame.currentPlayerIndex"
              :current-darts="dartsFor(player.playerId)"
              :game-settings="currentGame.settings"
            />
          </div>

          <!-- Sets & Legs Display (if more than 1 set or leg) -->
          <div v-if="showSetsLegs" class="card bg-slate-900/50 border-l-4 border-l-primary-500 py-3">
            <div class="flex items-center justify-between mb-2">
              <div>
                <div class="text-xs text-slate-400">Match Status</div>
                <div class="text-lg font-bold text-white">
                  Set {{ currentGame.currentSet }} - Leg {{ currentGame.currentLeg }}
                </div>
              </div>
            </div>

            <!-- Sets/Legs won by each player (compact) -->
            <div class="flex gap-2 text-xs">
              <div
                v-for="player in currentGame.players"
                :key="player.playerId"
                class="flex-1 p-2 bg-slate-800 rounded"
              >
                <div class="font-medium text-white truncate">{{ player.playerName }}</div>
                <div class="text-slate-400">
                  S: <span class="text-white font-bold">{{ currentGame.setsWon[player.playerId] || 0 }}</span>
                  L: <span class="text-white font-bold">{{ currentGame.legsWon[player.playerId] || 0 }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- Game Stats Summary (more compact) -->
          <div class="card bg-slate-900/50 py-2">
            <div class="grid grid-cols-3 gap-2 text-center">
              <div>
                <div class="text-xl font-bold text-white">{{ currentGame.mode }}</div>
                <div class="text-xs text-slate-400">Mode</div>
              </div>
              <div>
                <div class="text-xl font-bold text-white">{{ totalRounds }}</div>
                <div class="text-xs text-slate-400">Rounds</div>
              </div>
              <div>
                <div class="text-xl font-bold text-white">{{ totalDarts }}</div>
                <div class="text-xs text-slate-400">Darts</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Fixed Bottom: Checkout Suggestions + Score Entry -->
      <div class="flex-shrink-0 bg-slate-950 border-t border-slate-800 safe-bottom">
        <!-- Checkout Suggestions (compact bar) - only shown if enabled in settings -->
        <GameCheckoutSuggestions
          v-if="currentPlayer && showCheckoutHints"
          :remaining-score="provisionalScore"
          :darts-thrown="pendingDarts.length"
        />

        <!-- Score Entry with Numpad (only for human players) -->
        <div class="max-w-2xl mx-auto px-4 py-3">
          <!-- Bot Turn Indicator -->
          <div v-if="isCurrentPlayerBot && isBotExecuting" class="text-center py-6">
            <div class="text-4xl mb-3 animate-bounce">🤖</div>
            <p class="text-lg text-primary-400 animate-pulse">{{ currentPlayer?.playerName }} wirft...</p>
          </div>

          <!-- Waiting for Bot to Start -->
          <div v-else-if="isCurrentPlayerBot && !isBotExecuting" class="text-center py-6">
            <div class="text-4xl mb-3">🎯</div>
            <p class="text-slate-400">{{ currentPlayer?.playerName }} ist am Zug...</p>
          </div>

          <!-- Human Player Score Entry -->
          <GameScoreEntry
            v-else-if="currentPlayer"
            :darts="pendingDarts"
            :remaining-score="currentPlayer.remainingScore"
            :game-settings="currentGame.settings"
            :has-started="currentPlayer.hasStarted"
            :can-delete="canUndo"
            @dart="handleDart"
            @submit="handleSubmit"
            @delete="handleDeleteLast"
          />
        </div>
      </div>
    </div>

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
import type { ComponentPublicInstance } from 'vue'
import type { NavigationGuardNext, RouteLocationNormalized } from 'vue-router'
import type { Dart, TurnOutcome } from '~/core/game/types'
import { provisionalScore as calcProvisionalScore, setsWonByOthers } from '~/core/game/display'

const route = useRoute()
const gameId = route.params.id as string

const gameStore = useGameStore()
const settingsStore = useSettingsStore()
const {
  currentGame,
  pendingDarts,
  loading,
  currentPlayer,
  isGameActive,
  isCurrentPlayerBot,
  winner,
  canUndo,
  lastTurnsInCurrentLeg,
} = storeToRefs(gameStore)
const { showCheckoutHints } = storeToRefs(settingsStore)
const { executeBotTurn, isExecuting: isBotExecuting, cancel: cancelBot } = useBotPlayer()
const toast = useToast()
const sound = useSound()

useHead({
  title: () => currentGame.value ? `${currentGame.value.mode} Game` : 'Game',
})

const showExitConfirm = ref(false)

// Refs for auto-scrolling to active player
const scrollContainerRef = ref<HTMLElement | null>(null)
const playerCardRefs = ref<Map<number, HTMLElement>>(new Map())

const setPlayerCardRef = (el: Element | ComponentPublicInstance | null, index: number) => {
  if (!el) return
  const node = '$el' in el ? (el.$el as HTMLElement) : (el as HTMLElement)
  playerCardRefs.value.set(index, node)
}

const scrollToActivePlayer = () => {
  if (!currentGame.value || !scrollContainerRef.value) return
  const activeCard = playerCardRefs.value.get(currentGame.value.currentPlayerIndex)
  // 'start' keeps the card above the fixed bottom numpad
  activeCard?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

watch(() => currentGame.value?.currentPlayerIndex, (newIndex, oldIndex) => {
  if (newIndex !== oldIndex && newIndex !== undefined) {
    nextTick(scrollToActivePlayer)
  }
})

// Derived display values
const showSetsLegs = computed(() => {
  const settings = currentGame.value?.settings
  return !!settings && (settings.sets > 1 || settings.legs > 1)
})

const totalRounds = computed(() => {
  const game = currentGame.value
  if (!game) return 0
  const turnsInLeg = game.turns.filter(t => t.setNumber === game.currentSet && t.legNumber === game.currentLeg).length
  return Math.floor(turnsInLeg / game.players.length) + 1
})

const totalDarts = computed(() => currentGame.value?.players.reduce((sum, p) => sum + p.dartCount, 0) ?? 0)

/**
 * Darts to show on a player card: the active player shows the turn in progress
 * (empty at turn start, so the card shows the real remaining score), everyone
 * else shows their last turn in this leg.
 */
const dartsFor = (playerId: string): Dart[] => {
  if (currentPlayer.value?.playerId === playerId) return pendingDarts.value
  return lastTurnsInCurrentLeg.value.get(playerId)?.darts ?? []
}

const provisionalScore = computed(() => {
  if (!currentPlayer.value || !currentGame.value) return 0
  return calcProvisionalScore(
    currentPlayer.value.remainingScore,
    pendingDarts.value,
    currentGame.value.settings,
    currentPlayer.value.hasStarted,
  )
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
