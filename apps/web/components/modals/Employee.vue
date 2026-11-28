<script setup lang="ts">
// Карточка участника компании: загрузка, роль, отдел, норма, ставка (сохраняется в PostgreSQL via PATCH /api/members/:id).
import type { Role } from '@crm/access'

export interface EmployeeModalMember {
  id: string
  name: string
  email: string
  phone?: string | null
  role: string
  department: string
  hourlyRate: number | null
  monthlyHoursQuota: number
  projects: { id: string; name: string }[]
  spentHours: number
}

const props = defineProps<{
  modelValue: boolean
  member?: EmployeeModalMember | null
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: []
}>()

const { can } = useRole()
const notify = useNotify()
const { confirm } = useConfirm()

const open = computed({
  get: () => props.modelValue,
  set: v => emit('update:modelValue', v)
})

const ROLE_OPTIONS = [
  { value: 'owner', label: 'Владелец компании (один на компанию)', disabled: true },
  { value: 'seo_head', label: 'Руководитель SEO' },
  { value: 'mgr_head', label: 'Руководитель менеджеров' },
  { value: 'account_manager', label: 'Менеджер проекта (PM)' },
  { value: 'seo_specialist', label: 'SEO-специалист' },
  { value: 'contractor', label: 'Подрядчик' },
  { value: 'client', label: 'Клиент' }
]
const DEPT_OPTIONS = [
  { value: 'SEO', label: 'SEO' },
  { value: 'Аккаунтинг', label: 'Аккаунтинг' },
  { value: 'Контент', label: 'Контент' },
  { value: '—', label: 'Без отдела' }
]

const TO_ACCESS_ROLE: Record<string, Role> = {
  owner: 'owner',
  seo_head: 'seo_head',
  mgr_head: 'mgr_head',
  pm: 'account_manager',
  account_manager: 'account_manager',
  employee: 'seo_specialist',
  seo_specialist: 'seo_specialist',
  contractor: 'contractor',
  client: 'client'
}

const p = computed(() => props.member ?? {
  id: '',
  name: 'Сотрудник',
  email: '',
  phone: '',
  role: 'employee',
  department: 'SEO',
  hourlyRate: null,
  monthlyHoursQuota: 160,
  projects: [],
  spentHours: 0
})

const initials = computed(() => p.value.name.split(' ').map(s => s[0]).join('').toUpperCase())
const cap = computed(() => p.value.monthlyHoursQuota || 160)
const barWidth = computed(() => Math.min(100, Math.round((p.value.spentHours / cap.value) * 100)) + '%')
const isOwnerSeat = computed(() => p.value.role === 'owner')
const canChange = computed(() => can('users.assign_role'))

const ROLE_TIP = 'Только владелец компании может менять роли сотрудников'
const BLOCK_TIP = 'Блокировка участников доступна только владельцу компании'

const form = ref({ role: 'seo_specialist' as Role, dept: 'SEO', week: '40', rate: '' })
const saving = ref(false)
watch(open, v => {
  if (!v || !props.member) return
  const m = props.member
  form.value = {
    role: TO_ACCESS_ROLE[m.role] ?? 'seo_specialist',
    dept: m.department === 'Менеджеры' ? 'Аккаунтинг' : (m.department || 'SEO'),
    week: String(Math.max(1, Math.round((m.monthlyHoursQuota || 160) / 4))),
    rate: m.hourlyRate != null ? String(m.hourlyRate) : ''
  }
}, { immediate: true })

async function submit() {
  if (!props.member) return
  saving.value = true
  try {
    const quota = Math.max(4, (Number(form.value.week) || 40) * 4)
    const body: Record<string, unknown> = {
      department: form.value.dept,
      monthlyHoursQuota: quota
    }
    if (!isOwnerSeat.value && form.value.role !== 'owner' && canChange.value) {
      body.role = form.value.role
    }
    if (can('finance.cost.view') && form.value.rate !== '') {
      body.hourlyRate = Number(form.value.rate)
    }
    await $fetch(`/api/members/${props.member.id}`, {
      method: 'PATCH',
      credentials: 'include',
      body
    })
    emit('saved')
    open.value = false
    notify(`Сохранено: ${props.member.name}`, 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    saving.value = false
  }
}

async function block() {
  if (!props.member) return
  if (!(await confirm({
    title: `Заблокировать участника ${props.member.name}?`,
    text: 'Участник потеряет доступ к рабочему пространству.',
    ok: 'Подтвердить'
  }))) return
  try {
    await $fetch(`/api/members/${props.member.id}`, {
      method: 'PATCH',
      credentials: 'include',
      body: { isActive: false }
    })
    open.value = false
    emit('saved')
    notify('Участник заблокирован', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
</script>

<template>
  <UiSheet v-model="open" :title="p.name" subtitle="Карточка участника компании" :submit="saving ? 'Сохранение…' : 'Сохранить'" :submit-allowed="!saving" manual @submit="submit">
    <div class="flex items-center gap-3">
      <span class="w-11 h-11 rounded-full bg-zinc-900 text-white text-xs font-semibold flex items-center justify-center shrink-0">{{ initials }}</span>
      <div class="min-w-0">
        <div class="text-sm font-semibold">{{ p.name }}</div>
        <div class="text-xs text-zinc-500">{{ p.email }}</div>
        <div v-if="p.phone" class="text-xs text-zinc-500">{{ p.phone }}</div>
      </div>
    </div>
    <div class="rounded-2xl bg-canvas p-4">
      <div class="flex items-center justify-between gap-3 text-xs"><span class="text-zinc-500">Загрузка в работе</span><span class="font-medium tabular-nums">{{ p.spentHours }} / {{ cap }} ч</span></div>
      <div class="mt-2 h-1.5 rounded-full bg-white overflow-hidden" role="progressbar" aria-label="Загрузка за месяц">
        <div class="h-full rounded-full" :class="p.spentHours > cap ? 'bg-red-500' : 'bg-emerald-500'" :style="{ width: barWidth }" />
      </div>
      <div v-if="can('finance.cost.view')" class="mt-2 text-xs text-zinc-500">Ставка <span class="font-medium text-zinc-900 tabular-nums">{{ p.hourlyRate != null ? p.hourlyRate.toLocaleString('ru-RU') + ' ₽/ч' : '—' }}</span></div>
    </div>
    <div class="mb-0">
      <label class="block text-xs font-medium text-zinc-500 mb-2">Роль в компании</label>
      <AccessGate v-if="isOwnerSeat" :allowed="false" tip="Владелец компании один" block>
        <USelect v-model="form.role" :options="ROLE_OPTIONS" disabled class="w-full" />
      </AccessGate>
      <AccessGate v-else :allowed="canChange" :tip="ROLE_TIP" block>
        <USelect v-model="form.role" :options="ROLE_OPTIONS" :disabled="!canChange" :data-deny-tip="canChange ? undefined : ROLE_TIP" class="w-full" />
      </AccessGate>
      <p class="text-[11px] text-zinc-400 mt-1">{{ isOwnerSeat ? 'Владелец компании один — роль изменить нельзя.' : 'Роль определяет доступ к разделам, финансам и клиентским отчётам.' }}</p>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
      <UiField label="Отдел"><USelect v-model="form.dept" :options="DEPT_OPTIONS" /></UiField>
      <UiField label="Часов в неделю" req><UInput v-model="form.week" type="number" min="1" max="60" required /></UiField>
      <UiField v-if="can('finance.cost.view')" label="Ставка, ₽/ч"><UInput v-model="form.rate" type="number" min="0" step="100" /></UiField>
    </div>
    <UiField label="Проекты">
      <div class="flex flex-wrap gap-1.5">
        <span v-for="proj in p.projects" :key="proj.id" class="px-2.5 py-1 rounded-full bg-zinc-100 text-xs text-zinc-700">{{ proj.name }}</span>
        <span v-if="!p.projects.length" class="text-xs text-zinc-500">Нет назначенных проектов</span>
      </div>
    </UiField>
    <div v-if="!isOwnerSeat" class="pt-2 border-t border-zinc-100 flex justify-end">
      <AccessGate :allowed="can('users.deactivate')" :tip="BLOCK_TIP">
        <button type="button" :disabled="!can('users.deactivate')" :data-deny-tip="can('users.deactivate') ? undefined : BLOCK_TIP" class="h-9 px-4 rounded-full bg-white border border-red-200 text-xs font-medium text-red-600 hover:bg-red-50 transition disabled:opacity-50 disabled:cursor-not-allowed" @click="block">Заблокировать</button>
      </AccessGate>
    </div>
  </UiSheet>
</template>
