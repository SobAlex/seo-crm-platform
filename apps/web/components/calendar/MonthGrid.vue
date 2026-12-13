<script setup lang="ts">
import { CALENDAR_KINDS, type CalendarEvent } from '~/types/calendar'

defineProps<{
  cells: { key: string; number: number; current: boolean; events: CalendarEvent[] }[]
  selected: string
  today: string
}>()
const emit = defineEmits<{ select: [date: string] }>()
const week = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
</script>

<template>
  <div class="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
    <div class="grid grid-cols-7 border-b border-zinc-200 text-center text-xs text-zinc-600">
      <span v-for="day in week" :key="day" class="py-2">{{ day }}</span>
    </div>
    <div class="grid grid-cols-7 gap-px bg-zinc-100">
      <button v-for="day in cells" :key="day.key" type="button"
        class="min-w-0 px-1 py-2 text-left align-top hover:bg-orange-50 focus-visible:z-10 focus-visible:outline-accent md:min-h-24 md:px-2"
        :class="selected === day.key ? 'bg-orange-50' : day.current ? 'bg-white' : 'bg-zinc-50 text-zinc-500'"
        :aria-label="`${day.key}, событий ${day.events.length}`" :aria-pressed="selected === day.key"
        :aria-current="today === day.key ? 'date' : undefined" @click="emit('select', day.key)">
        <span class="flex h-7 w-7 items-center justify-center rounded-full text-xs"
          :class="today === day.key ? 'bg-accent font-semibold text-white' : ''">{{ day.number }}</span>
        <span v-if="day.events.length" class="block min-h-4 text-center text-[10px] font-semibold text-orange-800 md:hidden">
          {{ day.events.length }}
        </span>
        <span v-for="entry in day.events.slice(0, 2)" :key="entry.kind + entry.id"
          :title="CALENDAR_KINDS[entry.kind] + ' · ' + entry.title"
          class="mt-1 hidden truncate rounded bg-zinc-100 px-1 text-xs leading-5 md:block">{{ entry.title }}</span>
        <span v-if="day.events.length > 2" class="mt-1 hidden text-xs text-zinc-600 md:block">+{{ day.events.length - 2 }}</span>
      </button>
    </div>
  </div>
</template>
