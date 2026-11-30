<script setup lang="ts">
// Карточка задачи на Канбан-доске (перетаскивается между колонками).
import { TASK_PROJECTS, displayPersonName, dueOf, type BoardTask, type DueTone } from '~/types/tasks'

const props = defineProps<{
  task: BoardTask
  me: string
  /** Доска по этапам направления: вместо направления показываем статус. */
  local?: boolean
  dragging?: boolean
  canDelete?: boolean
}>()
const emit = defineEmits<{ dragstart: [e: DragEvent]; dragend: []; remove: [] }>()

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
    draggable="true"
    :data-card="task.id"
    class="group bg-white rounded-xl shadow-card p-3 cursor-grab active:cursor-grabbing hover:shadow-md transition"
    :class="dragging && 'opacity-40'"
    @dragstart="emit('dragstart', $event)"
    @dragend="emit('dragend')"
  >
    <div class="flex items-start gap-2">
      <NuxtLink :to="`/tasks/${task.id}`" draggable="false" class="flex-1 min-w-0 text-sm font-medium leading-snug hover:underline break-words">{{ task.title }}</NuxtLink>
      <TasksReportMark v-if="task.report" on class="shrink-0 mt-0.5" />
      <button
        v-if="canDelete"
        type="button"
        title="Удалить задачу"
        aria-label="Удалить задачу"
        class="shrink-0 p-1 -mr-1 -mt-0.5 rounded-lg text-zinc-400 hover:text-red-600 hover:bg-red-50 opacity-0 group-hover:opacity-100 focus:opacity-100 transition"
        @click.stop="emit('remove')"
      >
        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
        </svg>
      </button>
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
        <span
          v-if="subtaskCount > 0"
          class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-zinc-100 text-[11px] font-medium text-zinc-600 tabular-nums shrink-0"
          :title="`Подзадачи: ${subtaskDone} из ${subtaskCount} приняты`"
        >
          <svg class="w-3 h-3 text-zinc-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
          {{ subtaskDone }}/{{ subtaskCount }}
        </span>
      </div>
      <span class="px-1.5 py-0.5 rounded-md text-[11px] font-medium tabular-nums shrink-0" :class="PILL[dd.tone]" :title="dd.sub || 'Дедлайн'">{{ dd.text }}{{ overdue }}</span>
    </div>
    <div v-if="task.status === 'review'" class="mt-2.5 pt-2.5 border-t border-zinc-100 text-[11px] text-zinc-500">Принимает{{ task.acceptor ? ': ' + displayPersonName(task.acceptor) : ' постановщик' }}</div>
  </article>
</template>
