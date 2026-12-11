<script setup lang="ts">
// executors.html → Сетка 1 (Registry): вкладки «Список / Загрузка по неделям», фильтр по роли и поиск, отпуска, команда.
import type { Role } from '@crm/access'
import type { EmployeeModalMember } from '~/components/modals/Employee.vue'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist'] })
useHead({ title: 'Сотрудники — SEO Control' })

const { can, hasRole, role } = useRole()
const notify = useNotify()
const { confirm } = useConfirm()

interface ApiMember {
  id: string
  name: string
  email: string
  phone: string | null
  role: string
  department: string
  hourlyRate: number | null
  monthlyHoursQuota: number
  projects: { id: string; name: string }[]
  projectsCount: number
  activeTasksCount: number
  doneTasksCount: number
  spentHours: number
  accessState: 'active' | 'inactive' | 'blocked'
}

interface ApiVacation {
  id: string
  userId: string
  userName: string
  coverUserId: string | null
  coverUserName: string | null
  startDate: string
  endDate: string
  comment: string
}

interface Member {
  id: string
  initials: string
  avatar: string
  name: string
  email: string
  sub: string
  badge: { label: string; title: string; cls: string }
  dept: string
  projects: number
  active: number
  load: { hours: number; pct: number; cap: number; over?: boolean; note?: string }
  done: number
  raw: ApiMember
}

const ROLE_META: Record<string, { label: string; short: string; cls: string }> = {
  owner: { label: 'Владелец компании', short: 'Owner', cls: 'bg-zinc-900 text-white ring-zinc-800' },
  seo_head: { label: 'Руководитель SEO', short: 'SEO Head', cls: 'bg-blue-50 text-blue-700 ring-blue-100' },
  mgr_head: { label: 'Руководитель менеджеров', short: 'Account Head', cls: 'bg-violet-50 text-violet-700 ring-violet-100' },
  account_manager: { label: 'Менеджер проекта', short: 'PM', cls: 'bg-amber-50 text-amber-700 ring-amber-100' },
  seo_specialist: { label: 'SEO-специалист', short: 'Специалист', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-100' },
  contractor: { label: 'Подрядчик', short: 'Подрядчик', cls: 'bg-zinc-100 text-zinc-700 ring-zinc-200' },
  client: { label: 'Клиент', short: 'Клиент', cls: 'bg-cyan-50 text-cyan-700 ring-cyan-100' }
}

const rawMembers = ref<ApiMember[]>([])
const members = ref<Member[]>([])
const vacationsList = ref<ApiVacation[]>([])
const loaded = ref(false)

function toInitials(name: string) {
  return name.split(/\s+/).map(p => p[0]).join('').slice(0, 2).toUpperCase() || '?'
}

function fmtDm(iso: string) {
  const [, m, d] = iso.split('-')
  return d && m ? `${d}.${m}` : iso
}

async function loadData() {
  try {
    const [mRows, vRows] = await Promise.all([
      crmFetch<ApiMember[]>('/api/members', { query: { includeInactive: '1' } }),
      crmFetch<ApiVacation[]>('/api/vacations', { credentials: 'include' })
    ])
    rawMembers.value = mRows
    vacationsList.value = vRows
    members.value = mRows
      .filter(m => m.role !== 'client' || can('users.deactivate'))
      .map(m => {
        const meta = ROLE_META[m.role] ?? { label: 'Неизвестная роль', short: '—', cls: 'bg-zinc-100 text-zinc-700' }
        const cap = m.monthlyHoursQuota || 160
        const pct = Math.round((m.spentHours / cap) * 100)
        const vac = vRows.find(v => v.userId === m.id)
        const note = vac ? `отпуск ${fmtDm(vac.startDate)}–${fmtDm(vac.endDate)}` : m.spentHours > cap ? `перегруз +${m.spentHours - cap} ч` : undefined
        return {
          id: m.id,
          initials: toInitials(m.name),
          avatar: m.role === 'contractor' ? 'bg-zinc-200 text-zinc-500' : 'bg-zinc-900 text-white',
          name: m.name,
          email: m.email,
          sub: meta.label + (m.accessState === 'blocked' ? ' · заблокирован' : m.accessState === 'inactive' ? ' · деактивирован' : ''),
          badge: { label: meta.short, title: meta.label, cls: meta.cls },
          dept: m.department || '—',
          projects: m.projectsCount,
          active: m.activeTasksCount,
          load: { hours: m.spentHours, pct, cap, over: m.spentHours > cap, note },
          done: m.doneTasksCount,
          raw: m
        }
      })
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    loaded.value = true
  }
}

onMounted(loadData)

const WEEKS = ['Неделя 1', 'Неделя 2', 'Неделя 3', 'Неделя 4']
const OK = 'bg-emerald-50 text-emerald-700'
const WARN = 'bg-amber-50 text-amber-700'
const OVER = 'bg-red-50 text-red-700'

const visibleWeekly = computed(() => {
  return visibleMembers.value.map(m => {
    const weekCap = Math.max(1, Math.round(m.load.cap / 4))
    const perWeek = Math.round(m.load.hours / 4)
    const cls = perWeek > weekCap ? OVER : perWeek >= weekCap * 0.9 ? WARN : OK
    return {
      initials: m.initials,
      name: m.name,
      sub: `${m.sub} · ${weekCap} ч в неделю`,
      weeks: [0, 1, 2, 3].map(() => [`${perWeek}/${weekCap}`, cls] as const)
    }
  })
})

const tab = ref('list')
const tabOptions = [{ value: 'list', label: 'Список' }, { value: 'load', label: 'Загрузка по неделям' }]
const roleFilter = ref('')
const roleOptions = [
  { value: '', label: 'Все роли' },
  ...['Руководитель SEO', 'Руководитель менеджеров', 'Менеджер проекта', 'SEO-специалист', 'Подрядчик'].map(v => ({ value: v, label: v }))
]
const q = ref('')
const shown = (text: string) => {
  const needle = q.value.trim().toLowerCase()
  return !(needle && !text.toLowerCase().includes(needle)) && !(roleFilter.value && !text.includes(roleFilter.value))
}
const memberText = (m: Member) => [m.name, m.sub, m.badge.label, m.dept, m.projects, m.active, `${m.load.hours} ч`, m.load.note ?? '', m.done].join(' ')
const visibleMembers = computed(() => members.value.filter(m => shown(memberText(m))))

const employeeOpen = ref(false)
const selectedMember = ref<EmployeeModalMember | null>(null)
function openEmployee(id: string) {
  const found = rawMembers.value.find(m => m.id === id)
  if (!found) return
  selectedMember.value = found
  employeeOpen.value = true
}
function onRowClick(e: MouseEvent, id: string) {
  if ((e.target as HTMLElement).closest('a, button, input, select')) return
  openEmployee(id)
}

interface VacationViewRow { id: string; employee: string; name: string; text: string; from: string; to: string; substitute: string; comment: string }
const vacations = computed<VacationViewRow[]>(() => vacationsList.value.map(v => ({
  id: v.id,
  employee: v.userId,
  name: v.userName,
  text: `${fmtDm(v.startDate)}–${fmtDm(v.endDate)}${v.coverUserName ? ` · замещает ${v.coverUserName}` : ''}${v.comment ? ` · ${v.comment}` : ''}`,
  from: v.startDate,
  to: v.endDate,
  substitute: v.coverUserId ?? '',
  comment: v.comment
})))

const vacationOpen = ref(false)
const vacationPrefill = ref<{ id?: string; employee?: string; from?: string; to?: string; substitute?: string; comment?: string }>()
function openVacation(v?: VacationViewRow) {
  vacationPrefill.value = v ? { id: v.id, employee: v.employee, from: v.from, to: v.to, substitute: v.substitute, comment: v.comment } : undefined
  vacationOpen.value = true
}
async function removeVacation(v: VacationViewRow) {
  if (!(await confirm({ title: `Отменить отпуск для ${v.name}?` }))) return
  try {
    await crmFetch(`/api/vacations/${v.id}`, { method: 'DELETE', credentials: 'include' })
    notify('Запись об отпуске удалена', 'success')
    await loadData()
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

const inviteOpen = ref(false)
const transferOpen = ref(false)
const invitationsOpen = ref(false)
const invitationVersion = ref(0)
function afterInvite() {
  invitationVersion.value++
  void loadData()
}
const candidates = computed(() => rawMembers.value.filter(m =>
  m.accessState === 'active' && ['seo_head', 'mgr_head', 'account_manager', 'seo_specialist'].includes(m.role)
).map(m => ({ value: m.id, label: m.name })))


const TD = 'md:px-3 md:py-3 lg:py-4 min-w-0 before:block before:text-[11px] before:text-zinc-500 before:mb-0.5 before:content-[attr(data-label)] md:before:hidden'
const ROLE_TIP = 'Смена ролей доступна только владельцу компании'
</script>

<template>
  <PageRegistry title="Сотрудники">
    <template #actions>
      <UButton v-if="can('users.invite')" color="white" @click="invitationsOpen = true">Приглашения</UButton>
      <UButton v-if="role === 'owner' && candidates.length" color="white" @click="transferOpen = true">Передать владение</UButton>
      <AccessGate :allowed="can('users.invite')" :tip="TIP_SYSTEM">
        <UButton :disabled="!can('users.invite')" :data-deny-tip="can('users.invite') ? undefined : TIP_SYSTEM" @click="inviteOpen = true">
          <span class="sm:hidden">+ Пригласить</span><span class="hidden sm:inline">+ Пригласить сотрудника</span>
        </UButton>
      </AccessGate>
    </template>

    <template #focus>
      <UiSegmented v-model="tab" :options="tabOptions" hash aria-label="Представление" />
    </template>

    <template #filters>
      <USelect v-model="roleFilter" :options="roleOptions" size="xs" aria-label="Роль" class="w-full sm:w-auto sm:ml-auto" />
      <UInput
        v-model="q"
        type="search"
        size="xs"
        placeholder="Поиск"
        aria-label="Поиск сотрудников"
        icon="i-heroicons-magnifying-glass-20-solid"
        class="w-full sm:w-64 shrink-0"
      />
    </template>

    <section class="w-full bg-white rounded-2xl shadow-card p-4 lg:p-6 space-y-4">
      <div class="flex items-center justify-between gap-3">
        <h3 class="text-sm font-semibold tracking-tight">Отпуск сотрудников</h3>
        <button type="button" class="h-9 px-4 rounded-full bg-white border border-zinc-200 text-xs font-medium hover:bg-zinc-50 transition shrink-0" @click="openVacation()">Оформить отпуск</button>
      </div>
      <div class="w-full space-y-2.5">
        <p v-if="loaded && !vacations.length" class="text-xs text-zinc-500">Запланированных отпусков пока нет.</p>
        <div
          v-for="v in vacations"
          :key="v.id"
          class="w-full bg-zinc-50 border border-zinc-100 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <div>
            <div class="text-sm font-medium">{{ v.name }}</div>
            <div class="text-xs text-zinc-500 mt-0.5">{{ v.text }}</div>
          </div>
          <div class="flex flex-wrap gap-2">
            <button v-if="hasRole(['owner', 'seo_head', 'mgr_head'])" type="button" class="px-3.5 py-1.5 rounded-full bg-white border border-zinc-200 text-sm font-medium hover:bg-zinc-50 transition" @click="openVacation(v)">Изменить</button>
            <button v-if="hasRole(['owner', 'seo_head', 'mgr_head'])" type="button" class="px-3.5 py-1.5 rounded-full bg-white border border-red-200 text-sm font-medium text-red-600 hover:bg-red-50 transition" @click="removeVacation(v)">Удалить</button>
            <UButton v-if="hasRole(['seo_specialist', 'contractor'])" @click="openVacation(v)">Кому передать</UButton>
          </div>
        </div>
      </div>
    </section>

    <div v-show="tab === 'list'">
      <section class="bg-white rounded-2xl shadow-card overflow-hidden">
        <div class="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0 max-w-full">
          <table class="w-full block md:table">
            <thead class="hidden md:table-header-group">
              <tr class="border-b border-zinc-100">
                <th class="text-left text-xs font-medium text-zinc-500 whitespace-nowrap px-4 lg:px-6 py-3">Сотрудник</th>
                <th class="text-left text-xs font-medium text-zinc-500 whitespace-nowrap px-3 py-3">Роль</th>
                <th class="text-left text-xs font-medium text-zinc-500 whitespace-nowrap px-3 py-3">Отдел</th>
                <th class="text-right text-xs font-medium text-zinc-500 whitespace-nowrap px-3 py-3">Проектов</th>
                <th class="text-right text-xs font-medium text-zinc-500 whitespace-nowrap px-3 py-3">В работе</th>
                <th class="text-left text-xs font-medium text-zinc-500 whitespace-nowrap px-3 py-3">Загрузка · июнь</th>
                <th class="text-right text-xs font-medium text-zinc-500 whitespace-nowrap px-3 py-3">Готово</th>
                <th class="px-4 lg:px-6 py-3 whitespace-nowrap" />
              </tr>
            </thead>
            <tbody class="divide-y divide-zinc-100 block md:table-row-group">
              <tr
                v-for="m in visibleMembers"
                :key="m.id"
                class="hover:bg-zinc-50/50 transition grid grid-cols-2 gap-x-4 gap-y-3 p-4 md:p-0 md:table-row align-top cursor-pointer"
                @click="onRowClick($event, m.id)"
              >
                <td class="md:px-4 lg:px-6 md:py-3 lg:py-4 col-span-2 md:col-span-1">
                  <button type="button" class="flex items-center gap-3 group text-left" @click="openEmployee(m.id)">
                    <span class="w-9 h-9 rounded-full text-[11px] font-semibold flex items-center justify-center shrink-0" :class="m.avatar">{{ m.initials }}</span>
                    <div>
                      <div class="text-sm font-semibold group-hover:underline">{{ m.name }}</div>
                      <div class="text-xs text-zinc-500 mt-0.5" :title="m.email">{{ m.sub }}</div>
                    </div>
                  </button>
                </td>
                <td data-label="Роль" :class="TD">
                  <span :title="m.badge.title" class="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold ring-1" :class="m.badge.cls">{{ m.badge.label }}</span>
                </td>
                <td data-label="Отдел" :class="[TD, 'text-sm text-zinc-500']">{{ m.dept }}</td>
                <td data-label="Проектов" :class="[TD, 'md:text-right text-sm tabular-nums']">{{ m.projects }}</td>
                <td data-label="В работе" :class="[TD, 'md:text-right text-sm tabular-nums']">{{ m.active }}</td>
                <td data-label="Загрузка" :class="[TD, 'text-sm']"><ExecutorsLoadCell v-bind="m.load" /></td>
                <td data-label="Готово" :class="[TD, 'md:text-right text-sm tabular-nums']">{{ m.done }}</td>
                <td class="md:px-4 lg:px-6 md:py-3 lg:py-4 md:text-right col-span-2 md:col-span-1">
                  <AccessGate :allowed="can('users.assign_role')" :tip="ROLE_TIP">
                    <UButton color="white" size="xs" class="rounded-full shadow-none border-zinc-200 text-zinc-700" :disabled="!can('users.assign_role')" :data-deny-tip="can('users.assign_role') ? undefined : ROLE_TIP" @click="openEmployee(m.id)">Изменить роль</UButton>
                  </AccessGate>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>

    <div v-show="tab === 'load'">
      <section class="bg-white rounded-2xl shadow-card overflow-hidden">
        <div class="px-4 lg:px-6 py-4">
          <h3 class="text-sm font-semibold tracking-tight">Загрузка по неделям</h3>
        </div>
        <div class="hidden lg:grid grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)] gap-6 px-6 py-2.5 border-t border-zinc-100 text-xs font-medium text-zinc-500">
          <div>Сотрудник</div>
          <div class="grid grid-cols-4 gap-2 text-center"><div v-for="w in WEEKS" :key="w">{{ w }}</div></div>
        </div>
        <div class="grid grid-cols-4 gap-2 px-4 pb-2 pt-1 border-t border-zinc-100 text-center text-[11px] font-medium text-zinc-500 lg:hidden"><div v-for="w in WEEKS" :key="w" class="pt-2">{{ w }}</div></div>
        <ul class="divide-y divide-zinc-100 border-t border-zinc-100">
          <li v-for="p in visibleWeekly" :key="p.name" class="px-4 lg:px-6 py-4 grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)] gap-3 lg:gap-6 lg:items-center">
            <div class="flex items-center gap-3 min-w-0">
              <span class="w-9 h-9 rounded-full bg-zinc-900 text-white text-[11px] font-semibold flex items-center justify-center shrink-0">{{ p.initials }}</span>
              <div class="min-w-0"><div class="text-sm font-medium truncate">{{ p.name }}</div><div class="text-xs text-zinc-500">{{ p.sub }}</div></div>
            </div>
            <div class="grid grid-cols-4 gap-2">
              <div v-for="(w, i) in p.weeks" :key="i" class="rounded-xl px-1 py-2 text-center text-xs font-medium tabular-nums" :class="w[1]">{{ w[0] }}</div>
            </div>
          </li>
        </ul>
      </section>
    </div>

    <ModalsEmployee v-model="employeeOpen" :member="selectedMember" @saved="loadData" />
    <ModalsInvite v-model="inviteOpen" @invited="afterInvite" />
    <ModalsWorkspaceInvitations v-model="invitationsOpen" :version="invitationVersion" />
    <ModalsWorkspaceOwnerTransfer v-model="transferOpen" :candidates="candidates" />
    <ModalsVacation v-model="vacationOpen" :prefill="vacationPrefill" @saved="loadData" />
  </PageRegistry>
</template>
