<template>
  <div class="min-h-screen bg-slate-950 safe-top safe-bottom">
    <OnlineHeader title="Online spielen" to="/" />

    <div class="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <div v-if="!online.isConfigured" class="card border-l-4 border-l-amber-500">
        <h2 class="text-lg font-semibold text-white mb-2">Online-Modus ist nicht konfiguriert</h2>
        <p class="text-sm text-slate-400">
          Für Online-Runden braucht die App einen Supabase-Realtime-Zugang
          (<code class="text-slate-300">NUXT_PUBLIC_SUPABASE_URL</code> und
          <code class="text-slate-300">NUXT_PUBLIC_SUPABASE_KEY</code>). Siehe README.
        </p>
      </div>

      <template v-else>
        <OnlinePlayerPicker v-model="me" />

        <div class="card space-y-3">
          <h2 class="text-lg font-semibold text-white">Neue Runde</h2>
          <p class="text-sm text-slate-400">Du bist der Host: du wählst Modus und Sets, deine Freunde treten per Code oder Link bei.</p>
          <UiButton variant="primary" size="lg" full-width :disabled="!me || busy" :loading="busy" @click="create">
            Raum erstellen
          </UiButton>
        </div>

        <div class="card space-y-3">
          <h2 class="text-lg font-semibold text-white">Runde beitreten</h2>
          <input
            v-model="codeInput"
            type="text"
            autocapitalize="characters"
            autocomplete="off"
            spellcheck="false"
            maxlength="8"
            placeholder="Code, z. B. K7MX3Q"
            class="w-full px-4 py-3 rounded-lg bg-slate-800 border border-slate-700 text-white text-center text-2xl tracking-[0.3em] font-mono uppercase focus:outline-none focus:border-primary-500"
            @keyup.enter="joinByCode"
          />
          <UiButton variant="secondary" full-width :disabled="!codeValid" @click="joinByCode">
            Beitreten
          </UiButton>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Player } from '~/types/player'
import { normalizeRoomCode, isValidRoomCode } from '~/utils/roomCode'

useHead({ title: 'Online spielen' })

const online = useOnlineStore()
const settingsStore = useSettingsStore()
const toast = useToast()

const me = ref<Player | null>(null)
const codeInput = ref('')
const busy = ref(false)

const normalizedCode = computed(() => normalizeRoomCode(codeInput.value))
const codeValid = computed(() => isValidRoomCode(normalizedCode.value))

const create = async () => {
  if (!me.value) return
  busy.value = true
  try {
    const s = settingsStore.settings
    const code = await online.createRoom(me.value, {
      mode: s.defaultGameMode,
      settings: { doubleIn: s.defaultDoubleIn, doubleOut: s.defaultDoubleOut, sets: s.defaultSets, legs: s.defaultLegs },
    })
    if (online.status === 'error') toast.error('Keine Verbindung zu Supabase. URL und Key prüfen.', 'Online')
    await navigateTo(`/online/${code}`)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Raum konnte nicht erstellt werden', 'Fehler')
  } finally {
    busy.value = false
  }
}

const joinByCode = () => {
  if (codeValid.value) navigateTo(`/online/join/${normalizedCode.value}`)
}
</script>
