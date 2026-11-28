<script setup lang="ts">
// Окно «Роль в проекте».
type ApiProjectRole = 'PM' | 'SEO_LEAD' | 'EXECUTOR' | 'GUEST'

const props = defineProps<{
  modelValue: boolean
  name?: string
  current?: ApiProjectRole
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [role: ApiProjectRole]
}>()

const { can } = useRole()

const roleOptions: { value: ApiProjectRole; label: string }[] = [
  { value: 'SEO_LEAD', label: 'Руководитель SEO' },
  { value: 'PM', label: 'Менеджер проекта' },
  { value: 'EXECUTOR', label: 'SEO-специалист' },
  { value: 'GUEST', label: 'Подрядчик / Гость' }
]
const as = ref<ApiProjectRole>('EXECUTOR')

const open = computed({
  get: () => props.modelValue,
  set: v => emit('update:modelValue', v)
})
watch(open, v => {
  if (!v) return
  as.value = props.current ?? 'EXECUTOR'
})

function submit() {
  emit('saved', as.value)
  open.value = false
}
</script>

<template>
  <UiSheet
    v-model="open"
    title="Роль в проекте"
    subtitle="Изменить роль участника команды"
    submit="Сохранить"
    :submit-allowed="can('project.assign_team')"
    :submit-tip="TIP_TEAM"
    manual
    @submit="submit"
  >
    <UiField label="Сотрудник">
      <div class="px-3.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-sm text-zinc-700">{{ name || '—' }}</div>
    </UiField>
    <UiField label="Роль в проекте" req hint="Роль определяет доступ к задачам, отчётам и финансам проекта">
      <USelect v-model="as" :options="roleOptions" required />
    </UiField>
  </UiSheet>
</template>
