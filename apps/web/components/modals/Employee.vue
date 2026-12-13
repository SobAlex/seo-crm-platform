<script setup lang="ts">
// Карточка участника компании: загрузка, роль, отдел, норма, ставка (сохраняется в PostgreSQL via PATCH /api/members/:id).
import { canDeactivateRole, isRole, type Role } from '@crm/access'

export interface EmployeeModalMember {
  id: string
  name: string
  email: string
  phone?: string | null
  role: string
  department: string
  hourlyRate: number | null
  monthlyHoursQuota: number | null
  projects: { id: string; name: string }[]
  spentHours: number
  clientId?: string | null
  accessState: 'active' | 'inactive' | 'blocked'
}

const props = defineProps<{
  modelValue: boolean
  member?: EmployeeModalMember | null
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: []
}>()

const { can, role, canGrant } = useRole()
const auth = useAuth()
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

const p = computed(() => props.member ?? {
  id: '',
  name: 'Сотрудник',
  email: '',
  phone: '',
  role: '',
  accessState: 'inactive' as const,
  department: 'SEO',
  hourlyRate: null,
  monthlyHoursQuota: null,
  projects: [],
  spentHours: 0
})

const initials = computed(() => p.value.name.split(' ').map(s => s[0]).join('').toUpperCase())
const cap = computed(() => p.value.monthlyHoursQuota ?? 0)
const barWidth = computed(() => Math.min(100, Math.round((p.value.spentHours / cap.value) * 100)) + '%')
const isOwnerSeat = computed(() => p.value.role === 'owner')
const canEdit = computed(() => {
  const target = p.value.role
  return isRole(target) && canGrant(target) && p.value.id !== auth.user.value?.id
})
const canChange = computed(() => canEdit.value && can('users.assign_role'))
const canManageAccess = computed(() => isRole(p.value.role) && can('users.deactivate') && canDeactivateRole(role.value, p.value.role))

const ROLE_TIP = 'Только владелец компании может менять роли сотрудников'

const form = ref({ role: '' as Role | '', dept: 'SEO', quota: '', rate: '', clientId: '' })
const saving = ref(false)
watch(open, v => {
  if (!v || !props.member) return
  const m = props.member
  form.value = {
    role: isRole(m.role) ? m.role : '',
    dept: m.department === 'Менеджеры' ? 'Аккаунтинг' : (m.department || 'SEO'),
    quota: m.monthlyHoursQuota === null ? '' : String(m.monthlyHoursQuota),
    rate: m.hourlyRate != null ? String(m.hourlyRate) : '',
    clientId: m.clientId ?? ''
  }
}, { immediate: true })

const cardOptions = ref<{ value: string; label: string }[]>([])
const loadingCards = ref(false)
watch(() => open.value && canChange.value && form.value.role === 'client', async (wanted) => {
  if (!wanted) return
  loadingCards.value = true
  try {
    const cards = await crmFetch<{ id: string; name: string }[]>('/api/clients')
    cardOptions.value = cards.map(card => ({ value: card.id, label: card.name }))
  } catch (err) { notify(apiErrorMessage(err), 'error') } finally { loadingCards.value = false }
})

async function submit() {
  if (!props.member || saving.value || !canEdit.value) return
  saving.value = true
  try {
    const quota = form.value.quota.trim() === '' ? null : Number(form.value.quota)
    const body: Record<string, unknown> = { department: form.value.dept }
    if (!isOwnerSeat.value && form.value.role !== 'owner' && canChange.value) {
      body.role = form.value.role
    }
    if (canChange.value && form.value.role === 'client' && form.value.clientId !== p.value.clientId && form.value.clientId) {
      body.clientId = form.value.clientId
    }
    if (can('finance.cost.view') && p.value.role !== 'client' && form.value.role !== 'client') {
      body.monthlyHoursQuota = quota
      body.hourlyRate = form.value.rate ? Number(form.value.rate) : null
    }
    await crmFetch(`/api/members/${props.member.id}`, {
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

async function changeAccess(state: EmployeeModalMember['accessState']) {
  if (!props.member || saving.value || !canManageAccess.value) return
  const labels = { active: 'Восстановить доступ', blocked: 'Заблокировать участника', inactive: 'Деактивировать участника' }
  if (!await confirm({ title: labels[state] + '?', text: props.member.name, ok: 'Подтвердить' })) return
  saving.value = true
  try {
    await crmFetch(`/api/members/${props.member.id}`, { method: 'PATCH', body: { accessState: state } })
    emit('saved')
    open.value = false
    notify('Состояние доступа обновлено', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiSheet v-model="open" :title="p.name" subtitle="Карточка участника компании" :submit="saving ? 'Сохранение…' : 'Сохранить'" :submit-allowed="!saving && canEdit" manual @submit="submit">
    <div class="flex items-center gap-3">
      <span class="w-11 h-11 rounded-full bg-zinc-900 text-white text-xs font-semibold flex items-center justify-center shrink-0">{{ initials }}</span>
      <div class="min-w-0">
        <div class="text-sm font-semibold">{{ p.name }}</div>
        <div class="text-xs text-zinc-500">{{ p.email }}</div>
        <div v-if="p.phone" class="text-xs text-zinc-500">{{ p.phone }}</div>
      </div>
    </div>
    <div class="rounded-2xl bg-canvas p-4">
      <div class="flex items-center justify-between gap-3 text-xs"><span class="text-zinc-500">Загрузка в работе</span><span class="font-medium tabular-nums">{{ p.spentHours }} ч<template v-if="p.monthlyHoursQuota !== null"> / {{ cap }} ч</template></span></div>
      <div v-if="cap > 0" class="mt-2 h-1.5 rounded-full bg-white overflow-hidden" role="progressbar" aria-label="Загрузка за месяц">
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
    <UiField v-if="canChange && form.role === 'client'" label="Клиентская карточка">
      <USelect v-model="form.clientId" :options="cardOptions" placeholder="Выберите карточку" :disabled="loadingCards" :required="p.role !== 'client'" />
    </UiField>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
      <UiField label="Отдел"><USelect v-model="form.dept" :options="DEPT_OPTIONS" :disabled="!canEdit" /></UiField>
      <UiField v-if="can('finance.cost.view') && p.role !== 'client'" label="Норма часов в месяц"><UInput v-model="form.quota" type="number" min="0" max="744" /></UiField>
      <UiField v-if="can('finance.cost.view') && p.role !== 'client'" label="Ставка, ₽/ч"><UInput v-model="form.rate" type="number" min="0" step="100" /></UiField>
    </div>
    <UiField label="Проекты">
      <div class="flex flex-wrap gap-1.5">
        <span v-for="proj in p.projects" :key="proj.id" class="px-2.5 py-1 rounded-full bg-zinc-100 text-xs text-zinc-700">{{ proj.name }}</span>
        <span v-if="!p.projects.length" class="text-xs text-zinc-500">Нет назначенных проектов</span>
      </div>
    </UiField>
    <div v-if="canManageAccess" class="pt-2 border-t border-zinc-100 flex flex-wrap gap-2 justify-end">
      <UButton v-if="p.accessState !== 'active'" color="white" :disabled="saving" @click="changeAccess('active')">Восстановить доступ</UButton>
      <UButton v-if="p.accessState === 'active'" color="white" :disabled="saving" @click="changeAccess('inactive')">Деактивировать</UButton>
      <UButton v-if="p.accessState !== 'blocked'" color="red" variant="outline" :disabled="saving" @click="changeAccess('blocked')">Заблокировать</UButton>
    </div>
  </UiSheet>
</template>
