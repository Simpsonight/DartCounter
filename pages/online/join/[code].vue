<template>
  <div class="min-h-screen bg-slate-950 safe-top safe-bottom">
    <OnlineHeader title="Runde beitreten" to="/online" />

    <div class="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <div v-if="!online.isConfigured" class="card border-l-4 border-l-amber-500">
        <p class="text-slate-300">Online-Modus ist nicht konfiguriert.</p>
      </div>

      <div v-else-if="!codeValid" class="card border-l-4 border-l-dart-red">
        <p class="text-slate-300">Dieser Code ist ungültig.</p>
        <UiButton class="mt-4" variant="secondary" @click="navigateTo('/online')">Code eingeben</UiButton>
      </div>

      <template v-else>
        <div class="card text-center">
          <div class="text-xs text-slate-400 uppercase tracking-wide">Raum</div>
          <div class="text-4xl font-mono font-bold text-primary-400 tracking-[0.3em]">{{ code }}</div>
        </div>

        <OnlinePlayerPicker v-model="me" />

        <UiButton variant="primary" size="lg" full-width :disabled="!me || busy" :loading="busy" @click="join">
          Beitreten
        </UiButton>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Player } from '~/types/player'
import { normalizeRoomCode, isValidRoomCode } from '~/utils/roomCode'

const route = useRoute()
const code = normalizeRoomCode(String(route.params.code ?? ''))
const codeValid = isValidRoomCode(code)

useHead({ title: `Beitreten ${code}` })

const online = useOnlineStore()
const toast = useToast()
const me = ref<Player | null>(null)
const busy = ref(false)

const join = async () => {
  if (!me.value) return
  busy.value = true
  try {
    await online.join(code, me.value)
    if (online.status === 'error') toast.error('Keine Verbindung zu Supabase. URL und Key prüfen.', 'Online')
    await navigateTo(`/online/${code}`)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Beitritt fehlgeschlagen', 'Fehler')
  } finally {
    busy.value = false
  }
}
</script>
