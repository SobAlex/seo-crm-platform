<script setup lang="ts">
const year = defineModel<number>({ required: true })

const props = withDefaults(defineProps<{
  min?: number
  max?: number
}>(), {
  min: 2020,
  max: new Date().getFullYear() + 10
})

function step(delta: number) {
  const next = year.value + delta
  if (next < props.min || next > props.max) return
  year.value = next
}
</script>

<template>
  <div class="inline-flex items-center gap-1 rounded-full bg-zinc-100 p-1 shrink-0">
    <button
      type="button"
      class="w-7 h-7 rounded-full inline-flex items-center justify-center text-zinc-600 hover:bg-white hover:text-zinc-900 transition disabled:opacity-40 disabled:cursor-not-allowed"
      :disabled="year <= min"
      aria-label="Предыдущий год"
      @click="step(-1)"
    >
      <svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" d="M10 3.5L5.5 8l4.5 4.5" /></svg>
    </button>
    <span class="px-2.5 text-sm font-semibold tabular-nums text-zinc-900 select-none">{{ year }}</span>
    <button
      type="button"
      class="w-7 h-7 rounded-full inline-flex items-center justify-center text-zinc-600 hover:bg-white hover:text-zinc-900 transition disabled:opacity-40 disabled:cursor-not-allowed"
      :disabled="year >= max"
      aria-label="Следующий год"
      @click="step(1)"
    >
      <svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" d="M6 3.5L10.5 8 6 12.5" /></svg>
    </button>
  </div>
</template>
