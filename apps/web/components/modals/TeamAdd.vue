<script setup lang="ts">
// Окно «Добавить в команду» (#team-add): загрузка реальных сотрудников компании из /api/members.
import { ROLE_NAME } from '~/constants/directory'

type ApiProjectRole = 'PM' | 'SEO_LEAD' | 'EXECUTOR' | 'GUEST'

const props = withDefaults(defineProps<{
  modelValue: boolean
  project?: string
  existingIds?: string[]
}>(), { project: 'Проект', existingIds: () => [] })
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  added: [payload: { userId: string; projectRole: ApiProjectRole }]
}>()

const { can } = useRole()
const notify = useNotify()

const ROLE_OPTIONS: { value: ApiProjectRole; label: string }[] = [
  { value: 'SEO_LEAD', label: 'Руководитель SEO' },
  { value: 'PM', label: 'Менеджер проекта' },
  { value: 'EXECUTOR', label: 'SEO-специалист' },
  { value: 'GUEST', label: 'Подрядчик / Гость' }
]

const members = ref<{ id: string; name: string; role: string }[]>([])
const memberOptions = computed(() => members.value
  .filter(m => !props.existingIds.includes(m.id))
  .map(p => ({ value: p.id, label: `${p.name} · ${ROLE_NAME[p.role as keyof typeof ROLE_NAME] ?? p.role}` })))

const form = ref<{ member: string; as: ApiProjectRole; hours: string }>({ member: '', as: 'EXECUTOR', hours: '20' })

const open = computed({
  get: () => props.modelValue,
  set: v => emit('update:modelValue', v)
})
watch(open, async v => {
  if (!v) return
  try {
    members.value = await crmFetch<{ id: string; name: string; role: string }[]>('/api/members', { credentials: 'include' })
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
  form.value = { member: memberOptions.value[0]?.value ?? '', as: 'EXECUTOR', hours: '20' }
})

function submit() {
  if (!form.value.member) {
    notify('Выберите сотрудника', 'error')
    return
  }
  emit('added', { userId: form.value.member, projectRole: form.value.as })
  open.value = false
}
</script>

<template>
  <UiSheet
    v-model="open"
    title="Добавить в команду"
    :subtitle="project"
    submit="Добавить"
    :submit-allowed="can('project.assign_team')"
    :submit-tip="TIP_TEAM"
    manual
    @submit="submit"
  >
    <UiField label="Сотрудник" req><USelect v-model="form.member" :options="memberOptions" placeholder="Выберите" required /></UiField>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <UiField label="Роль в проекте" req><USelect v-model="form.as" :options="ROLE_OPTIONS" required /></UiField>
      <UiField label="Лимит часов в месяц"><UInput v-model="form.hours" type="number" min="1" /></UiField>
    </div>
  </UiSheet>
</template>
