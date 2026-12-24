<script setup lang="ts">
import { STATUS_NAME, type TaskStatus } from '~/types/tasks'

const props = defineProps<{ status: TaskStatus; returned?: boolean }>()

const classes: Record<TaskStatus, string> = {
  planned: 'bg-zinc-100 text-zinc-700',
  progress: 'bg-blue-50 text-blue-700',
  review: 'bg-amber-50 text-amber-700',
  waiting: 'bg-sky-50 text-sky-700',
  done: 'bg-emerald-50 text-emerald-700'
}
const rework = computed(() => props.status === 'progress' && props.returned)
const label = computed(() => rework.value ? 'На доработке' : STATUS_NAME[props.status])
const badgeClass = computed(() => rework.value ? 'bg-orange-50 text-orange-700' : classes[props.status])
</script>

<template>
  <SharedStatusBadge :label="label" :badge-class="badgeClass" />
</template>
