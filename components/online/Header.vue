<template>
  <div class="sticky top-0 z-10 bg-slate-950/95 backdrop-blur-sm border-b border-slate-800">
    <div class="max-w-2xl mx-auto px-4 py-4">
      <div class="flex items-center gap-4">
        <button type="button" class="p-2 text-slate-400 hover:text-white transition-colors" aria-label="Zurück" @click="navigateTo(to)">
          <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 class="text-2xl font-bold text-white">{{ title }}</h1>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ title: string; to?: string }>(), { to: '/' })
</script>
