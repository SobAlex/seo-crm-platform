<script setup lang="ts">
// Вкладка «Бизнес-процессы»: этапы процессов из БД, создание, редактирование, настройка статусов и удаление.
import { TIP_DELETE, TIP_MANAGE, count } from '~/types/templates'
import type { WorkflowItem } from './WorkflowFormModal.vue'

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

defineProps<{
  workflows: WorkflowItem[]
  flash?: string
}>()
const emit = defineEmits<{
  create: []
  edit: [workflow: WorkflowItem]
  configure: [workflow: WorkflowItem]
  remove: [workflow: WorkflowItem]
  duplicate: [id: string]
}>()

const { can } = useRole()
const { confirm } = useConfirm()

function hexColor(raw?: string) {
  if (!raw) return '#64748b'
  return raw.startsWith('#') ? raw : (NAMED_HEX[raw] ?? '#64748b')
}

const edge = (i: number, n: number) => (i === 0 ? 'Начальный' : i === n - 1 ? 'Завершающий' : '')

async function askRemove(wf: WorkflowItem) {
  if (!(await confirm({
    title: `Удалить бизнес-процесс «${wf.name}»?`,
    text: 'Если процесс используют задачи, сначала назначьте им другой процесс.',
    ok: 'Удалить'
  }))) return
  emit('remove', wf)
}
</script>

<template>
  <div>
    <div class="mb-4 rounded-2xl bg-white shadow-card px-4 lg:px-5 py-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-zinc-500">
      <span class="font-medium text-zinc-900">Глобальный цикл задачи</span>
      <span class="inline-flex items-center gap-1.5 flex-wrap">Запланирована <span aria-hidden="true">→</span> <b class="font-medium text-zinc-700">В работе</b> <span aria-hidden="true">→</span> На проверке <span aria-hidden="true">→</span> <b class="font-medium text-zinc-700">Принята</b></span>
    </div>

    <div class="flex flex-col gap-3">
      <p v-if="!workflows.length" class="px-4 py-8 rounded-2xl bg-white shadow-card text-sm text-zinc-500">Бизнес-процессов пока нет.</p>
      <section
        v-for="wf in workflows"
        :key="wf.id"
        class="bg-white rounded-2xl shadow-card p-4 lg:p-5"
        :class="wf.name === flash && 'ring-2 ring-accent/20'"
      >
        <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div class="flex items-center gap-2 min-w-0">
            <span class="w-2.5 h-2.5 rounded-full shrink-0" :style="{ backgroundColor: hexColor(wf.color) }" />
            <h3 class="text-sm font-semibold tracking-tight truncate">{{ wf.name }}</h3>
            <span class="text-xs text-zinc-500 tabular-nums shrink-0">{{ count(wf.statuses.length, ['этап', 'этапа', 'этапов']) }}</span>
          </div>
          <div class="flex flex-wrap items-center gap-3 text-xs">
            <TemplatesAct :allowed="can('workflows.manage')" :tip="TIP_MANAGE" class="text-zinc-500 hover:text-zinc-900 transition" @click="emit('edit', wf)">Редактировать</TemplatesAct>
            <TemplatesAct :allowed="can('workflows.manage')" :tip="TIP_MANAGE" class="text-zinc-500 hover:text-zinc-900 transition" @click="emit('duplicate', wf.id)">Дублировать</TemplatesAct>
            <TemplatesAct :allowed="can('workflows.manage')" :tip="TIP_DELETE" class="text-zinc-500 hover:text-red-600 transition" @click="askRemove(wf)">Удалить</TemplatesAct>
            <TemplatesAct :allowed="can('workflows.manage')" :tip="TIP_MANAGE" class="px-3.5 py-1.5 rounded-full bg-white border border-zinc-200 text-sm font-medium text-zinc-900 hover:bg-zinc-50 transition" @click="emit('configure', wf)">Настроить</TemplatesAct>
          </div>
        </div>
        <ol class="grid grid-cols-2 sm:flex sm:items-stretch gap-2" :aria-label="`Этапы: ${wf.name}`">
          <li v-for="(st, i) in wf.statuses" :key="`${wf.id}-${i}`" class="flex items-center gap-2 sm:flex-1 min-w-0">
            <div
              class="flex-1 min-w-0 rounded-xl px-3 py-2 ring-1"
              :class="edge(i, wf.statuses.length) ? 'bg-zinc-50/90 ring-zinc-200' : 'bg-zinc-50 ring-zinc-100'"
            >
              <div class="flex items-center justify-between gap-2 text-[10px] font-semibold tabular-nums text-zinc-500">
                <span>{{ i + 1 }}</span>
                <span v-if="edge(i, wf.statuses.length)" class="font-medium truncate" :style="{ color: hexColor(wf.color) }">{{ edge(i, wf.statuses.length) }}</span>
              </div>
              <div class="text-sm font-medium text-zinc-800 truncate">{{ st }}</div>
            </div>
            <svg v-if="i < wf.statuses.length - 1" class="hidden sm:block w-3.5 h-3.5 shrink-0 text-zinc-300" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M9 5l7 7-7 7" /></svg>
          </li>
        </ol>
      </section>
      <AccessGate :allowed="can('workflows.manage')" :tip="TIP_MANAGE" block>
        <button
          type="button"
          :disabled="!can('workflows.manage')"
          :data-deny-tip="can('workflows.manage') ? undefined : TIP_MANAGE"
          class="w-full px-4 py-3 rounded-2xl border border-dashed border-zinc-300 text-sm text-zinc-500 hover:text-zinc-900 hover:border-zinc-400 transition disabled:opacity-50 disabled:cursor-not-allowed"
          @click="emit('create')"
        >+ Создать бизнес-процесс</button>
      </AccessGate>
    </div>
  </div>
</template>
