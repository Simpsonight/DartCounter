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
      :waiting-text="waitingText"
      :title="isOnline ? `${currentGame.mode} Online` : `${currentGame.mode} Game`"
      @dart="handleDart"
      @submit="handleSubmit"
      @delete="handleDeleteLast"
      @exit="showExitConfirm = true"
    >
      <template #banner>
        <div v-if="isOnline" class="flex items-center justify-between text-xs px-1" :class="onlineConnected ? 'text-slate-400' : 'text-amber-400'">
          <span class="flex items-center gap-2">
            <span class="w-2 h-2 rounded-full" :class="onlineConnected ? 'bg-green-400' : 'bg-amber-400 animate-pulse'" />
            {{ onlineConnected ? `Raum ${currentGame.online?.code} · ${online.presence.length} online` : 'Verbindung unterbrochen...' }}
          </span>
        </div>
        <!-- Camera scoring (local games only). The video stays mounted and visible while the mode is on: frames are read from it. -->
        <div v-else class="flex items-center justify-between gap-3 text-xs px-1">
          <div v-if="cameraActive" class="flex items-center gap-2 min-w-0">
            <video ref="cameraVideo" class="w-16 h-10 rounded object-cover bg-black flex-shrink-0" autoplay muted playsinline />
            <span class="text-slate-400 truncate">Kamera-Scoring: Darts ziehen schickt den Zug ab</span>
          </div>
          <span v-else class="text-slate-500">Darts per Kamera eintragen (Beta)</span>
          <button
            type="button"
            class="flex-shrink-0 px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:border-slate-500 transition-colors"
            data-testid="camera-toggle"
            @click="cameraActive ? cameraScoring.disable() : cameraScoring.enable()"
          >
            {{ cameraActive ? 'Kamera aus' : '📷 Kamera' }}
          </button>
        </div>
      </template>
      <template #camera>
        <CameraPanel
          v-if="currentPlayer"
          :darts="pendingDarts"
          :meta="cameraMeta"
          :status="cameraStatus"
          :dialog="cameraDialog"
          :remaining-score="currentPlayer.remainingScore"
          :game-settings="currentGame.settings"
          :has-started="currentPlayer.hasStarted"
          :can-delete="canUndo"
          :numpad-requested="numpadRequested"
          @dart="handleDart"
          @replace="cameraScoring.replace"
          @alternative="cameraScoring.acceptAlternative"
          @submit="handleSubmit"
          @delete="handleDeleteLast"
          @recalibrate="cameraScoring.recalibrate"
          @fill-misses="cameraScoring.submitWithMisses"
          @confirm="cameraScoring.confirmSubmit"
          @dialog-close="cameraScoring.closeDialog"
        />
      </template>
      <template #waiting-actions>
        <div class="mt-4 flex flex-wrap justify-center gap-2">
          <UiButton v-if="canCorrectLastDart" variant="ghost" size="sm" @click="handleDeleteLast">
            Letzten Dart korrigieren
          </UiButton>
          <UiButton v-if="remoteHuman" variant="ghost" size="sm" @click="enterForRemote = true">
            Für {{ currentPlayer?.playerName }} eintragen
          </UiButton>
        </div>
      </template>
    </GameScreen>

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

    <!-- Camera calibration (full screen) -->
    <CameraCalibrationView
      v-if="calibrating"
      :stream="cameraStream"
      :initial="storedCalibration"
      @confirm="cameraScoring.finishCalibration($event, cameraVideo)"
      @cancel="cameraScoring.cancelCalibration"
    />

    <!-- Exit Confirmation Modal -->
    <UiModal
      :is-open="showExitConfirm"
      title="Exit Game"
      @close="showExitConfirm = false"
    >
      <div class="space-y-4">
        <p class="text-slate-300">
          {{ isOnline ? 'Die Runde wird für alle Mitspieler beendet.' : 'Are you sure you want to exit this game? Your progress will be lost.' }}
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
import type { Player } from '~/types/player'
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
const { announce } = useOutcomeAnnouncer()
const online = useOnlineStore()
const playersStore = usePlayersStore()

useHead({
  title: () => currentGame.value ? `${currentGame.value.mode} Game` : 'Game',
})

const showExitConfirm = ref(false)

// Camera scoring (local games): vision events drive the same store actions as the numpad
const cameraScoring = useCameraScoring({ submit: () => handleSubmit() })
const {
  active: cameraActive,
  calibrating,
  meta: cameraMeta,
  dialog: cameraDialog,
  status: cameraStatus,
  stream: cameraStream,
  numpadRequested,
  storedCalibration,
} = cameraScoring
const cameraVideo = ref<HTMLVideoElement | null>(null)
watch([cameraStream, cameraVideo], ([stream, video]) => cameraScoring.attach(video, stream))

// Online (this device is the host)
const isOnline = computed(() => !!currentGame.value?.online)
const onlineConnected = computed(() => online.status === 'connected')
/** A remote human is on throw: they enter their darts on their own device. */
const remoteHuman = computed(
  () => isOnline.value && !!currentPlayer.value && !currentPlayer.value.isBot
    && currentPlayer.value.playerId !== currentGame.value?.online?.hostPlayerId,
)
/** Host opted in to enter the darts for the remote player (e.g. their phone died). */
const enterForRemote = ref(false)
watch(() => currentGame.value?.currentPlayerIndex, () => {
  enterForRemote.value = false
})

/** Who gets the bottom area: a throwing bot, a bot about to start, a remote player, or the numpad. */
const inputMode = computed<GameInputMode>(() => {
  if (isCurrentPlayerBot.value) return isBotExecuting.value ? 'bot' : 'waiting'
  if (remoteHuman.value && !enterForRemote.value) return 'waiting'
  if (cameraActive.value && !isOnline.value) return 'camera'
  return 'numpad'
})
/** After an auto-submit the next player is up; the last turn can still be taken back (last dart re-entered). */
const canCorrectLastDart = computed(
  () => canUndo.value && pendingDarts.value.length === 0 && (currentGame.value?.turns.length ?? 0) > 0,
)
const waitingText = computed(() =>
  remoteHuman.value && currentPlayer.value ? `${currentPlayer.value.playerName} wirft...` : undefined,
)

/** Rejoin the room after a reload of the host's game page. */
const ensureHosting = async () => {
  const game = currentGame.value
  if (!game?.online) return
  if (online.role === 'host' && online.code === game.online.code) return
  const seat = game.players.find(p => p.playerId === game.online?.hostPlayerId)
  const stored = await playersStore.getPlayer(game.online.hostPlayerId).catch(() => undefined)
  const me: Player = stored ?? {
    id: game.online.hostPlayerId,
    name: seat?.playerName ?? 'Host',
    avatar: seat?.playerAvatar,
    createdAt: new Date(),
    updatedAt: new Date(),
    stats: { gamesPlayed: 0, gamesWon: 0, totalDarts: 0, totalScore: 0, averageScore: 0, highestCheckout: 0, checkoutPercentage: 0 },
  }
  try {
    await online.rehost(game.online.code, me)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Raum konnte nicht geöffnet werden', 'Online')
  }
}

// Turns submitted by guests are played by the online store; announce them here.
watch(() => online.lastRemoteOutcome, (outcome) => {
  if (outcome && currentGame.value) announce(outcome, currentGame.value)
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
  if (currentGame.value) announce(outcome, currentGame.value)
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
  await ensureHosting()
})

onBeforeUnmount(() => {
  clearBotStartTimer()
  cancelBot()
  if (notFoundTimer) clearTimeout(notFoundTimer)
  window.removeEventListener('beforeunload', handleBeforeUnload)
  // A finished online match: the room is no longer needed once the host leaves the page.
  if (online.role === 'host' && !isGameActive.value) void online.closeRoom()
})

const handleAbandonGame = async () => {
  clearBotStartTimer()
  cancelBot()
  if (online.role === 'host') await online.abandon()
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
