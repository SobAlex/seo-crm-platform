<script setup lang="ts">
import { registryBinding, useRegistryContext, useRegistryPreferences, useRegistryRows } from '~/composables/useRegistryPreferences'
// reports.html → Сетка 1 (Registry): статусы отчётов и экспорт, фильтры проект / год / месяц / поиск, реестр, автосоздание черновиков.
import ReportCreateModal from '~/components/reports/ReportCreateModal.vue'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist'] })
useHead({ title: 'Отчёты — SEO Control' })

const { can, canAny } = useRole()
const notify = useNotify()

type Status = 'draft' | 'review' | 'published' | 'sent'
interface Report {
  id: string
  m: string
  p: string
  projectId: string
  name: string
  client: string
  clientEmail: string
  by: string
  status: Status
  rawStatus: string
  note?: string
  late?: boolean
  sent?: string
  sentTo?: string
  token: string | null
  title: string
}

interface ApiReport {
  id: string
  projectId: string
  projectSlug: string
  projectName: string
  clientName: string
  clientEmail: string
  month: string
  title: string
  status: string
  publicToken: string | null
  summaryText: string | null
  sentAt: string | null
  sentToEmail: string | null
  authorName: string
}

interface ApiProject {
  id: string
  name: string
}

const MONTH_NAME: Record<string, string> = { '01': 'Январь', '02': 'Февраль', '03': 'Март', '04': 'Апрель', '05': 'Май', '06': 'Июнь', '07': 'Июль', '08': 'Август', '09': 'Сентябрь', '10': 'Октябрь', '11': 'Ноябрь', '12': 'Декабрь' }

const reports = ref<Report[]>([])
const projects = ref<ApiProject[]>([])
const loaded = ref(false)
const listError = ref('')

const BADGE: Record<Status, [string, string, string]> = {
  draft: ['bg-zinc-100 text-zinc-700', 'bg-zinc-400', 'Черновик'],
  review: ['bg-amber-50 text-amber-700', 'bg-amber-500', 'На согласовании'],
  published: ['bg-emerald-50 text-emerald-700', 'bg-emerald-500', 'Опубликован'],
  sent: ['bg-emerald-50 text-emerald-700', 'bg-emerald-500', 'Отправлен клиенту']
}

// Тулбар: строка 1 — статус отчётов и экспорт, строка 2 — проект, год, месяц, поиск.
const view = ref('all')
const target = ref('')
const year = ref('all')
const month = ref('all')
const q = ref(typeof useRoute().query.search === 'string' ? String(useRoute().query.search) : '')
const columns = [{ key: 'name', label: 'Отчёт', required: true }, { key: 'period', label: 'Период и автор' },
  { key: 'status', label: 'Статус' }, { key: 'actions', label: 'Действия' }]
const preferences = useRegistryPreferences('reports', { columns, filters: {
  status: registryBinding(view, 'status', value => ['all', 'draft', 'review', 'published', 'sent'].includes(value)),
  projectId: registryBinding(target, 'projectId', value => !value || /^[a-z\d_-]{4,80}$/i.test(value)),
  year: registryBinding(year, 'year', value => value === 'all' || /^(?!0000)\d{4}$/.test(value)),
  month: registryBinding(month, 'month', value => value === 'all' || /^(0[1-9]|1[0-2])$/.test(value))
} })
const { visibleColumns, widths, sort, pageSize } = preferences

const TARGET_OPTIONS = computed(() => [
  { value: '', label: 'Все проекты и клиенты' },
  ...projects.value.map(project => ({ value: project.id, label: project.name }))
])
const YEAR_OPTIONS = computed(() => [
  { value: 'all', label: 'Все годы' },
  ...[...new Set(reports.value.map(report => report.m.slice(0, 4)))].sort().reverse().map(value => ({ value, label: value }))
])
const MONTH_OPTIONS = [{ value: 'all', label: 'Все месяцы' }, ...MONTHS.map((label, i) => ({ value: String(i + 1).padStart(2, '0'), label }))]

const dirty = computed(() => year.value !== 'all' || month.value !== 'all' || !!target.value || !!q.value.trim())
function resetFilters() {
  year.value = 'all'
  month.value = 'all'
  target.value = ''
  q.value = ''
  view.value = 'all'
}

function monthLabel(key: string) {
  const [y, m] = key.split('-')
  return `${MONTH_NAME[m!] || key} ${y}`
}

function shortDate(iso: string | null) {
  return fmtShortDate(iso)
}

function uiStatus(status: string): Status {
  if (status === 'ON_REVIEW') return 'review'
  if (status === 'PUBLISHED') return 'published'
  if (status === 'SENT' || status === 'APPROVED') return 'sent'
  return 'draft'
}

function mapReport(row: ApiReport): Report {
  const status = uiStatus(row.status)
  return {
    id: row.id,
    m: row.month,
    p: row.projectSlug,
    projectId: row.projectId,
    name: row.projectName,
    client: row.clientName,
    clientEmail: row.clientEmail,
    by: row.authorName,
    status,
    rawStatus: row.status,
    note: row.status === 'APPROVED' ? 'утверждён клиентом' : status === 'draft' ? 'черновик' : status === 'review' ? 'на согласовании' : undefined,
    sent: shortDate(row.sentAt),
    sentTo: row.sentToEmail || undefined,
    token: row.publicToken,
    title: row.title
  }
}

async function loadReports() {
  loaded.value = false
  listError.value = ''
  try {
    const [list, projectList] = await Promise.all([
      crmFetch<ApiReport[]>('/api/reports', { credentials: 'include' }),
      crmFetch<ApiProject[]>('/api/projects', { credentials: 'include' })
    ])
    reports.value = list.map(mapReport)
    projects.value = projectList
  } catch (error) {
    listError.value = apiErrorMessage(error)
  } finally {
    loaded.value = true
  }
}

onMounted(loadReports)

const inScope = (r: Report) => {
  const [ry, rm] = r.m.split('-')
  const needle = q.value.trim().toLowerCase()
  return (year.value === 'all' || ry === year.value) &&
    (month.value === 'all' || rm === month.value) &&
    (!target.value || target.value === r.projectId) &&
    (!needle || `${r.name} ${r.client}`.toLowerCase().includes(needle))
}
const scoped = computed(() => reports.value.filter(inScope))
const visible = computed(() => scoped.value.filter(r => view.value === 'all' || r.status === view.value))

const { ordered, paged, page, pages, start } = useRegistryRows(visible, pageSize, sort,
  (row, key) => key === 'period' ? row.m : key === 'status' ? BADGE[row.status][2] : row.title)

useRegistryContext('reports', q, page, pages, loaded)

const viewOptions = computed(() => ([
  { value: 'all', label: 'Все отчёты' },
  { value: 'draft', label: 'Черновики' },
  { value: 'review', label: 'На согласовании' },
  { value: 'published', label: 'Опубликованы' },
  { value: 'sent', label: 'Исторические' }
]).map(o => ({ ...o, count: o.value === 'all' ? scoped.value.length : scoped.value.filter(r => r.status === o.value).length })))

async function submitReport(r: Report) {
  if (!can('report.draft')) return notify('Недостаточно прав: составлять отчёты может сотрудник компании', 'error')
  try {
    await crmFetch(`/api/reports/${r.id}/status`, {
      method: 'PUT',
      body: { status: 'ON_REVIEW' },
      credentials: 'include'
    })
    notify('Отчёт передан на согласование менеджеру', 'success')
    await loadReports()
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

function onCreated(monthKey: string) {
  const [y, m] = monthKey.split('-')
  if (y && m) {
    year.value = y
    month.value = m
  }
  loadReports()
}

async function exportRegistry() {
  try {
    const { default: writeExcel } = await import('write-excel-file')
    const header = ['Отчёт', 'Проект', 'Клиент', 'Период', 'Статус']
    const rows = ordered.value.map(report => [report.title, report.name, report.client, report.m, BADGE[report.status][2]])
    await writeExcel([header, ...rows].map(row => row.map(value => ({ type: String, value: value || '' }))), {
      fileName: 'seo-reports.xlsx', columns: [{ width: 40 }, { width: 32 }, { width: 30 }, { width: 18 }, { width: 22 }]
    })
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

const createOpen = ref(false)

const TIP_COMPOSE = 'Составлять отчёты может сотрудник компании'
const TD = 'md:px-3 md:py-3 lg:py-4 text-sm min-w-0 before:block before:text-[11px] before:text-zinc-500 before:mb-0.5 before:content-[attr(data-label)] md:before:hidden'
const PILL = 'rounded-full h-8 px-3 text-xs font-medium'
</script>

<template>
  <PageRegistry title="Отчёты">
    <template #actions>
      <AccessGate :allowed="can('report.draft')" :tip="TIP_COMPOSE">
        <UButton :disabled="!can('report.draft')" :data-deny-tip="TIP_COMPOSE" @click="createOpen = true">
          <span class="sm:hidden">+ Создать</span><span class="hidden sm:inline">+ Создать отчёт</span>
        </UButton>
      </AccessGate>
    </template>

    <template #focus>
      <UiSegmented v-model="view" :options="viewOptions" aria-label="Статус отчётов">
        <template #option="{ option }">
          {{ option.label }}<span class="ml-1.5 tabular-nums opacity-60">{{ option.count }}</span>
        </template>
      </UiSegmented>
    </template>

    <template #view>
      <AccessGate :allowed="canAny('report.view', 'portal.view')">
        <UButton color="white" :disabled="!canAny('report.view', 'portal.view')" class="gap-1.5" @click="exportRegistry">
          <svg class="w-3.5 h-3.5 text-zinc-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
          <span>Экспорт реестра</span>
        </UButton>
      </AccessGate>
    </template>

    <template #filters>
      <USelect v-model="target" :options="TARGET_OPTIONS" size="xs" aria-label="Проект / Клиент" class="w-full sm:w-auto" />
      <div class="flex items-center gap-1.5 w-full sm:w-auto">
        <USelect v-model="year" :options="YEAR_OPTIONS" size="xs" aria-label="Год отчёта" class="flex-1 sm:flex-none" />
        <USelect v-model="month" :options="MONTH_OPTIONS" size="xs" aria-label="Месяц отчёта" class="flex-1 sm:flex-none" />
      </div>
      <UInput
        v-model="q"
        type="search"
        size="xs"
        placeholder="Поиск по проекту или клиенту..."
        aria-label="Поиск отчётов"
        icon="i-heroicons-magnifying-glass-20-solid"
        class="w-full sm:w-64 shrink-0 sm:ml-auto"
      />
      <UButton v-if="dirty" color="gray" variant="ghost" size="xs" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700" @click="resetFilters">Сбросить фильтры</UButton>
    </template>

    <section class="bg-white rounded-2xl shadow-card overflow-hidden">
      <div class="px-4 pt-3"><UiRegistryOptions :preferences="preferences" resize filter-presets /></div>
      <p v-if="listError" role="alert" class="px-4 py-3 text-sm text-red-700">{{ listError }} <UButton variant="link" @click="loadReports">Повторить</UButton></p>
      <p v-else-if="!loaded" role="status" class="px-4 py-3 text-sm text-zinc-600">Загружаем отчёты…</p>
      <div v-else class="overflow-x-auto w-full">
        <table class="w-full block md:table">
          <UiRegistryHeader :columns="columns" :order="visibleColumns" :sortable="['name', 'period', 'status']"
            :widths="widths" :sort="sort" @sort="preferences.changeSort" />
          <tbody class="divide-y divide-black/[0.04] block md:table-row-group">
            <tr
              v-for="r in paged"
              :key="r.id"
              class="hover:bg-zinc-50/50 transition grid grid-cols-2 gap-x-4 gap-y-3 p-4 md:p-0 md:table-row align-top"
            >
              <template v-for="key in visibleColumns" :key="key">
                <td v-if="key === 'name'" data-label="Проект и клиент" class="md:px-4 lg:px-6 md:py-3 lg:py-4 col-span-2 md:col-span-1 min-w-0 before:block before:text-[11px] before:text-zinc-500 before:mb-0.5 before:content-[attr(data-label)] md:before:hidden">
                  <NuxtLink :to="`/reports/${r.id}`" class="break-words text-sm font-semibold text-zinc-900 hover:underline">{{ r.title }}</NuxtLink>
                  <p class="text-xs text-zinc-600">{{ r.name }}</p>
                  <div class="text-xs text-zinc-400 mt-0.5">Клиент: {{ r.client || '—' }}</div>
                </td>
                <td v-else-if="key === 'period'" data-label="Период и автор" :class="TD">
                  <span class="text-sm font-medium text-zinc-800">{{ monthLabel(r.m) }}</span>
                  <div class="text-xs text-zinc-400 mt-0.5">составил: {{ r.by }}</div>
                </td>
                <td v-else-if="key === 'status'" data-label="Статус отчёта" :class="TD">
                  <SharedStatusBadge :label="BADGE[r.status][2]" :badge-class="BADGE[r.status][0]" />
                  <div v-if="r.status === 'sent'" class="text-xs text-zinc-500 mt-0.5">отправлен {{ r.sent || '—' }}<template v-if="r.sentTo"> · {{ r.sentTo }}</template></div>
                  <div v-else-if="r.note" class="text-xs mt-0.5" :class="r.late ? 'text-red-600' : 'text-zinc-500'">{{ r.note }}</div>
                </td>
                <td v-else-if="key === 'actions'" data-label="Действия" class="md:px-4 lg:px-6 md:py-3 lg:py-4 col-span-2 md:col-span-1 md:text-right before:block before:text-[11px] before:text-zinc-500 before:mb-0.5 before:content-[attr(data-label)] md:before:hidden">
                  <div class="inline-flex items-center justify-end gap-2 flex-wrap">
                    <UButton :to="`/reports/${r.id}`" color="white" :class="PILL">Открыть отчёт</UButton>
                    <UButton v-if="r.token && r.status === 'sent'" :to="`/public/reports/${r.token}`" target="_blank" rel="noopener noreferrer" color="white" :class="PILL">Историческая версия</UButton>
                    <UButton v-if="r.status === 'draft' && can('report.draft')" color="white" :class="PILL" @click="submitReport(r)">На проверку</UButton>
                  </div>
                </td>
              </template>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="loaded && !listError && !visible.length" class="px-4 lg:px-6 py-14 text-center">
        <div class="mx-auto w-12 h-12 rounded-2xl bg-zinc-100 text-zinc-400 flex items-center justify-center mb-3">
          <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z" /></svg>
        </div>
        <h3 class="text-sm font-semibold text-zinc-900">Ничего не найдено</h3>
        <p class="text-xs text-zinc-500 mt-1">Попробуйте изменить параметры поиска или сбросить фильтры</p>
        <UButton color="gray" variant="ghost" size="xs" class="mt-4 bg-zinc-100 hover:bg-zinc-200 text-zinc-700" @click="resetFilters">Сбросить фильтры</UButton>
      </div>
      <UiRegistryPager v-model:page="page" v-model:size="pageSize" :count="paged.length" :total="visible.length" :start="start" :pages="pages" />
    </section>

    <ReportCreateModal v-model="createOpen" @created="onCreated" />
  </PageRegistry>
</template>
