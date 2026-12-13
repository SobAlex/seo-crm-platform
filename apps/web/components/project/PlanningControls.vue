<script setup lang="ts">
const props = defineProps<{
  projectId: string
  mode: 'roadmap' | 'month'
  month: string
  stages: { id: string; title: string; periodMonth: string; sortOrder: number; items: { id: string; title: string; hours: number; sortOrder: number }[] }[]
  freeTasks: { id: string; title: string }[]
  activePlan: string | null
  activePlanId?: string | null
}>()
const emit = defineEmits<{ changed: [] }>()
const { can } = useRole()
const notify = useNotify()
const { confirm } = useConfirm()
const base = computed(() => '/api/projects/' + encodeURIComponent(props.projectId))
const maps = ref<{ id: string; defaultWorkflowId: string | null; archivedAt: string | null; createdAt: string; _count: { stages: number } }[]>([])
const templates = ref<{ id: string; name: string }[]>([])
const workflows = ref<{ id: string; name: string }[]>([])
const workflow = ref('')
const template = ref('')
const modifying = ref(false)
const selectedTask = ref('')
const planName = ref('')
const stage = ref<{ id?: string; title: string; month: string; sortOrder?: number } | null>(null)
const work = ref<{ id: string; title: string; hours: number; sortOrder: number } | null>(null)
const hours = ref<{ plannedHours: string; availableHours: string | null; spentHours: string | null; remainingHours: string | null; exceedsBudget: boolean | null } | null>(null)
const activeRoadmap = computed(() => maps.value.find(map => !map.archivedAt))
const lastArchived = computed(() => maps.value.find(map => map.archivedAt))

async function loadMaps() {
  try {
    const [roadmaps, options, workflowOptions] = await Promise.all([
      crmFetch<typeof maps.value>(base.value + '/roadmap'),
      can('project.apply_template') ? crmFetch<typeof templates.value>('/api/templates/roadmaps') : [],
      can('project.update') ? crmFetch<typeof workflows.value>('/api/templates/workflows') : []
    ])
    maps.value = roadmaps
    templates.value = options
    workflows.value = workflowOptions
    workflow.value = activeRoadmap.value?.defaultWorkflowId ?? ''
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

async function loadHours() {
  if (props.mode !== 'month' || !can('finance.hours.view')) return
  const month = props.month
  try {
    const summary = await crmFetch<NonNullable<typeof hours.value>>(base.value + '/monthly-plans/' + month + '/hours')
    if (props.month === month) hours.value = summary
  } catch (error) {
    if (props.month === month) notify(apiErrorMessage(error), 'error')
  }
}
watch(() => [props.month, props.activePlan] as const, () => { hours.value = null; void loadHours() })
onMounted(() => { if (props.mode === 'roadmap') void loadMaps(); else void loadHours() })

async function act(path: string, body?: Record<string, unknown>, method: 'POST' | 'PATCH' = 'POST') {
  if (modifying.value) return false
  modifying.value = true
  try {
    await crmFetch(base.value + path, { method, body })
    if (props.mode === 'roadmap') await loadMaps()
    else await loadHours()
    emit('changed')
    notify('Изменения сохранены', 'success')
    return true
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
    return false
  } finally {
    modifying.value = false
  }
}

async function createMap() {
  if (activeRoadmap.value && !await confirm({
    title: 'Заменить рабочую карту?',
    text: 'Текущая карта будет в архиве. Задачи и история сохранятся.',
    ok: 'Заменить'
  })) return
  await act('/roadmap', { templateId: template.value || undefined, replace: Boolean(activeRoadmap.value) })
}

async function refreshMaps() {
  await loadMaps()
  emit('changed')
}

async function saveStage() {
  if (!stage.value) return
  const { id, ...body } = stage.value
  if (await act('/roadmap-stages' + (id ? '/' + id : ''), body, id ? 'PATCH' : 'POST')) stage.value = null
}

async function saveWork() {
  if (!work.value) return
  const { id, ...body } = work.value
  if (await act('/roadmap-items/' + id, body, 'PATCH')) work.value = null
}
</script>

<template>
  <section class="rounded-2xl bg-white shadow-card p-4 space-y-3">
    <template v-if="mode === 'roadmap'">
      <div v-if="can('project.apply_template')" class="flex flex-wrap items-end gap-2">
        <UiField label="Источник рабочей карты">
          <USelect v-model="template" :options="[{ value: '', label: 'Пустая карта' }, ...templates.map(item => ({ value: item.id, label: item.name }))]" />
        </UiField>
        <UButton color="white" :disabled="modifying" @click="createMap">{{ activeRoadmap ? 'Заменить карту' : 'Создать карту' }}</UButton>
        <SharedLifecycleActions v-if="activeRoadmap" kind="roadmap" :record-id="activeRoadmap.id" @changed="refreshMaps" />
        <UButton v-else-if="lastArchived" color="white" :disabled="modifying"
          @click="act('/roadmap/' + lastArchived.id + '/restore')">Восстановить последнюю</UButton>
      </div>
      <div v-if="can('project.update')" class="flex flex-wrap gap-2">
        <UButton color="white" @click="stage = { title: '', month }">Добавить этап</UButton>
        <UButton v-for="item in stages" :key="item.id" variant="ghost" color="gray"
          @click="stage = { id: item.id, title: item.title, month: item.periodMonth.slice(0, 7), sortOrder: item.sortOrder }">{{ item.title }} · изменить</UButton>
      </div>
      <div v-if="activeRoadmap && can('project.update')" class="flex flex-wrap items-end gap-2">
        <UiField label="Процесс задач карты по умолчанию">
          <USelect v-model="workflow" :options="[{ value: '', label: 'Без процесса' }, ...workflows.map(item => ({ value: item.id, label: item.name }))]" />
        </UiField>
        <UButton color="white" :disabled="modifying || (workflow || null) === activeRoadmap.defaultWorkflowId"
          @click="act('/roadmap/' + activeRoadmap.id + '/workflow', { workflowId: workflow || null }, 'PATCH')">Сохранить процесс</UButton>
      </div>
      <form v-if="stage" class="grid gap-3 sm:grid-cols-3" @submit.prevent="saveStage">
        <UiField label="Этап" req><UInput v-model="stage.title" required /></UiField>
        <UiField label="Месяц"><UInput v-model="stage.month" type="month" required /></UiField>
        <UiField label="Порядок"><UInput :model-value="stage.sortOrder" type="number" min="0" @update:model-value="value => { if (stage) stage.sortOrder = value === '' ? undefined : Number(value) }" /></UiField>
        <div class="flex gap-2">
          <UButton type="submit" :disabled="modifying">Сохранить</UButton>
          <UButton color="white" @click="stage = null">Отмена</UButton>
          <SharedLifecycleActions v-if="stage.id" kind="stage" :record-id="stage.id" @changed="stage = null; emit('changed')" />
        </div>
      </form>
      <div v-if="can('project.update')" class="flex flex-wrap gap-2">
        <template v-for="item in stages" :key="item.id">
          <UButton v-for="entry in item.items" :key="entry.id" variant="ghost" color="gray"
            @click="work = { id: entry.id, title: entry.title, hours: entry.hours, sortOrder: entry.sortOrder }">{{ entry.title }} · изменить работу</UButton>
        </template>
      </div>
      <form v-if="work" class="grid gap-3 sm:grid-cols-3" @submit.prevent="saveWork">
        <UiField label="Работа" req><UInput v-model="work.title" required /></UiField>
        <UiField label="Часы"><UInput :model-value="work.hours" type="number" min="0" step="0.01" @update:model-value="value => { if (work) work.hours = Number(value) }" /></UiField>
        <UiField label="Порядок"><UInput :model-value="work.sortOrder" type="number" min="0" @update:model-value="value => { if (work) work.sortOrder = Number(value) }" /></UiField>
        <div class="flex gap-2">
          <UButton type="submit" :disabled="modifying">Сохранить</UButton>
          <UButton color="white" @click="work = null">Отмена</UButton>
          <SharedLifecycleActions kind="work" :record-id="work.id" @changed="work = null; emit('changed')" />
        </div>
      </form>
    </template>
    <template v-else>
      <p v-if="activePlan" class="text-sm font-medium">{{ activePlan }}</p>
      <SharedLifecycleActions v-if="activePlanId && can('project.update')" kind="plan" :record-id="activePlanId" @changed="emit('changed')" />
      <dl v-if="hours" class="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div><dt>План, ч</dt><dd>{{ hours.plannedHours }}</dd></div>
        <div><dt>Доступно, ч</dt><dd>{{ hours.availableHours ?? '—' }}</dd></div>
        <div><dt>Затрачено, ч</dt><dd>{{ hours.spentHours ?? '—' }}</dd></div>
        <div><dt>Остаток, ч</dt><dd>{{ hours.remainingHours ?? '—' }}</dd></div>
      </dl>
      <p v-if="hours?.exceedsBudget" role="status" class="text-sm text-amber-800">План превышает доступное время.</p>
      <div v-if="can('project.update')" class="flex flex-wrap items-end gap-2">
        <template v-if="!activePlan">
          <UiField label="Название плана"><UInput v-model="planName" placeholder="План месяца" /></UiField>
          <UButton color="white" :disabled="modifying" @click="act('/load-plan-template', { planMonth: month, name: planName })">Создать план</UButton>
        </template>
        <UiField v-if="freeTasks.length" label="Свободная задача">
          <USelect v-model="selectedTask" :options="freeTasks.map(task => ({ value: task.id, label: task.title }))" placeholder="Выберите задачу" />
        </UiField>
        <UButton v-if="freeTasks.length" color="white" :disabled="!selectedTask || modifying"
          @click="act('/monthly-plans/' + month + '/tasks', { taskId: selectedTask }).then(ok => { if (ok) selectedTask = '' })">Прикрепить</UButton>
      </div>
    </template>
  </section>
</template>
