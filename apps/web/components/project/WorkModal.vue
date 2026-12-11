<script setup lang="ts">
// Модалка «+ Работа»: добавляет новую автономную работу в дорожную карту текущего проекта
// (без изменения шаблонов) с возможностью сразу назначить её на календарный месяц.
const open = defineModel<boolean>({ required: true })
const props = defineProps<{
  projectId: string
  stages: { id: string; title: string }[]
  members: { userId: string; name: string }[]
  monthTaskCounts?: Record<string, number>
  defaultMonth?: string
}>()
const emit = defineEmits<{ created: [] }>()

const notify = useNotify()
const { can } = useRole()

const now = new Date()

const saving = ref(false)
const form = ref({
  title: '',
  stageId: '',
  newStageTitle: '',
  hours: '4',
  scheduleNow: false,
  planMonth: '',
  assigneeId: ''
})

watch(open, (isOpen) => {
  if (!isOpen) return
  const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  form.value = {
    title: '',
    stageId: props.stages[0]?.id ?? '',
    newStageTitle: props.stages.length ? '' : 'Дополнительные работы',
    hours: '4',
    scheduleNow: false,
    planMonth: props.defaultMonth || currentKey,
    assigneeId: ''
  }
})

const stageOptions = computed(() => props.stages.map(s => ({ value: s.id, label: s.title })))
const executorOptions = computed(() => [
  { value: '', label: 'Не назначен' },
  ...props.members.map(m => ({ value: m.userId, label: m.name }))
])

async function submit() {
  if (!form.value.title.trim()) {
    notify('Укажите название работы', 'error')
    return
  }
  saving.value = true
  try {
    await crmFetch(`/api/projects/${props.projectId}/roadmap-items`, {
      method: 'POST',
      credentials: 'include',
      body: {
        stageId: form.value.stageId || undefined,
        newStageTitle: !form.value.stageId ? form.value.newStageTitle.trim() || undefined : undefined,
        title: form.value.title.trim(),
        hours: Number(form.value.hours) || 0,
        planMonth: form.value.scheduleNow ? form.value.planMonth : undefined,
        assigneeId: form.value.scheduleNow && form.value.assigneeId ? form.value.assigneeId : undefined
      }
    })
    open.value = false
    notify(form.value.scheduleNow ? 'Работа добавлена в карту и запланирована' : 'Работа добавлена в дорожную карту', 'success')
    emit('created')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiSheet
    v-model="open"
    title="Новая работа в дорожную карту"
    subtitle="Добавится только в дорожную карту этого проекта, шаблоны не изменяются"
    :submit="saving ? 'Добавление…' : 'Добавить работу'"
    :submit-allowed="can('task.create') && !saving"
    manual
    @submit="submit"
  >
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <UiField label="Название работы" class="md:col-span-2" req>
        <UInput v-model="form.title" required placeholder="Например, Настройка микроразметки каталога" />
      </UiField>
      <UiField v-if="stageOptions.length" label="Направление дорожной карты">
        <USelect v-model="form.stageId" :options="stageOptions" />
      </UiField>
      <UiField v-else label="Название направления">
        <UInput v-model="form.newStageTitle" placeholder="Дополнительные работы" />
      </UiField>
      <UiField label="Плановые часы">
        <UInput v-model="form.hours" type="number" step="0.25" min="0" class="tabular-nums" />
      </UiField>
    </div>

    <div class="mt-4 pt-4 border-t border-zinc-100 space-y-4">
      <label class="inline-flex items-center gap-2.5 text-sm text-zinc-800 cursor-pointer">
        <input
          v-model="form.scheduleNow"
          type="checkbox"
          class="w-4 h-4 rounded border-zinc-300 text-accent focus:ring-accent accent-accent"
        >
        <span>Сразу запланировать в календарный месяц</span>
      </label>

      <div v-if="form.scheduleNow" class="grid grid-cols-1 gap-4 pt-1">
        <UiSingleMonthPicker
          v-model="form.planMonth"
          :counts-by-month="monthTaskCounts"
          class="col-span-full"
        />
        <UiField label="Исполнитель">
          <USelect v-model="form.assigneeId" :options="executorOptions" />
        </UiField>
      </div>
    </div>
  </UiSheet>
</template>
