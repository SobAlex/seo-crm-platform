<script setup lang="ts">
// Карточка задачи на Канбан-доске (перетаскивается между колонками).
import { TASK_PROJECTS, displayPersonName, dueOf, type BoardTask, type DueTone } from '~/types/tasks'

const props = defineProps<{
  task: BoardTask
  me: string
  /** Доска по этапам направления: вместо направления показываем статус. */
  local?: boolean
  dragging?: boolean
  canDrag?: boolean
}>()
const emit = defineEmits<{ dragstart: [e: DragEvent]; dragend: []; duplicate: []; remove: [] }>()

const PILL: Record<DueTone, string> = {
  wait: 'bg-sky-50 text-sky-700',
  none: 'bg-zinc-100 text-zinc-500',
  done: 'bg-zinc-100 text-zinc-500',
  over: 'bg-red-50 text-red-700',
  soon: 'bg-amber-50 text-amber-700',
  ok: 'bg-zinc-100 text-zinc-600'
}

const dd = computed(() => dueOf(props.task))
const overdue = computed(() => (dd.value.sub?.startsWith('просрочена') ? ' · ' + dd.value.sub.replace('просрочена ', '−') : ''))
const subtaskCount = computed(() => props.task.subtasks?.length ?? 0)
const subtaskDone = computed(() => props.task.subtasks?.filter(s => s.status === 'DONE').length ?? 0)
</script>

<template>
  <article
    :draggable="canDrag"
    :data-card="task.id"
    class="group bg-white rounded-xl shadow-card p-3 hover:shadow-md transition"
    :class="[dragging && 'opacity-40', canDrag && 'cursor-grab active:cursor-grabbing']"
    @dragstart="emit('dragstart', $event)"
    @dragend="emit('dragend')"
  >
    <div class="flex items-start gap-2">
      <NuxtLink :to="`/tasks/${task.id}`" draggable="false" class="flex-1 min-w-0 text-sm font-medium leading-snug hover:underline break-words">{{ task.title }}</NuxtLink>
      <TasksReportMark v-if="task.report" on class="shrink-0 mt-0.5" />
      <TasksActions :task="task" @duplicate="emit('duplicate')" @remove="emit('remove')" />
    </div>
    <div class="text-xs text-zinc-500 mt-1 truncate">{{ task.projectLabel || TASK_PROJECTS[task.project] || 'Проект' }}</div>
    <div class="flex flex-wrap gap-1 mt-2 min-w-0">
      <TasksStatusChip v-if="local" :status="task.status" :returned="task.returned" />
      <TasksDirBadge v-else :task="task" />
      <TasksTags :task="task" :me="me" />
    </div>
    <div class="flex items-center justify-between gap-2 mt-3">
      <div class="flex items-center gap-2 min-w-0">
        <TasksAvatars :task="task" size="sm" />
        <span class="text-xs text-zinc-600 truncate">{{ displayPersonName(task.assignee, task.assigneeName) }}</span>
        <span
          v-if="subtaskCount > 0"
          class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-zinc-100 text-[11px] font-medium text-zinc-600 tabular-nums shrink-0"
          :title="`Подзадачи: ${subtaskDone} из ${subtaskCount} завершены`"
        >
          <svg class="w-3 h-3 text-zinc-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
          {{ subtaskDone }}/{{ subtaskCount }}
        </span>
      </div>
      <span class="px-1.5 py-0.5 rounded-md text-[11px] font-medium tabular-nums shrink-0" :class="PILL[dd.tone]" :title="dd.sub || 'Дедлайн'">{{ dd.text }}{{ overdue }}</span>
    </div>
    <p v-if="task.plannedHours || task.actualHours" class="mt-1 text-xs text-zinc-500">{{ task.plannedHours || 0 }} / {{ task.actualHours || 0 }} ч</p>
    <div v-if="task.status === 'review'" class="mt-2.5 pt-2.5 border-t border-zinc-100 text-[11px] text-zinc-500">Принимает{{ task.acceptor ? ': ' + displayPersonName(task.acceptor) : ' постановщик' }}</div>
  </article>
</template>
