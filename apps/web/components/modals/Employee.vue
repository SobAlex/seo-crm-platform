<script setup lang="ts">
// Мини-профиль участника и отдельный режим редактирования.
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
  clientId?: string | null
  accessState: 'active' | 'inactive' | 'blocked'
}

const props = defineProps<{
  modelValue: boolean
  member?: EmployeeModalMember | null
  startEditing?: boolean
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
  monthlyHoursQuota: null
})

const initials = computed(() => p.value.name.split(' ').map(s => s[0]).join('').toUpperCase())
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
const editing = ref(false)
const roleLabel = computed(() => ROLE_OPTIONS.find(option => option.value === p.value.role)?.label ?? p.value.role)
const departmentLabel = computed(() => DEPT_OPTIONS.find(option => option.value === p.value.department)?.label ?? p.value.department)
watch(open, v => {
  if (!v || !props.member) return
  editing.value = Boolean(props.startEditing && (canEdit.value || canManageAccess.value))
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
watch(() => open.value && editing.value && canChange.value && form.value.role === 'client', async (wanted) => {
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
  <UiSheet v-model="open" :title="editing ? `Редактирование · ${p.name}` : p.name" :submit="editing && canEdit ? 'Сохранить' : false" :cancel="editing ? 'Отмена' : 'Закрыть'" :pending="saving" manual @submit="submit">
    <template v-if="!editing">
      <div class="flex items-center gap-3">
        <span class="w-11 h-11 rounded-full bg-zinc-900 text-white text-xs font-semibold flex items-center justify-center shrink-0">{{ initials }}</span>
        <div class="min-w-0 flex flex-col gap-1 text-sm">
          <a v-if="p.email" :href="`mailto:${p.email}`" class="break-all text-accent">{{ p.email }}</a>
          <a v-if="p.phone" :href="`tel:${p.phone}`" class="text-accent">{{ p.phone }}</a>
        </div>
      </div>
      <dl class="rounded-2xl bg-canvas p-4 grid grid-cols-2 gap-4 text-sm">
        <div><dt class="text-xs text-zinc-500">Роль</dt><dd class="mt-1">{{ roleLabel }}</dd></div>
        <div><dt class="text-xs text-zinc-500">Отдел</dt><dd class="mt-1">{{ departmentLabel }}</dd></div>
      </dl>
      <div v-if="canEdit || canManageAccess" class="flex justify-end">
        <UButton color="white" icon="i-heroicons-pencil-square" @click="editing = true">Редактировать</UButton>
      </div>
    </template>
    <template v-else>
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
      <div v-if="canManageAccess" class="pt-2 border-t border-zinc-100 flex flex-wrap gap-2 justify-end">
        <UButton v-if="p.accessState !== 'active'" color="white" :disabled="saving" @click="changeAccess('active')">Восстановить доступ</UButton>
        <UButton v-if="p.accessState === 'active'" color="white" :disabled="saving" @click="changeAccess('inactive')">Деактивировать</UButton>
        <UButton v-if="p.accessState !== 'blocked'" color="red" variant="outline" :disabled="saving" @click="changeAccess('blocked')">Заблокировать</UButton>
      </div>
    </template>
  </UiSheet>
</template>
