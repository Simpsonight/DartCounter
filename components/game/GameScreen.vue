<template>
  <div class="flex flex-col h-screen">
    <!-- Header (fixed height) -->
    <GameHeader :title="title" @exit="$emit('exit')" />

    <!-- Scrollable Content Area -->
    <div ref="scrollContainerRef" class="flex-1 overflow-y-auto overscroll-contain">
      <div class="max-w-2xl mx-auto px-4 pt-4 pb-6 space-y-3">
        <slot name="banner" />

        <!-- Player Cards -->
        <div class="space-y-2">
          <GamePlayerCard
            v-for="(player, index) in game.players"
            :key="player.playerId"
            :ref="el => setPlayerCardRef(el, index)"
            :player="player"
            :is-active="index === game.currentPlayerIndex"
            :current-darts="dartsFor(player.playerId)"
            :game-settings="game.settings"
          />
        </div>

        <!-- Sets & Legs Display (if more than 1 set or leg) -->
        <div v-if="showSetsLegs" class="card bg-slate-900/50 border-l-4 border-l-primary-500 py-3">
          <div class="flex items-center justify-between mb-2">
            <div>
              <div class="text-xs text-slate-400">Match Status</div>
              <div class="text-lg font-bold text-white">
                Set {{ game.currentSet }} - Leg {{ game.currentLeg }}
              </div>
            </div>
          </div>

          <!-- Sets/Legs won by each player (compact) -->
          <div class="flex gap-2 text-xs">
            <div
              v-for="player in game.players"
              :key="player.playerId"
              class="flex-1 p-2 bg-slate-800 rounded"
            >
              <div class="font-medium text-white truncate">{{ player.playerName }}</div>
              <div class="text-slate-400">
                S: <span class="text-white font-bold">{{ game.setsWon[player.playerId] || 0 }}</span>
                L: <span class="text-white font-bold">{{ game.legsWon[player.playerId] || 0 }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Game Stats Summary (more compact) -->
        <div class="card bg-slate-900/50 py-2">
          <div class="grid grid-cols-3 gap-2 text-center">
            <div>
              <div class="text-xl font-bold text-white">{{ game.mode }}</div>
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
        :remaining-score="provisional"
        :darts-thrown="pendingDarts.length"
      />

      <div class="max-w-2xl mx-auto px-4 py-3">
        <!-- Bot is throwing -->
        <div v-if="inputMode === 'bot'" class="text-center py-6">
          <div class="text-4xl mb-3 animate-bounce">🤖</div>
          <p class="text-lg text-primary-400 animate-pulse">{{ currentPlayer?.playerName }} wirft...</p>
        </div>

        <!-- Someone else is on throw (bot about to start, remote player) -->
        <div v-else-if="inputMode === 'waiting'" class="text-center py-6">
          <div class="text-4xl mb-3">🎯</div>
          <p class="text-slate-400">{{ waitingText ?? `${currentPlayer?.playerName} ist am Zug...` }}</p>
          <slot name="waiting-actions" />
        </div>

        <!-- Input not possible right now (connection lost) -->
        <div v-else-if="inputMode === 'locked'" class="text-center py-6">
          <div class="text-4xl mb-3">📡</div>
          <p class="text-amber-400">{{ waitingText ?? 'Verbindung unterbrochen...' }}</p>
        </div>

        <!-- Camera scoring: the page provides the panel -->
        <slot v-else-if="inputMode === 'camera'" name="camera" />

        <!-- Human Player Score Entry -->
        <GameScoreEntry
          v-else-if="currentPlayer"
          :darts="pendingDarts"
          :remaining-score="currentPlayer.remainingScore"
          :game-settings="game.settings"
          :has-started="currentPlayer.hasStarted"
          :can-delete="canDelete"
          @dart="$emit('dart', $event)"
          @submit="$emit('submit')"
          @delete="$emit('delete')"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue'
import type { Dart, Game } from '~/core/game/types'
import { provisionalScore, lastTurnsInLeg } from '~/core/game/display'

export type GameInputMode = 'numpad' | 'bot' | 'waiting' | 'locked' | 'camera'

interface Props {
  game: Game
  /** Darts of the turn in progress (the active player's). */
  pendingDarts: Dart[]
  canDelete: boolean
  inputMode: GameInputMode
  waitingText?: string
  title: string
}

const props = defineProps<Props>()

defineEmits<{
  dart: [dart: Dart]
  submit: []
  delete: []
  exit: []
}>()

const { showCheckoutHints } = storeToRefs(useSettingsStore())

const currentPlayer = computed(() => props.game.players[props.game.currentPlayerIndex] ?? null)

const showSetsLegs = computed(() => props.game.settings.sets > 1 || props.game.settings.legs > 1)

const totalRounds = computed(() => {
  const game = props.game
  const turnsInLeg = game.turns.filter(t => t.setNumber === game.currentSet && t.legNumber === game.currentLeg).length
  return Math.floor(turnsInLeg / game.players.length) + 1
})

const totalDarts = computed(() => props.game.players.reduce((sum, p) => sum + p.dartCount, 0))

const lastTurns = computed(() => lastTurnsInLeg(props.game))

/**
 * Darts to show on a player card: the active player shows the turn in progress
 * (empty at turn start, so the card shows the real remaining score), everyone
 * else shows their last turn in this leg.
 */
const dartsFor = (playerId: string): Dart[] => {
  if (currentPlayer.value?.playerId === playerId) return props.pendingDarts
  return lastTurns.value.get(playerId)?.darts ?? []
}

const provisional = computed(() => {
  if (!currentPlayer.value) return 0
  return provisionalScore(
    currentPlayer.value.remainingScore,
    props.pendingDarts,
    props.game.settings,
    currentPlayer.value.hasStarted,
  )
})

// Auto-scroll to the active player
const scrollContainerRef = ref<HTMLElement | null>(null)
const playerCardRefs = ref<Map<number, HTMLElement>>(new Map())

const setPlayerCardRef = (el: Element | ComponentPublicInstance | null, index: number) => {
  if (!el) return
  const node = '$el' in el ? (el.$el as HTMLElement) : (el as HTMLElement)
  playerCardRefs.value.set(index, node)
}

const scrollToActivePlayer = () => {
  if (!scrollContainerRef.value) return
  const activeCard = playerCardRefs.value.get(props.game.currentPlayerIndex)
  // 'start' keeps the card above the fixed bottom numpad
  activeCard?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

watch(() => props.game.currentPlayerIndex, (newIndex, oldIndex) => {
  if (newIndex !== oldIndex) nextTick(scrollToActivePlayer)
})
</script>
