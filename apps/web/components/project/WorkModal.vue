<script setup lang="ts">
// Окно «Запланировать работу»: создаёт реальную задачу в проекте через POST /api/tasks.
const open = defineModel<boolean>({ required: true })
const props = defineProps<{
  projectId: string
  stages?: { id: string; title: string }[]
  prefill?: { title?: string; stageId?: string; hours?: number } | null
}>()
const emit = defineEmits<{ created: [] }>()

const notify = useNotify()
const { can } = useRole()
const members = ref<{ id: string; name: string }[]>([])
const saving = ref(false)
const form = ref({ title: '', stageId: '', due: '', executor: '', estimate: '4' })

watch(open, async v => {
  if (!v) return
  form.value = {
    title: props.prefill?.title ?? '',
    stageId: props.prefill?.stageId ?? props.stages?.[0]?.id ?? '',
    due: '',
    executor: '',
    estimate: String(props.prefill?.hours ?? 4)
  }
  try {
    const rows = await $fetch<{ id: string; name: string }[]>('/api/members', { credentials: 'include' })
    members.value = rows
    if (!form.value.executor && rows[0]) form.value.executor = rows[0].id
  } catch { /* ignore */ }
})

const stageOptions = computed(() => (props.stages ?? []).map(s => ({ value: s.id, label: s.title })))
const executorOptions = computed(() => members.value.map(m => ({ value: m.id, label: m.name })))

async function submit() {
  if (!form.value.title.trim()) {
    notify('Укажите название задачи', 'error')
    return
  }
  saving.value = true
  try {
    await $fetch('/api/tasks', {
      method: 'POST',
      credentials: 'include',
      body: {
        projectId: props.projectId,
        title: form.value.title.trim(),
        roadmapStageId: form.value.stageId || undefined,
        assigneeId: form.value.executor || undefined,
        deadline: form.value.due || undefined,
        estimatedHours: Number(form.value.estimate) || 0,
        isInReport: true
      }
    })
    open.value = false
    notify('Задача создана в плане проекта', 'success')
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
    title="Запланировать работу"
    subtitle="Создаст задачу в плане месяца"
    :submit="saving ? 'Создание…' : 'Создать задачу'"
    :submit-allowed="can('task.create') && !saving"
    manual
    @submit="submit"
  >
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <UiField label="Название задачи" class="md:col-span-2" req><UInput v-model="form.title" required /></UiField>
      <UiField v-if="stageOptions.length" label="Направление карты"><USelect v-model="form.stageId" :options="stageOptions" /></UiField>
      <UiField label="Срок"><UInput v-model="form.due" type="date" /></UiField>
      <UiField label="Исполнитель"><USelect v-model="form.executor" :options="executorOptions" placeholder="Не назначен" /></UiField>
      <UiField label="Оценка, ч"><UInput v-model="form.estimate" type="number" step="0.25" min="0" class="tabular-nums" /></UiField>
    </div>
  </UiSheet>
</template>
