<script setup lang="ts">
// Окно «Добавить / Редактировать работу» (#work-modal).
import { ROLE_OPTIONS, TIP_MANAGE, type RoadmapDirection, type RoadmapWork, type WorkRole } from '~/types/templates'

const props = defineProps<{
  modelValue: boolean
  roadmapName: string
  directions: RoadmapDirection[]
  /** Направление, из которого открыто окно. */
  directionId?: string
  /** Редактируемая работа (если передана — режим редактирования). */
  work?: { dirId: string; item: RoadmapWork } | null
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  added: [dirId: string, work: { title: string; role: WorkRole; hours: number }]
  updated: [workId: string, payload: { stageId: string; title: string; role: WorkRole; hours: number }]
}>()

const { can } = useRole()
const isEdit = computed(() => !!props.work)
const form = ref({ dir: '', title: '', role: 'seo' as WorkRole, hours: '0' })
const dirOptions = computed(() => props.directions.map(d => ({ value: d.id, label: d.name })))

const open = computed({
  get: () => props.modelValue,
  set: v => emit('update:modelValue', v)
})
watch(open, v => {
  if (!v) return
  if (props.work) {
    form.value = {
      dir: props.work.dirId,
      title: props.work.item.title,
      role: props.work.item.role,
      hours: String(props.work.item.hours ?? 0)
    }
  } else {
    form.value = { dir: props.directionId ?? props.directions[0]?.id ?? '', title: '', role: 'seo', hours: '0' }
  }
})

function onSubmit() {
  const title = form.value.title.trim()
  if (!title) return
  const payload = { title, role: form.value.role, hours: Number(form.value.hours) || 0 }
  if (props.work) {
    emit('updated', props.work.item.id, { stageId: form.value.dir, ...payload })
    return
  }
  emit('added', form.value.dir, payload)
}
</script>

<template>
  <UiSheet
    v-model="open"
    :title="isEdit ? 'Редактировать работу' : 'Добавить работу'"
    :submit="isEdit ? 'Сохранить' : 'Добавить'"
    :submit-allowed="can('templates.manage')"
    :submit-tip="TIP_MANAGE"
    manual
    @submit="onSubmit"
  >
    <UiField label="Карта"><UInput :model-value="roadmapName" disabled /></UiField>
    <UiField label="Направление"><USelect v-model="form.dir" :options="dirOptions" required /></UiField>
    <UiField label="Название работы"><UInput v-model="form.title" required placeholder="Например: Проверка хлебных крошек" /></UiField>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <UiField label="Роль"><USelect v-model="form.role" :options="ROLE_OPTIONS" /></UiField>
      <UiField label="Оценка, ч"><UInput v-model="form.hours" type="number" min="0" step="0.5" /></UiField>
    </div>
    <div v-if="!isEdit" class="rounded-xl border border-black/5 p-3 bg-zinc-50">
      <p class="text-xs text-zinc-500">Работа появится в выбранном направлении и станет доступна для задач в планах месяца.</p>
    </div>
  </UiSheet>
</template>
