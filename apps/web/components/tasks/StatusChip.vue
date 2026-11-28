<script setup lang="ts">
// Статусный бейдж задачи на основе SharedStatusBadge.
import { STATUS_NAME, type TaskStatus } from '~/types/tasks'

defineProps<{ status: TaskStatus; extra?: string }>()

const CLS: Record<TaskStatus, string> = {
  planned: 'bg-zinc-100 text-zinc-700',
  progress: 'bg-blue-50 text-blue-700',
  review: 'bg-amber-50 text-amber-700',
  waiting: 'bg-violet-50 text-violet-700',
  done: 'bg-emerald-50 text-emerald-700'
}
</script>

<template>
  <SharedStatusBadge :label="STATUS_NAME[status]" :badge-class="CLS[status]" /><span v-if="extra" class="ml-1.5 text-xs text-zinc-500 tabular-nums whitespace-nowrap">{{ extra }}</span>
</template>
