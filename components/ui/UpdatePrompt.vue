<template>
  <!-- New version banner: a new service worker is installed and waiting (registerType: 'prompt') -->
  <Transition
    enter-active-class="transition ease-out duration-300"
    enter-from-class="translate-y-full"
    enter-to-class="translate-y-0"
    leave-active-class="transition ease-in duration-200"
    leave-from-class="translate-y-0"
    leave-to-class="translate-y-full"
  >
    <div
      v-if="$pwa?.needRefresh"
      class="fixed bottom-0 left-0 right-0 z-50 bg-slate-900 border-t border-primary-500/60 text-white shadow-2xl safe-bottom"
      role="status"
    >
      <div class="max-w-2xl mx-auto px-4 py-3">
        <div class="flex items-center justify-between gap-4">
          <div class="flex items-center gap-3 flex-1 min-w-0">
            <div class="flex-shrink-0 text-2xl">🆕</div>
            <div class="flex-1 min-w-0">
              <p class="font-bold leading-tight">Neue Version verfügbar</p>
              <p class="text-sm text-slate-400 leading-tight mt-0.5">
                Neu laden, um das Update zu nutzen. Ein laufendes Spiel bleibt erhalten.
              </p>
            </div>
          </div>
          <div class="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              class="px-4 py-2 bg-primary-600 hover:bg-primary-500 rounded-lg font-medium transition-colors"
              @click="$pwa?.updateServiceWorker(true)"
            >
              Neu laden
            </button>
            <button
              type="button"
              class="p-2 hover:bg-slate-800 rounded-lg transition-colors"
              title="Später"
              aria-label="Später"
              @click="$pwa?.cancelPrompt()"
            >
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  </Transition>
</template>
