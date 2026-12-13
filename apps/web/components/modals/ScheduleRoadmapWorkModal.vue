<script setup lang="ts">
// Модалка «Запланировать работу»: назначает конкретную работу дорожной карты проекта
// на выбранный календарный месяц с опциональным исполнителем и плановыми часами.
export interface ScheduleRoadmapTarget {
  id: string
  title: string
  stageTitle: string
  hours: number
  suggestedAssigneeId?: string
}

const open = defineModel<boolean>({ required: true })
const props = defineProps<{
  projectId: string
  item: ScheduleRoadmapTarget | null
  members: { userId: string; name: string }[]
  monthTaskCounts: Record<string, number>
  defaultMonth?: string
}>()
const emit = defineEmits<{ scheduled: [planMonth: string] }>()

const { can } = useRole()
const notify = useNotify()

const now = new Date()
const planMonth = ref('')
const assigneeId = ref('')
const plannedHours = ref('0')
const saving = ref(false)

const selectedMonthHint = computed(() => {
  const cnt = props.monthTaskCounts[planMonth.value] ?? 0
  return cnt > 0
    ? `В выбранном месяце уже ${cnt} ${plural(cnt, ['задача', 'задачи', 'задач'])}`
    : 'В выбранном месяце пока нет задач'
})

const executorOptions = computed(() => [
  { value: '', label: 'Не назначен' },
  ...props.members.map(m => ({ value: m.userId, label: m.name }))
])

watch(open, (isOpen) => {
  if (!isOpen || !props.item) return
  const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  planMonth.value = props.defaultMonth || currentKey
  const suggested = props.item.suggestedAssigneeId
  assigneeId.value = suggested && props.members.some(member => member.userId === suggested) ? suggested : ''
  plannedHours.value = String(props.item.hours ?? 0)
})

async function submit() {
  if (!props.item || !planMonth.value || saving.value) return
  saving.value = true
  try {
    await crmFetch(`/api/projects/${props.projectId}/roadmap-items/${props.item.id}/schedule`, {
      method: 'POST',
      credentials: 'include',
      body: {
        planMonth: planMonth.value,
        assigneeId: assigneeId.value || undefined,
        plannedHours: Number(plannedHours.value) || 0
      }
    })
    open.value = false
    notify('Работа запланирована в месяц', 'success')
    emit('scheduled', planMonth.value)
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
    subtitle="Создаст задачу в выбранном календарном месяце и свяжет с дорожной картой"
    :submit="saving ? 'Планирование…' : 'Запланировать'"
    :submit-allowed="can('task.create') && Boolean(item) && Boolean(planMonth) && !saving"
    manual
    @submit="submit"
  >
    <div v-if="item" class="rounded-2xl bg-zinc-50 border border-zinc-100 p-4 space-y-1 mb-4">
      <div class="text-xs text-zinc-500">{{ item.stageTitle }}</div>
      <div class="text-sm font-semibold text-zinc-900">{{ item.title }}</div>
    </div>

    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <UiSingleMonthPicker
        v-model="planMonth"
        :counts-by-month="monthTaskCounts"
        :hint="selectedMonthHint"
        class="md:col-span-2"
      />
      <UiField label="Исполнитель">
        <USelect v-model="assigneeId" :options="executorOptions" />
      </UiField>
      <UiField label="Плановые часы">
        <UInput v-model="plannedHours" type="number" step="0.25" min="0" class="tabular-nums" />
      </UiField>
    </div>
  </UiSheet>
</template>
