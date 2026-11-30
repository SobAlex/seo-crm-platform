<script setup lang="ts">
// Строка задачи в табличном списке с поддержкой вложенных подзадач и реальных ФИО.
import { TASK_PROJECTS, displayPersonName, dueOf, isDir, type BoardTask, type DueTone } from '~/types/tasks'

const props = withDefaults(defineProps<{
  task: BoardTask
  me: string
  selected: boolean
  isSubtask?: boolean
  orphanedSubtask?: boolean
  subtaskStats?: { done: number; total: number } | null
  subtasksExpanded?: boolean
}>(), {
  isSubtask: false,
  orphanedSubtask: false,
  subtaskStats: null,
  subtasksExpanded: true
})
const emit = defineEmits<{ toggle: [on: boolean]; toggleChildren: [] }>()

const TONE: Record<DueTone, string> = {
  wait: 'text-sky-700',
  none: 'text-zinc-400',
  done: 'text-zinc-400',
  over: 'text-red-600',
  soon: 'text-amber-700',
  ok: 'text-zinc-600'
}

const dd = computed(() => dueOf(props.task))
const extra = computed(() => (props.task.status === 'review' && props.task.reviewDays ? props.task.reviewDays + ' дн.' : ''))
const assigneeLabel = computed(() => displayPersonName(props.task.assignee, props.task.assigneeName))
const TD = 'px-4 py-3.5 text-xs text-ink align-middle'
</script>

<template>
  <tr
    :data-row="task.id"
    class="border-b border-black/[0.04] hover:bg-black/[0.015] transition-colors duration-100"
    :class="[
      selected && 'bg-accent/5',
      isSubtask && !selected && 'bg-zinc-50/70'
    ]"
  >
    <td class="pl-4 pr-2 py-3.5 w-10 align-middle">
      <input
        type="checkbox"
        :checked="selected"
        class="w-4 h-4 rounded border-zinc-300 accent-[#0071e3] cursor-pointer"
        :aria-label="`Выбрать задачу ${task.title}`"
        @change="emit('toggle', ($event.target as HTMLInputElement).checked)"
      >
    </td>
    <td :class="[TD, isSubtask && 'pl-8']">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span v-if="isSubtask" class="text-zinc-400 font-medium select-none" aria-hidden="true">↳</span>
        <NuxtLink :to="`/tasks/${task.id}`" class="font-medium hover:underline">{{ task.title }}</NuxtLink>
        <button
          v-if="subtaskStats && subtaskStats.total > 0"
          type="button"
          class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-zinc-100 hover:bg-zinc-200 text-[11px] font-medium text-zinc-600 tabular-nums transition"
          :aria-expanded="subtasksExpanded"
          :title="subtasksExpanded ? 'Свернуть подзадачи' : 'Раскрыть подзадачи'"
          @click="emit('toggleChildren')"
        >
          <span>↳</span>
          <span>{{ subtaskStats.done }}/{{ subtaskStats.total }}</span>
        </button>
        <TasksTags :task="task" :me="me" />
      </div>
      <div v-if="orphanedSubtask && task.parent" class="text-[11px] text-zinc-400 mt-0.5">
        Подзадача от: <NuxtLink :to="`/tasks/${task.parent.id}`" class="hover:text-zinc-600 hover:underline">{{ task.parent.title }}</NuxtLink>
      </div>
    </td>
    <td :class="[TD, 'whitespace-nowrap']"><NuxtLink :to="`/tasks?project=${task.project}`" class="hover:underline">{{ task.projectLabel || TASK_PROJECTS[task.project] || 'Проект' }}</NuxtLink></td>
    <td :class="TD">
      <TasksDirBadge v-if="task.dirName || isDir(task.dir)" :task="task" />
      <span v-else class="text-zinc-400">—</span>
    </td>
    <td :class="[TD, 'whitespace-nowrap']"><TasksStatusChip :status="task.status" :returned="task.returned" :extra="extra" /></td>
    <td :class="TD">
      <span class="flex items-center gap-2"><TasksAvatars :task="task" /><span class="whitespace-nowrap" :class="assigneeLabel === 'Не назначен' ? 'text-zinc-400' : 'text-ink'">{{ assigneeLabel }}</span><span v-if="task.co.length" class="text-xs text-zinc-500 tabular-nums">+{{ task.co.length }}</span></span>
    </td>
    <td :class="[TD, 'whitespace-nowrap tabular-nums']">
      <div class="font-medium" :class="TONE[dd.tone]">{{ dd.text }}</div>
      <div v-if="dd.sub" class="text-[11px]" :class="TONE[dd.tone]">{{ dd.sub }}</div>
    </td>
    <td :class="[TD, 'text-center whitespace-nowrap']">
      <span
        v-if="task.report"
        class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700"
      >{{ task.reportCommentsCount ? `В отчёте · ${task.reportCommentsCount} комм.` : 'В отчёте' }}</span>
      <span
        v-else-if="(task.reportCommentsCount ?? 0) > 0"
        class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-zinc-100 text-zinc-700"
      >{{ task.reportCommentsCount }} комм. в отчёт</span>
      <span v-else class="text-zinc-400">—</span>
    </td>
  </tr>
</template>
