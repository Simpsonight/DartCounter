<template>
  <div class="flex justify-center gap-2" @paste.prevent="onPaste">
    <input
      v-for="i in length"
      :key="i"
      :ref="el => setRef(el, i - 1)"
      type="text"
      inputmode="text"
      autocapitalize="characters"
      autocomplete="one-time-code"
      spellcheck="false"
      maxlength="1"
      :value="chars[i - 1] ?? ''"
      :aria-label="`Zeichen ${i} von ${length}`"
      class="w-11 h-14 rounded-lg bg-slate-800 border border-slate-700 text-white text-center text-2xl font-mono uppercase focus:outline-none focus:border-primary-500"
      @input="onInput($event, i - 1)"
      @keydown="onKeydown($event, i - 1)"
      @focus="($event.target as HTMLInputElement).select()"
    />
  </div>
</template>

<script setup lang="ts">
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, normalizeRoomCode } from '~/utils/roomCode'

const props = withDefaults(defineProps<{ modelValue: string; length?: number }>(), { length: ROOM_CODE_LENGTH })
const emit = defineEmits<{ 'update:modelValue': [code: string]; submit: [] }>()

const inputs: HTMLInputElement[] = []
const setRef = (el: unknown, index: number) => {
  if (el) inputs[index] = el as HTMLInputElement
}

const chars = computed(() => props.modelValue.split(''))
const clean = (text: string) => [...normalizeRoomCode(text)].filter(c => ROOM_CODE_ALPHABET.includes(c)).join('')
const update = (next: string) => emit('update:modelValue', next.slice(0, props.length))
const focus = (index: number) => inputs[Math.max(0, Math.min(props.length - 1, index))]?.focus()

const onInput = (event: Event, index: number) => {
  const el = event.target as HTMLInputElement
  const typed = clean(el.value)
  const current = props.modelValue.padEnd(index, ' ').split('')
  if (!typed) {
    current[index] = ''
    update(current.join('').trimEnd())
    el.value = ''
    return
  }
  // Typing into a box in the middle: keep everything before, append the typed chars, drop the rest
  const next = (current.slice(0, index).join('') + typed).replace(/ /g, '')
  update(next)
  if (next.length >= props.length) {
    inputs[props.length - 1]?.blur()
    emit('submit')
  } else {
    focus(next.length)
  }
}

const onKeydown = (event: KeyboardEvent, index: number) => {
  if (event.key === 'Backspace' && !(event.target as HTMLInputElement).value && index > 0) {
    event.preventDefault()
    update(props.modelValue.slice(0, index - 1))
    focus(index - 1)
  } else if (event.key === 'ArrowLeft') {
    focus(index - 1)
  } else if (event.key === 'ArrowRight') {
    focus(index + 1)
  } else if (event.key === 'Enter') {
    emit('submit')
  }
}

const onPaste = (event: ClipboardEvent) => {
  const text = clean(event.clipboardData?.getData('text') ?? '')
  if (!text) return
  update(text)
  if (text.length >= props.length) emit('submit')
  else focus(text.length)
}
</script>
