<script setup lang="ts">
// dirBadge() из tasks.html: направление (WorkflowCategory) и локальный этап задачи.
import { DIRS, type BoardTask, type DirId } from '~/types/tasks'

const props = defineProps<{ task: BoardTask }>()

const CLS: Record<DirId, { badge: string; dot: string }> = {
  audit: { badge: 'bg-sky-50 text-sky-700 ring-sky-200/60', dot: 'bg-sky-500' },
  semantic: { badge: 'bg-indigo-50 text-indigo-700 ring-indigo-200/60', dot: 'bg-indigo-500' },
  onpage: { badge: 'bg-teal-50 text-teal-700 ring-teal-200/60', dot: 'bg-teal-500' },
  offpage: { badge: 'bg-orange-50 text-orange-700 ring-orange-200/60', dot: 'bg-orange-500' },
  content: { badge: 'bg-pink-50 text-pink-700 ring-pink-200/60', dot: 'bg-pink-500' },
  dev: { badge: 'bg-slate-50 text-slate-700 ring-slate-200/60', dot: 'bg-slate-500' }
}

const NAMED_HEX: Record<string, string> = {
  sky: '#0ea5e9',
  indigo: '#6366f1',
  violet: '#8b5cf6',
  emerald: '#10b981',
  teal: '#14b8a6',
  amber: '#f59e0b',
  orange: '#f97316',
  pink: '#ec4899',
  rose: '#f43f5e',
  blue: '#3b82f6',
  cyan: '#06b6d4',
  slate: '#64748b',
  zinc: '#71717a'
}

function dotColor(raw?: string | null) {
  if (!raw) return '#64748b'
  return raw.startsWith('#') ? raw : (NAMED_HEX[raw] ?? '#64748b')
}

const legacyDir = computed(() => (props.task.dir && props.task.dir in DIRS ? (props.task.dir as DirId) : null))
const dir = computed(() => (legacyDir.value ? DIRS[legacyDir.value] : null))
const stage = computed(() => (dir.value && props.task.stage != null ? dir.value.steps[props.task.stage] : 'не начата'))
</script>

<template>
  <span
    v-if="task.dirName"
    class="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-zinc-100 text-zinc-700 ring-1 ring-inset ring-zinc-200/70 max-w-full min-w-0"
    :title="task.workflowStatusName ? `${task.dirName} · ${task.workflowStatusName}` : task.dirName"
  >
    <span class="w-1.5 h-1.5 rounded-full shrink-0" :style="{ backgroundColor: dotColor(task.dirColor) }" />
    <span class="truncate">{{ task.dirName }}{{ task.workflowStatusName ? ` · ${task.workflowStatusName}` : '' }}</span>
  </span>
  <span v-else-if="!dir || !legacyDir" class="inline-flex items-center px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-zinc-100 text-zinc-500 whitespace-nowrap max-w-full">Без направления</span>
  <span v-else class="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md text-[11px] font-medium ring-1 ring-inset max-w-full min-w-0" :class="CLS[legacyDir].badge">
    <span class="w-1.5 h-1.5 rounded-full shrink-0" :class="CLS[legacyDir].dot" /><span class="truncate">{{ dir.short }} · {{ stage }}</span>
  </span>
</template>
