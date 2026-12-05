<template>
  <div class="min-h-screen bg-slate-950 safe-top">
    <!-- Lobby -->
    <div v-if="online.phase === 'lobby'" class="safe-bottom">
      <OnlineHeader title="Lobby" to="/online" />

      <div class="max-w-2xl mx-auto px-4 py-6 space-y-6">
        <!-- Code and share -->
        <div class="card text-center space-y-3">
          <div class="text-xs text-slate-400 uppercase tracking-wide">Raum-Code</div>
          <div class="text-5xl font-mono font-bold text-primary-400 tracking-[0.3em]">{{ code }}</div>
          <div class="flex items-center justify-center gap-2 text-xs" :class="connected ? 'text-green-400' : connectionFailed ? 'text-dart-red' : 'text-amber-400'">
            <span class="w-2 h-2 rounded-full" :class="connected ? 'bg-green-400' : connectionFailed ? 'bg-dart-red' : 'bg-amber-400 animate-pulse'" />
            {{ connected ? 'Verbunden' : connectionFailed ? 'Keine Verbindung (Supabase-URL und Key prüfen)' : 'Verbinde...' }}
          </div>
          <UiButton variant="secondary" full-width @click="share">Link teilen</UiButton>
        </div>

        <!-- Host missing (guest) -->
        <div v-if="!isHost && connected && !online.hostPresent" class="card border-l-4 border-l-amber-500">
          <p class="text-slate-300">Host nicht erreichbar. Prüfe den Code oder warte, bis der Host den Raum wieder öffnet.</p>
        </div>

        <!-- Players -->
        <div class="card">
          <h2 class="text-lg font-semibold text-white mb-3">Spieler ({{ seatCount }}/{{ MAX_ROOM_PLAYERS }})</h2>
          <div class="space-y-2">
            <div v-for="(p, index) in online.humans" :key="p.playerId" class="flex items-center gap-3 p-3 rounded-lg bg-slate-800">
              <PlayerAvatar :name="p.name" :avatar="p.avatar" size="sm" />
              <div class="flex-1 min-w-0">
                <div class="text-white font-medium truncate">
                  {{ p.name }}
                  <span v-if="p.playerId === online.me?.playerId" class="text-xs text-slate-400 font-normal">(du)</span>
                </div>
                <div class="text-xs text-slate-400">{{ p.role === 'host' ? 'Host' : `Spieler ${index + 1}` }}</div>
              </div>
            </div>
            <div v-for="(bot, index) in online.config.bots" :key="`bot-${index}`" class="flex items-center gap-3 p-3 rounded-lg bg-slate-800">
              <div class="w-10 h-10 rounded-full bg-primary-500/20 flex items-center justify-center text-xl">🤖</div>
              <div class="flex-1 min-w-0">
                <div class="text-white font-medium truncate">
                  {{ BOT_CONFIGS[bot].name }}
                  <span class="text-xs text-primary-400 font-normal">({{ BOT_DIFFICULTY_LABELS[bot].sublabel }})</span>
                </div>
                <div class="text-xs text-slate-400">Bot, läuft auf dem Host-Gerät</div>
              </div>
              <button v-if="isHost" type="button" class="p-2 text-slate-400 hover:text-dart-red transition-colors" aria-label="Bot entfernen" @click="removeBot(index)">
                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          <div v-if="isHost" class="mt-4 pt-4 border-t border-slate-700">
            <label class="block text-sm text-slate-400 mb-2">Bot hinzufügen</label>
            <div class="grid grid-cols-3 gap-2">
              <button
                v-for="level in botLevels"
                :key="level"
                type="button"
                :disabled="online.seatsFree === 0"
                class="py-2 px-3 rounded-lg text-sm bg-slate-700 text-slate-300 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed flex flex-col items-center"
                @click="addBot(level)"
              >
                <span class="font-medium">{{ BOT_DIFFICULTY_LABELS[level].label }}</span>
                <span class="text-xs opacity-70">{{ BOT_DIFFICULTY_LABELS[level].sublabel }}</span>
              </button>
            </div>
          </div>

          <p v-if="seatCount < 2" class="mt-4 p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg text-sm text-amber-400">
            Mindestens zwei Spieler nötig. Teile den Link oder füge einen Bot hinzu.
          </p>
        </div>

        <!-- Config -->
        <div class="card">
          <h2 class="text-lg font-semibold text-white mb-4">Spieleinstellungen</h2>

          <template v-if="isHost">
            <div class="grid grid-cols-3 gap-3 mb-4">
              <button
                v-for="mode in gameModes"
                :key="mode"
                type="button"
                :class="[
                  'p-4 rounded-xl border-2 transition-all',
                  online.config.mode === mode ? 'border-primary-500 bg-primary-500/10' : 'border-slate-700 hover:border-slate-600',
                ]"
                @click="online.updateConfig({ mode })"
              >
                <div class="text-2xl font-bold text-white">{{ mode }}</div>
              </button>
            </div>

            <div class="space-y-4">
              <label class="flex items-center justify-between cursor-pointer">
                <div class="text-white font-medium">Double In</div>
                <input
                  type="checkbox"
                  :checked="online.config.settings.doubleIn"
                  class="w-12 h-6 rounded-full appearance-none bg-slate-700 checked:bg-primary-600 relative cursor-pointer transition-colors before:content-[''] before:absolute before:top-1 before:left-1 before:w-4 before:h-4 before:rounded-full before:bg-white before:transition-transform checked:before:translate-x-6"
                  @change="online.updateConfig({ settings: { doubleIn: ($event.target as HTMLInputElement).checked } })"
                />
              </label>
              <label class="flex items-center justify-between cursor-pointer">
                <div class="text-white font-medium">Double Out</div>
                <input
                  type="checkbox"
                  :checked="online.config.settings.doubleOut"
                  class="w-12 h-6 rounded-full appearance-none bg-slate-700 checked:bg-primary-600 relative cursor-pointer transition-colors before:content-[''] before:absolute before:top-1 before:left-1 before:w-4 before:h-4 before:rounded-full before:bg-white before:transition-transform checked:before:translate-x-6"
                  @change="online.updateConfig({ settings: { doubleOut: ($event.target as HTMLInputElement).checked } })"
                />
              </label>

              <div>
                <div class="text-white font-medium mb-2">Sets</div>
                <div class="flex gap-3">
                  <button
                    v-for="n in bestOf"
                    :key="`sets-${n}`"
                    type="button"
                    :class="[
                      'flex-1 py-3 px-4 rounded-lg border-2 font-medium transition-all',
                      online.config.settings.sets === n ? 'border-primary-500 bg-primary-500/10 text-white' : 'border-slate-700 text-slate-400 hover:border-slate-600',
                    ]"
                    @click="online.updateConfig({ settings: { sets: n } })"
                  >
                    {{ n === 1 ? '1 Set' : `Best of ${n}` }}
                  </button>
                </div>
              </div>

              <div>
                <div class="text-white font-medium mb-2">Legs pro Set</div>
                <div class="flex gap-3">
                  <button
                    v-for="n in bestOf"
                    :key="`legs-${n}`"
                    type="button"
                    :class="[
                      'flex-1 py-3 px-4 rounded-lg border-2 font-medium transition-all',
                      online.config.settings.legs === n ? 'border-primary-500 bg-primary-500/10 text-white' : 'border-slate-700 text-slate-400 hover:border-slate-600',
                    ]"
                    @click="online.updateConfig({ settings: { legs: n } })"
                  >
                    {{ n === 1 ? '1 Leg' : `Best of ${n}` }}
                  </button>
                </div>
              </div>
            </div>
          </template>

          <div v-else class="text-slate-300 space-y-1">
            <div><span class="text-slate-400">Modus:</span> {{ online.config.mode }}</div>
            <div><span class="text-slate-400">Double In:</span> {{ online.config.settings.doubleIn ? 'ja' : 'nein' }} · <span class="text-slate-400">Double Out:</span> {{ online.config.settings.doubleOut ? 'ja' : 'nein' }}</div>
            <div><span class="text-slate-400">Sets:</span> {{ online.config.settings.sets }} · <span class="text-slate-400">Legs:</span> {{ online.config.settings.legs }}</div>
            <p class="text-xs text-slate-500 pt-2">Der Host stellt ein und startet.</p>
          </div>
        </div>

        <UiButton v-if="isHost" variant="primary" size="lg" full-width :disabled="seatCount < 2 || busy" :loading="busy" @click="start">
          Spiel starten
        </UiButton>
        <UiButton v-if="isHost" variant="ghost" full-width @click="closeRoom">Raum schließen</UiButton>
        <UiButton v-else variant="ghost" full-width @click="leaveRoom">Raum verlassen</UiButton>
      </div>
    </div>

    <!-- Guest: game running -->
    <GameScreen
      v-else-if="online.phase === 'active' && online.mirrorGame && !isHost"
      :game="online.mirrorGame"
      :pending-darts="online.guestPending"
      :can-delete="canDelete"
      :input-mode="inputMode"
      :waiting-text="waitingText"
      :title="`${online.mirrorGame.mode} Online`"
      @dart="online.sendDart"
      @submit="online.sendSubmit"
      @delete="online.sendUndo"
      @exit="showExitConfirm = true"
    >
      <template #banner>
        <div class="flex items-center justify-between text-xs px-1" :class="connected ? 'text-slate-400' : 'text-amber-400'">
          <span class="flex items-center gap-2">
            <span class="w-2 h-2 rounded-full" :class="connected ? 'bg-green-400' : 'bg-amber-400 animate-pulse'" />
            {{ connected ? `Raum ${code}` : 'Verbindung unterbrochen...' }}
          </span>
          <span v-if="connected && !online.hostPresent" class="text-amber-400">Host offline</span>
        </div>
      </template>
      <template #waiting-actions>
        <UiButton v-if="canUndoLastTurn" class="mt-4" variant="ghost" size="sm" @click="online.sendUndo()">
          Meinen letzten Zug zurücknehmen
        </UiButton>
      </template>
    </GameScreen>

    <!-- Guest: waiting for first state -->
    <UiPageLoading v-else-if="online.phase === 'active' && !isHost" text="Spielstand wird geladen..." />

    <!-- Completed -->
    <GameCompletedScreen
      v-else-if="online.phase === 'completed' && online.mirrorGame"
      :winner="winner"
      :players="online.mirrorGame.players"
      :turns="online.mirrorGame.turns"
      @new-game="leaveTo('/online')"
      @view-history="leaveTo('/history')"
      @go-home="leaveTo('/')"
    />

    <UiPageLoading v-else text="..." />

    <UiModal :is-open="showExitConfirm" title="Runde verlassen" @close="showExitConfirm = false">
      <div class="space-y-4">
        <p class="text-slate-300">Das Match läuft für die anderen weiter. Du kannst über den Link wieder beitreten.</p>
        <div class="flex gap-3 pt-2">
          <UiButton variant="danger" full-width @click="leaveTo('/')">Verlassen</UiButton>
          <UiButton variant="ghost" @click="showExitConfirm = false">Abbrechen</UiButton>
        </div>
      </div>
    </UiModal>
  </div>
</template>

<script setup lang="ts">
import type { RouteLocationNormalized } from 'vue-router'
import type { GameInputMode } from '~/components/game/GameScreen.vue'
import type { GameMode } from '~/core/game/types'
import type { BotDifficulty } from '~/types/bot'
import { BOT_CONFIGS, BOT_DIFFICULTY_LABELS } from '~/types/bot'
import { MAX_ROOM_PLAYERS } from '~/types/online'
import { normalizeRoomCode } from '~/utils/roomCode'

const route = useRoute()
const code = normalizeRoomCode(String(route.params.code ?? ''))

useHead({ title: `Online ${code}` })

const online = useOnlineStore()
const toast = useToast()
const { announce } = useOutcomeAnnouncer()

const gameModes: GameMode[] = ['301', '501', '701']
const botLevels: BotDifficulty[] = ['easy', 'medium', 'pro']
const bestOf = [1, 3, 5]

const isHost = computed(() => online.role === 'host')
const connected = computed(() => online.status === 'connected')
const connectionFailed = computed(() => online.status === 'error')
const seatCount = computed(() => online.humans.length + online.config.bots.length)
const busy = ref(false)
const showExitConfirm = ref(false)

// A reload loses the room membership: send the guest back through the join page.
onMounted(() => {
  if (online.role === null || online.code !== code) navigateTo(`/online/join/${code}`, { replace: true })
})

// Leaving this page by any route (back arrow, browser back) ends the membership:
// the host closes the lobby (unless they are heading into their own game), a guest leaves.
onBeforeRouteLeave((to: RouteLocationNormalized) => {
  if (online.code !== code) return
  if (isHost.value) {
    if (online.phase === 'lobby' && !to.path.startsWith('/game/')) void online.abandon()
  } else {
    void online.leave()
  }
})

// ---- lobby (host)
const addBot = (level: BotDifficulty) => {
  if (online.seatsFree > 0) online.updateConfig({ bots: [...online.config.bots, level] })
}
const removeBot = (index: number) => {
  online.updateConfig({ bots: online.config.bots.filter((_, i) => i !== index) })
}
const start = async () => {
  busy.value = true
  try {
    const game = await online.start()
    await navigateTo(`/game/${game.id}`)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Start fehlgeschlagen', 'Fehler')
  } finally {
    busy.value = false
  }
}
const closeRoom = async () => {
  await online.abandon()
  navigateTo('/online')
}
const leaveRoom = async () => {
  await online.leave()
  navigateTo('/online')
}
const share = async () => {
  const url = `${window.location.origin}/online/join/${code}`
  const text = `Komm in meine Dart-Runde! Code ${code}`
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Dart Counter', text, url })
      return
    }
    await navigator.clipboard.writeText(url)
    toast.success('Link kopiert', 'Teilen')
  } catch {
    toast.info(url, 'Link zum Beitreten')
  }
}

// ---- guest game view
const me = computed(() => online.me?.playerId)
const current = computed(() => online.mirrorCurrentPlayer)
const lastTurn = computed(() => online.mirrorGame?.turns.at(-1) ?? null)
const canUndoLastTurn = computed(
  () => !online.isMyTurn && online.guestPending.length === 0 && !!lastTurn.value && lastTurn.value.playerId === me.value,
)
const canDelete = computed(
  () => online.isMyTurn && (online.guestPending.length > 0 || lastTurn.value?.playerId === me.value),
)
const inputMode = computed<GameInputMode>(() => {
  if (!connected.value) return 'locked'
  if (online.isMyTurn) return 'numpad'
  return current.value?.isBot ? 'bot' : 'waiting'
})
const waitingText = computed(() => {
  if (!connected.value) return 'Verbindung unterbrochen...'
  return current.value ? `${current.value.playerName} wirft...` : undefined
})
const winner = computed(() => {
  const game = online.mirrorGame
  return game?.winnerId ? game.players.find(p => p.playerId === game.winnerId) ?? null : null
})

watch(() => online.lastMirrorOutcome, (outcome) => {
  if (outcome && online.mirrorGame) announce(outcome, online.mirrorGame)
})

watch(() => online.phase, (phase) => {
  if (phase === 'abandoned' && !isHost.value) {
    toast.info('Der Host hat die Runde beendet.', 'Runde beendet')
    void leaveTo('/')
  }
})

const leaveTo = async (to: string) => {
  showExitConfirm.value = false
  if (isHost.value) await online.closeRoom()
  else await online.leave()
  await navigateTo(to)
}
</script>
