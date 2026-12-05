<template>
  <div class="card">
    <h2 class="text-lg font-semibold text-white mb-1">Wer bist du?</h2>
    <p class="text-sm text-slate-400 mb-4">Das Match landet unter diesem Spieler in deiner Statistik.</p>

    <div v-if="players.length > 0" class="grid grid-cols-2 gap-2 mb-3">
      <button
        v-for="player in players"
        :key="player.id"
        type="button"
        :class="[
          'flex items-center gap-2 p-3 rounded-lg border-2 transition-colors text-left',
          modelValue?.id === player.id
            ? 'border-primary-500 bg-primary-500/10'
            : 'border-slate-700 bg-slate-800 hover:border-slate-600',
        ]"
        @click="select(player)"
      >
        <PlayerAvatar :name="player.name" :avatar="player.avatar" size="sm" />
        <span class="text-white text-sm truncate flex-1">{{ player.name }}</span>
      </button>
    </div>

    <UiButton variant="secondary" full-width @click="showCreate = true">
      + Neuer Spieler
    </UiButton>

    <UiModal :is-open="showCreate" title="Neuer Spieler" @close="showCreate = false">
      <PlayerForm submit-label="Anlegen" show-cancel @submit="create" @cancel="showCreate = false" />
    </UiModal>
  </div>
</template>

<script setup lang="ts">
import type { Player, PlayerFormData } from '~/types/player'

const props = defineProps<{ modelValue: Player | null }>()
const emit = defineEmits<{ 'update:modelValue': [player: Player | null] }>()

const playersStore = usePlayersStore()
const settingsStore = useSettingsStore()
const toast = useToast()
const { players } = storeToRefs(playersStore)
const showCreate = ref(false)

const select = (player: Player) => {
  emit('update:modelValue', player)
  void settingsStore.updateSetting('onlinePlayerId', player.id)
}

const create = async (data: PlayerFormData) => {
  try {
    const player = await playersStore.createPlayer(data)
    showCreate.value = false
    select(player)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Spieler konnte nicht angelegt werden', 'Fehler')
  }
}

onMounted(async () => {
  await Promise.all([playersStore.loadPlayers(), settingsStore.loadSettings()])
  if (props.modelValue) return
  const remembered = players.value.find(p => p.id === settingsStore.settings.onlinePlayerId)
  const fallback = players.value.length === 1 ? players.value[0] : undefined
  const pick = remembered ?? fallback
  if (pick) emit('update:modelValue', pick)
})
</script>
