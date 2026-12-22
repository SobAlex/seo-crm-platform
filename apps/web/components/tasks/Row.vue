<script setup lang="ts">
// Строка задачи в табличном списке с поддержкой вложенных подзадач и реальных ФИО.
import { TASK_PROJECTS, displayPersonName, dueOf, stepsOf, type BoardTask, type DueTone } from '~/types/tasks'

const props = withDefaults(defineProps<{
  task: BoardTask
  me: string
  selected: boolean
  columns: string[]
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
const emit = defineEmits<{ toggle: [on: boolean]; toggleChildren: []; duplicate: []; remove: [] }>()

const TONE: Record<DueTone, string> = {
  wait: 'text-sky-700',
  none: 'text-zinc-400',
  done: 'text-zinc-400',
  over: 'text-red-600',
  soon: 'text-amber-700',
  ok: 'text-zinc-600'
}
const NAMED_HEX: Record<string, string> = {
  sky: '#0ea5e9', indigo: '#6366f1', violet: '#8b5cf6', emerald: '#10b981',
  teal: '#14b8a6', amber: '#f59e0b', orange: '#f97316', pink: '#ec4899',
  rose: '#f43f5e', blue: '#3b82f6', cyan: '#06b6d4', slate: '#64748b', zinc: '#71717a'
}

const dd = computed(() => dueOf(props.task))
const assigneeLabel = computed(() => displayPersonName(props.task.assignee, props.task.assigneeName))
const workflowStageLabel = computed(() => {
  if (props.task.workflowStatusName) return props.task.workflowStatusName
  if (props.task.stage != null) return stepsOf(props.task)?.[props.task.stage] ?? ''
  return ''
})
const stageDotColor = computed(() => {
  const raw = props.task.dirColor
  if (!raw) return ''
  return raw.startsWith('#') ? raw : (NAMED_HEX[raw] ?? '')
})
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
    <template v-for="key in columns" :key="key">
      <td v-if="key === 'select'" class="pl-4 pr-2 py-3.5 w-10 align-middle">
        <input
          type="checkbox"
          :checked="selected"
          class="w-4 h-4 rounded border-zinc-300 accent-[#0071e3] cursor-pointer"
          :aria-label="`Выбрать задачу ${task.title}`"
          @change="emit('toggle', ($event.target as HTMLInputElement).checked)"
        >
      </td>
      <td v-else-if="key === 'name'" :class="[TD, isSubtask && 'pl-8']">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span v-if="isSubtask" class="text-zinc-400 font-medium select-none" aria-hidden="true">↳</span>
          <NuxtLink :to="`/tasks/${task.id}`" class="font-medium hover:underline">{{ task.title }}</NuxtLink>
          <TasksTags :task="task" :me="me" />
          <TasksStatusChip v-if="isSubtask" :status="task.status" :returned="task.returned" />
        </div>
        <div v-if="(subtaskStats && subtaskStats.total > 0) || workflowStageLabel" class="flex flex-wrap items-center gap-1.5 mt-1">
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
          <span
            v-if="workflowStageLabel"
            class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-zinc-100 text-[11px] font-medium text-zinc-600"
          >
            <span v-if="stageDotColor" class="w-1.5 h-1.5 rounded-full shrink-0" :style="{ backgroundColor: stageDotColor }" />
            <span>{{ workflowStageLabel }}</span>
          </span>
        </div>
        <div v-if="orphanedSubtask && task.parent" class="text-[11px] text-zinc-400 mt-0.5">
          Подзадача от: <NuxtLink :to="`/tasks/${task.parent.id}`" class="hover:text-zinc-600 hover:underline">{{ task.parent.title }}</NuxtLink>
        </div>
      </td>
      <td v-else-if="key === 'project'" :class="[TD, 'whitespace-nowrap']"><NuxtLink :to="`/tasks?project=${task.project}`" class="hover:underline">{{ task.projectLabel || TASK_PROJECTS[task.project] || 'Проект' }}</NuxtLink></td>
      <td v-else-if="key === 'assignee'" :class="TD">
        <span class="flex items-center gap-2"><TasksAvatars :task="task" /><span class="whitespace-nowrap" :class="assigneeLabel === 'Не назначен' ? 'text-zinc-400' : 'text-ink'">{{ assigneeLabel }}</span><span v-if="task.co.length" class="text-xs text-zinc-500 tabular-nums">· Соисполнителей {{ task.co.length }}</span></span>
      </td>
      <td v-else-if="key === 'deadline'" :class="[TD, 'whitespace-nowrap tabular-nums']">
        <div class="font-medium" :class="TONE[dd.tone]">{{ dd.text }}</div>
        <div v-if="dd.sub" class="text-[11px]" :class="TONE[dd.tone]">{{ dd.sub }}</div>
      </td>
      <td v-else-if="key === 'time'" :class="[TD, 'whitespace-nowrap tabular-nums']">{{ task.plannedHours ?? 0 }} / {{ task.actualHours ?? 0 }} ч</td>
      <td v-else-if="key === 'actions'" :class="TD"><TasksActions :task="task" @duplicate="emit('duplicate')" @remove="emit('remove')" /></td>
    </template>
  </tr>
</template>
