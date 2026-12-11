<script setup lang="ts">
// Окно «Оформить / Редактировать отпуск»: сохранение в PostgreSQL via /api/vacations.
import { ROLE_NAME, shortName } from '~/constants/directory'

interface ApiMemberRow {
  id: string
  name: string
  role: string
  projects: { id: string; name: string }[]
}

const props = defineProps<{
  modelValue: boolean
  prefill?: { id?: string; employee?: string; from?: string; to?: string; substitute?: string; comment?: string }
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: []
}>()

const { user, hasRole } = useRole()
const notify = useNotify()

const open = computed({
  get: () => props.modelValue,
  set: v => emit('update:modelValue', v)
})

const members = ref<ApiMemberRow[]>([])
const saving = ref(false)
const self = computed(() => hasRole(['seo_specialist', 'contractor']))

const today = new Date().toISOString().slice(0, 10)
const nextWeek = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)
const form = ref({
  employee: '',
  from: today,
  to: nextWeek,
  substitute: '',
  comment: '',
  projects: [] as string[]
})

const employeeOptions = computed(() => members.value
  .filter(p => p.role !== 'client')
  .map(p => ({ value: p.id, label: `${p.name} · ${ROLE_NAME[p.role as keyof typeof ROLE_NAME] ?? p.role}` })))

const substituteOptions = computed(() => members.value
  .filter(p => p.role !== 'client' && p.role !== 'contractor' && p.id !== form.value.employee)
  .map(p => ({ value: p.id, label: `${p.name} · ${ROLE_NAME[p.role as keyof typeof ROLE_NAME] ?? p.role}` })))

const empProjects = computed(() => members.value.find(m => m.id === form.value.employee)?.projects ?? [])

watch(() => form.value.employee, emp => {
  if (form.value.substitute === emp) form.value.substitute = ''
  form.value.projects = empProjects.value.map(p => p.id)
})

watch(open, async v => {
  if (!v) return
  try {
    members.value = await crmFetch<ApiMemberRow[]>('/api/members', { credentials: 'include' })
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
  const defaultEmp = self.value ? user.value.id : (props.prefill?.employee ?? members.value.find(m => m.role !== 'client')?.id ?? '')
  form.value = {
    employee: defaultEmp,
    from: props.prefill?.from ?? today,
    to: props.prefill?.to ?? nextWeek,
    substitute: props.prefill?.substitute ?? members.value.find(m => m.id !== defaultEmp && m.role !== 'client')?.id ?? '',
    comment: props.prefill?.comment ?? '',
    projects: []
  }
  form.value.projects = empProjects.value.map(p => p.id)
})

const span = computed(() => {
  const { from: a, to: b } = form.value
  if (!a || !b) return 0
  return Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1
})
const daysHint = computed(() => span.value > 0
  ? `${span.value} ${plural(span.value, ['день', 'дня', 'дней'])}`
  : (form.value.from && form.value.to ? 'Дата окончания раньше начала' : ''))

async function submit() {
  if (!form.value.employee) {
    notify('Выберите сотрудника', 'error')
    return
  }
  if (span.value <= 0) {
    notify('Проверьте даты отпуска', 'error')
    return
  }
  saving.value = true
  try {
    const body = {
      userId: form.value.employee,
      coverUserId: form.value.substitute || undefined,
      startDate: form.value.from,
      endDate: form.value.to,
      comment: form.value.comment.trim() || undefined
    }
    if (props.prefill?.id) {
      await crmFetch(`/api/vacations/${props.prefill.id}`, { method: 'PUT', credentials: 'include', body })
      notify('Отпуск обновлён', 'success')
    } else {
      await crmFetch('/api/vacations', { method: 'POST', credentials: 'include', body })
      const emp = members.value.find(m => m.id === form.value.employee)
      notify(`Отпуск оформлен${emp ? `: ${shortName(emp.name)}` : ''}`, 'success')
    }
    open.value = false
    emit('saved')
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
    :title="prefill?.id ? 'Редактировать отпуск' : 'Оформить отпуск'"
    subtitle="Проекты и приёмка на время отпуска переходят заместителю"
    :submit="saving ? 'Сохранение…' : (prefill?.id ? 'Сохранить' : 'Оформить отпуск')"
    :submit-allowed="!saving"
    manual
    @submit="submit"
  >
    <UiField label="Сотрудник" req>
      <USelect v-model="form.employee" :options="employeeOptions" required :disabled="self || !!prefill?.id" />
    </UiField>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <UiField label="С" req><UInput v-model="form.from" type="date" required /></UiField>
      <UiField label="По" req :hint="daysHint || undefined"><UInput v-model="form.to" type="date" required :min="form.from || undefined" /></UiField>
    </div>
    <UiField label="Кому передать проекты" hint="Заместитель получит задачи в работе и приёмку">
      <USelect v-model="form.substitute" :options="substituteOptions" placeholder="Выберите заместителя" />
    </UiField>
    <UiField label="Комментарий" opt="опционально">
      <UInput v-model="form.comment" placeholder="Например: на связи в Telegram" />
    </UiField>
    <UiField v-if="empProjects.length" label="Проекты на время отпуска">
      <div class="rounded-2xl border border-zinc-200 p-3 space-y-2">
        <label v-for="p in empProjects" :key="p.id" class="flex items-start gap-2.5 text-sm cursor-pointer">
          <input v-model="form.projects" type="checkbox" :value="p.id" class="mt-0.5 w-4 h-4 rounded border-zinc-300 accent-accent">
          <span>{{ p.name }}</span>
        </label>
      </div>
    </UiField>
  </UiSheet>
</template>
