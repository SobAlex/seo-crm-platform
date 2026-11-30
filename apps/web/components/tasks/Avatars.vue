<script setup lang="ts">
// Исполнитель (тёмный) и соисполнители с реальным ФИО без утечки CUID.
import { displayPersonInitials, displayPersonName, personInitials, personName, type BoardTask } from '~/types/tasks'

const props = defineProps<{ task: BoardTask; size?: 'sm' }>()
const sz = computed(() => (props.size === 'sm' ? 'w-6 h-6 text-[9px]' : 'w-7 h-7 text-[10px]'))
const name = computed(() => displayPersonName(props.task.assignee, props.task.assigneeName))
const initials = computed(() => displayPersonInitials(props.task.assignee, props.task.assigneeName))
const hasAssignee = computed(() => Boolean(props.task.assigneeName?.trim() || props.task.assignee))
</script>

<template>
  <span class="flex -space-x-1.5">
    <span
      v-if="hasAssignee"
      class="rounded-full bg-zinc-900 text-white font-semibold flex items-center justify-center shrink-0 ring-2 ring-white"
      :class="sz"
      :title="'Исполнитель: ' + name"
    >{{ initials }}</span>
    <span v-else class="rounded-full bg-zinc-100 text-zinc-400 font-semibold flex items-center justify-center shrink-0 ring-2 ring-white" :class="sz" title="Исполнитель не назначен">—</span>
    <span v-for="id in task.co" :key="id" class="rounded-full bg-zinc-200 text-zinc-700 font-semibold flex items-center justify-center shrink-0 ring-2 ring-white" :class="sz" :title="'Соисполнитель: ' + personName(id)">{{ personInitials(id) }}</span>
  </span>
</template>
