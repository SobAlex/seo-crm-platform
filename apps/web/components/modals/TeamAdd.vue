<script setup lang="ts">
// Окно «Добавить в команду» (#team-add): загрузка реальных сотрудников компании из /api/members.
import { ROLE_NAME } from '~/constants/directory'

type ApiProjectRole = 'PM' | 'SEO_LEAD' | 'EXECUTOR' | 'GUEST'

const props = withDefaults(defineProps<{
  modelValue: boolean
  project?: string
  assignments?: { userId: string; projectRole: ApiProjectRole }[]
}>(), { project: 'Проект', assignments: () => [] })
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
  { value: 'GUEST', label: 'Гость' }
]

const members = ref<{ id: string; name: string; role: string }[]>([])
const form = ref<{ member: string; as: ApiProjectRole }>({ member: '', as: 'EXECUTOR' })

const memberOptions = computed(() => members.value
  .filter(member => !['client', 'contractor'].includes(member.role))
  .filter(member => !props.assignments.some(item => item.userId === member.id && item.projectRole === form.value.as))
  .map(p => ({ value: p.id, label: `${p.name} · ${ROLE_NAME[p.role as keyof typeof ROLE_NAME] ?? p.role}` })))

watch(memberOptions, (options) => {
  if (!options.some(option => option.value === form.value.member)) form.value.member = ''
})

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
  form.value = { member: '', as: 'EXECUTOR' }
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
    <UiField label="Роль в проекте" req><USelect v-model="form.as" :options="ROLE_OPTIONS" required /></UiField>
  </UiSheet>
</template>
