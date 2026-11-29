<script setup lang="ts">
import { MONTHS_SHORT } from '~/constants/directory'

const modelValue = defineModel<string>({ required: true })

const props = withDefaults(defineProps<{
  label?: string
  required?: boolean
  countsByMonth?: Record<string, number>
  hint?: string
}>(), {
  label: 'Календарный месяц',
  required: true,
  countsByMonth: undefined,
  hint: undefined
})

const curDate = new Date()
const curYear = curDate.getFullYear()
const MIN_YEAR = 2020
const MAX_YEAR = curYear + 10

function parseYear(val: string | undefined): number {
  const match = val?.match(/^(\d{4})-(\d{2})$/)
  const y = match ? Number(match[1]) : curYear
  return Math.min(MAX_YEAR, Math.max(MIN_YEAR, y))
}

const year = ref(parseYear(modelValue.value))

watch(modelValue, (val) => {
  if (!val) return
  year.value = parseYear(val)
})

function monthKey(idx: number): string {
  return `${year.value}-${String(idx + 1).padStart(2, '0')}`
}

function selectMonth(idx: number) {
  modelValue.value = monthKey(idx)
}
</script>

<template>
  <div class="space-y-2.5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <span v-if="label" class="text-xs font-medium text-zinc-700">
        {{ label }}
        <span v-if="required" class="text-red-500">*</span>
      </span>
      <UiYearNav v-model="year" :min="MIN_YEAR" :max="MAX_YEAR" />
    </div>

    <div class="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
      <button
        v-for="(shortLabel, idx) in MONTHS_SHORT"
        :key="`${year}-${idx}`"
        type="button"
        class="h-8 px-1.5 rounded-xl text-xs inline-flex items-center justify-center gap-1 transition tabular-nums whitespace-nowrap"
        :class="modelValue === monthKey(idx)
          ? 'bg-[#0071e3] text-white font-semibold shadow-sm'
          : 'bg-white border border-zinc-200/80 text-zinc-700 hover:border-zinc-300 font-medium'"
        @click="selectMonth(idx)"
      >
        <span>{{ shortLabel }}</span>
        <span
          v-if="countsByMonth?.[monthKey(idx)]"
          class="text-[11px]"
          :class="modelValue === monthKey(idx) ? 'text-white/80 font-normal' : 'text-zinc-400 font-normal'"
        >· {{ countsByMonth[monthKey(idx)] }}</span>
      </button>
    </div>

    <p v-if="hint" class="text-xs text-zinc-500">{{ hint }}</p>
  </div>
</template>
