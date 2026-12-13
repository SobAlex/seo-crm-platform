<script setup lang="ts">
// project.html → Сетка 2 (Split): шапка проекта, KPI, динамика, табы «Дорожная карта / План месяца / Отчёты / Источники», сайдбар команды и финансов.
import type { MetricKey, ProjectMetrics, ProjectMonthlyKpiResponse, ProjectMonthlyMetricRow, SourceConnected } from '~/types/project'
import type { PlanTemplateOption } from '~/components/modals/LoadMonthPlanModal.vue'
import type { ScheduleRoadmapTarget } from '~/components/modals/ScheduleRoadmapWorkModal.vue'
import { MONTHS_SHORT } from '~/constants/directory'
import { ROLE_TONE, readProjectKpis } from '~/types/project'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist'] })

const { can, canAny, hasRole } = useRole()
const { confirm } = useConfirm()
const notify = useNotify()
const route = useRoute()

type ApiProjectRole = 'PM' | 'SEO_LEAD' | 'EXECUTOR' | 'GUEST'

interface ApiTask {
  id: string
  title: string
  status: string
  plannedHours: number
  actualHours: number
  deadline: string | null
  planMonth: string | null
  roadmapStageId: string | null
  roadmapStageTitle: string | null
  roadmapItemId: string | null
  monthlyPlanId: string | null
  assigneeId: string | null
  assigneeName: string | null
  assigneeInitials: string | null
}

interface ApiStageItem {
  id: string
  stageId: string
  sourceTemplateItemId?: string | null
  title: string
  hours: number
  sortOrder: number
  role?: string
  tasks?: {
    id: string
    title: string
    status: string
    planMonth: string | null
    deadline: string | null
    plannedHours: number
  }[]
}

interface ApiStage {
  id: string
  title: string
  monthIndex: number
  periodMonth: string
  sortOrder: number
  items: ApiStageItem[]
}

interface ApiMonthlyPlan {
  id: string
  name: string
  monthIndex: number
  periodMonth: string
  items: { id?: string; roadmapTaskTemplateId?: string | null; title: string; hours: number; role?: string }[]
}

interface ApiMember {
  id: string
  userId: string
  isPrimary: boolean
  isActive: boolean
  name: string
  initials: string
  email: string
  companyRole: string | null
  projectRole: ApiProjectRole
  hourlyRate: number | null
}

interface ApiReport {
  id: string
  month: string
  title: string
  status: string
  sentAt: string | null
  sentToEmail: string | null
  createdAt: string
}

interface ApiProjectResponse {
  id: string
  name: string
  domain: string | null
  status: string
  startDate: string | null
  budgetMonthly: number | null
  ratePerHour: number | null
  hoursLimit: number | null
  spentHoursTotal: number
  plannedHoursTotal: number
  finances: {
    budgetMonthly: number | null
    ratePerHour: number | null
  } | null
  client: { id: string; name: string } | null
  pmId: string | null
  seoId: string | null
  members: ApiMember[]
  roadmapStages: ApiStage[]
  monthlyPlans: ApiMonthlyPlan[]
  planTemplates?: PlanTemplateOption[]
  tasks: ApiTask[]
  reports: ApiReport[]
  plan: { targetTraffic: number; targetLeads: number } | null
}

const projectId = ref('')
const projectTitle = ref('Загрузка…')
const projectSite = ref('')
const projectStart = ref('—')
const projectStatus = ref('ACTIVE')
const clientId = ref<string | null>(null)
const loaded = ref(false)
const liveTasks = ref<ApiTask[]>([])
const roadmapStages = ref<ApiStage[]>([])
const planTemplates = ref<PlanTemplateOption[]>([])
const activePlans = ref<ApiMonthlyPlan[]>([])
const projectReports = ref<ApiReport[]>([])
const hoursLimit = ref<number | null>(null)
const spentHoursTotal = ref(0)
const finances = ref<ApiProjectResponse['finances']>(null)

useHead({ title: () => `${projectTitle.value || 'Проект'} — SEO Control` })

const crumbs = computed(() => [
  { label: 'Главная', to: '/' },
  { label: 'Проекты', to: '/projects' },
  { label: projectTitle.value }
])
const projectKey = computed(() => {
  const raw = route.params.id
  return typeof raw === 'string' && raw ? raw : ''
})

/* ---------- KPI ---------- */
const nowDate = new Date()
const currentYearMonth = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`

/** Переключатель №1: месяц для 5 верхних KPI-карточек (полностью независим от плана месяца и графика). */
const kpiMonth = ref(currentYearMonth)
const kpiLoading = ref(false)

interface Kpi { key?: MetricKey; label: string; value: string; of: string; bar: string; width: string; style?: string; note: string; tone: string; wide?: boolean }
const kpis = ref<Kpi[]>([
  { key: 'traffic', label: 'Трафик', value: '—', of: 'план не задан', bar: 'bg-zinc-200', width: 'w-0', style: 'width: 0%', note: 'нет данных', tone: 'text-zinc-500' },
  { key: 'leads', label: 'Лиды', value: '—', of: 'план не задан', bar: 'bg-zinc-200', width: 'w-0', style: 'width: 0%', note: 'нет данных', tone: 'text-zinc-500' },
  { key: 'top10', label: 'ТОП-10', value: '—', of: 'план не задан', bar: 'bg-zinc-200', width: 'w-0', style: 'width: 0%', note: 'нет данных', tone: 'text-zinc-500' },
  { label: 'Работы', value: '0', of: 'из 0', bar: 'bg-zinc-200', width: 'w-0', style: 'width: 0%', note: 'задач нет', tone: 'text-zinc-500' },
  { label: 'Часы', value: '0', of: 'лимит не задан', bar: 'bg-zinc-200', width: 'w-0', style: 'width: 0%', note: '—', tone: 'text-zinc-500', wide: true }
])

/* ---------- Динамика проекта ---------- */
const monthlyMetrics = ref<ProjectMonthlyMetricRow[]>([])
const metricsPlanOpen = ref(false)

/** Переключатель №2: диапазон месяцев графика («Весь период» или «С месяца — По месяц»). */
const chartAllPeriod = ref(true)
const chartFromMonth = ref('')
const chartToMonth = ref('')

function formatMetricMonthLabel(monthKey: string, short = true): string {
  const [yStr, mStr] = monthKey.split('-')
  const y = Number(yStr)
  const m = Number(mStr)
  if (!y || !m) return monthKey
  if (short) return `${MONTHS_SHORT[m - 1] ?? ''} ${String(y).slice(-2)}`
  return `${MONTHS[m - 1] ?? ''} ${y}`
}

const filteredMetricRows = computed(() => {
  const sorted = [...monthlyMetrics.value].sort((a, b) => a.month.localeCompare(b.month))
  if (chartAllPeriod.value) return sorted
  const rawFrom = chartFromMonth.value
  const rawTo = chartToMonth.value
  const [from, to] = rawFrom && rawTo && rawFrom > rawTo ? [rawTo, rawFrom] : [rawFrom, rawTo]
  return sorted.filter(row => (!from || row.month >= from) && (!to || row.month <= to))
})

const metrics = computed<ProjectMetrics>(() => {
  const rows = filteredMetricRows.value
  return {
    months: rows.map(r => formatMetricMonthLabel(r.month, true)),
    fullMonths: rows.map(r => formatMetricMonthLabel(r.month, false)),
    series: {
      traffic: {
        label: 'Трафик',
        color: '#0071e3',
        fact: rows.map(r => r.actualTraffic),
        plan: rows.map(r => r.plannedTraffic)
      },
      leads: {
        label: 'Лиды',
        color: '#059669',
        fact: rows.map(r => r.actualLeads),
        plan: rows.map(r => r.plannedLeads)
      },
      top10: {
        label: '% в ТОП-10',
        color: '#7c3aed',
        suffix: '%',
        fact: rows.map(r => r.actualTop10),
        plan: rows.map(r => r.plannedTop10)
      }
    }
  }
})

interface MarkerItem {
  id: string
  query: string
  targetUrl: string | null
  position: number | null
  delta: number | null
}
interface DashboardPayload {
  visibilityTop10: number | null
}
const markers = ref<MarkerItem[]>([])
const visibilityTop10 = ref<number | null>(null)
const queryPlaceholder = 'Вставьте поисковые фразы (каждая с новой строки).\nПример: купить кондиционер; /catalog/split; 1200'
const sourceForm = reactive({ metrikaCounter: '', goalIds: '' })
const queriesText = ref('')
const sourceSaving = ref(false)
const queriesSaving = ref(false)
const visibilityLabel = computed(() => {
  if (visibilityTop10.value == null) return '—'
  const rounded = Math.round(visibilityTop10.value * 10) / 10
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toLocaleString('ru-RU', { maximumFractionDigits: 1 })
  return `${text}%`
})
function positionBadge(item: MarkerItem) {
  if (item.position == null) return { text: '—', cls: 'bg-zinc-100 text-zinc-600' }
  if (item.delta == null || item.delta === 0) return { text: `${item.position} =`, cls: 'bg-zinc-100 text-zinc-700' }
  if (item.delta > 0) return { text: `${item.position} ▲+${item.delta}`, cls: 'bg-emerald-50 text-emerald-700' }
  return { text: `${item.position} ▼${item.delta}`, cls: 'bg-red-50 text-red-700' }
}
const metricOptions = [
  { value: 'leads', label: 'Лиды' },
  { value: 'traffic', label: 'Трафик' },
  { value: 'top10', label: '% в ТОП-10' }
]
const isMetric = (v: unknown): v is MetricKey => v === 'traffic' || v === 'leads' || v === 'top10'
const queryMetric = isMetric(route.query.metric) ? route.query.metric : null
const metric = ref<string>(queryMetric ?? 'traffic')
const analytics = ref<HTMLElement | null>(null)
const highlight = ref(false)

onMounted(() => {
  if (!queryMetric) {
    metric.value = readProjectKpis()[0] ?? 'leads'
    return
  }
  analytics.value?.scrollIntoView({ block: 'start' })
  highlight.value = true
  setTimeout(() => { highlight.value = false }, 1600)
})

const factOpen = ref(false)

function paintMetricKpi(card: Kpi, point: { actual: number | null; planned: number | null; pct: number | null }) {
  const digits = card.key === 'top10' ? 1 : 0
  const fmt = (v: number) => v.toLocaleString('ru-RU', { maximumFractionDigits: digits })

  if (point.planned == null || point.planned <= 0) {
    const emptyTheme = getKpiPlanColor(null, null)
    card.value = point.actual != null ? fmt(point.actual) : '—'
    card.of = 'план не задан'
    card.note = point.actual != null ? '—' : 'нет данных'
    card.tone = emptyTheme.text
    card.bar = emptyTheme.bar
    card.width = ''
    card.style = 'width: 0%'
    return
  }

  if (point.actual == null) {
    const emptyTheme = getKpiPlanColor(null, point.planned)
    card.value = '—'
    card.of = `из ${fmt(point.planned)}`
    card.note = 'факт не внесён'
    card.tone = emptyTheme.text
    card.bar = emptyTheme.bar
    card.width = ''
    card.style = 'width: 0%'
    return
  }

  const pct = point.pct ?? Math.round((point.actual / point.planned) * 100)
  const theme = getKpiPlanColor(pct, point.planned)
  card.value = fmt(point.actual)
  card.of = `из ${fmt(point.planned)}`
  card.note = `${pct}% плана`
  card.tone = theme.text
  card.bar = theme.bar
  card.width = ''
  card.style = `width: ${Math.min(pct, 100)}%`
}

async function loadKpi(targetMonth = kpiMonth.value) {
  const id = projectKey.value
  if (!id) return
  kpiLoading.value = true
  try {
    const data = await crmFetch<ProjectMonthlyKpiResponse>(`/api/projects/${id}/kpi`, {
      query: { month: targetMonth },
      credentials: 'include'
    })
    if (kpiMonth.value !== targetMonth) return

    for (const card of kpis.value) {
      if (card.key) {
        paintMetricKpi(card, data[card.key])
        continue
      }
      if (card.label === 'Работы') {
        card.value = String(data.tasks.done)
        card.of = `из ${data.tasks.total}`
        card.width = ''
        if (!data.tasks.total) {
          const emptyTheme = getKpiPlanColor(null, null)
          card.note = 'задач нет'
          card.tone = emptyTheme.text
          card.bar = emptyTheme.bar
          card.style = 'width: 0%'
        } else {
          const pct = data.tasks.pct ?? 0
          const theme = getKpiPlanColor(pct, data.tasks.total)
          card.note = `${pct}% плана`
          card.tone = theme.text
          card.bar = theme.bar
          card.style = `width: ${Math.min(pct, 100)}%`
        }
        continue
      }
      if (card.label === 'Часы') {
        card.value = String(data.hours.spent)
        card.of = data.hours.limit != null ? `из ${data.hours.limit} ч` : 'лимит не задан'
        card.width = ''
        const hoursTheme = getHoursLimitColor(data.hours.spent, data.hours.limit)
        card.tone = hoursTheme.text
        card.bar = hoursTheme.bar
        if (data.hours.limit != null && data.hours.limit > 0) {
          const pct = data.hours.pct ?? Math.round((data.hours.spent / data.hours.limit) * 100)
          card.note = `${pct}% лимита`
          card.style = `width: ${Math.min(pct, 100)}%`
        } else {
          card.note = '—'
          card.style = 'width: 0%'
        }
      }
    }
  } catch { /* ignore */ } finally {
    if (kpiMonth.value === targetMonth) kpiLoading.value = false
  }
}

async function loadMonthlyMetrics() {
  const id = projectKey.value
  if (!id) return
  try {
    const rows = await crmFetch<ProjectMonthlyMetricRow[]>(`/api/projects/${id}/metrics`, {
      credentials: 'include'
    })
    monthlyMetrics.value = rows
    if (rows.length) {
      if (chartAllPeriod.value || !chartFromMonth.value) chartFromMonth.value = rows[0]!.month
      if (chartAllPeriod.value || !chartToMonth.value) chartToMonth.value = rows[rows.length - 1]!.month
    }
  } catch { /* ignore */ }
}

async function onMetricsSaved() {
  await Promise.all([loadMonthlyMetrics(), loadKpi(kpiMonth.value)])
}

watch(kpiMonth, (targetMonth) => {
  if (projectKey.value && loaded.value) loadKpi(targetMonth)
})

async function loadAnalytics() {
  const id = projectKey.value
  const [dashboard, marker, source] = await Promise.allSettled([
    crmFetch<DashboardPayload>(`/api/projects/${id}/analytics/dashboard`, { credentials: 'include' }),
    crmFetch<{ visibilityTop10: number | null; items: MarkerItem[] }>(`/api/projects/${id}/analytics/marker-queries`, { credentials: 'include' }),
    crmFetch<{ metrikaCounter: string | null; goalIds: string[] }>(`/api/projects/${id}/source`, { credentials: 'include' })
  ])
  if (dashboard.status === 'fulfilled') visibilityTop10.value = dashboard.value.visibilityTop10
  if (marker.status === 'fulfilled') {
    markers.value = marker.value.items
    if (marker.value.items.length && !queriesText.value) {
      queriesText.value = marker.value.items.map(i => i.targetUrl ? `${i.query}; ${i.targetUrl}` : i.query).join('\n')
    }
    if (dashboard.status !== 'fulfilled') visibilityTop10.value = marker.value.visibilityTop10
  }
  if (source.status === 'fulfilled') {
    sourceForm.metrikaCounter = source.value.metrikaCounter ?? ''
    sourceForm.goalIds = source.value.goalIds.join(', ')
    seoRows.value = source.value.metrikaCounter
      ? [{ metric: 'Трафик', source: `Метрика · счётчик ${source.value.metrikaCounter}`, value: '—', updated: 'из базы' }]
      : []
  }
}

async function saveSource() {
  sourceSaving.value = true
  try {
    const goalIds = sourceForm.goalIds.split(/[,;\s]+/).map(item => item.trim()).filter(Boolean)
    const saved = await crmFetch<{ metrikaCounter: string | null; goalIds: string[] }>(`/api/projects/${projectKey.value}/source`, {
      method: 'PUT',
      body: { metrikaCounter: sourceForm.metrikaCounter.trim(), goalIds },
      credentials: 'include'
    })
    sourceForm.metrikaCounter = saved.metrikaCounter ?? ''
    sourceForm.goalIds = saved.goalIds.join(', ')
    seoRows.value = saved.metrikaCounter
      ? [{ metric: 'Трафик', source: `Метрика · счётчик ${saved.metrikaCounter}`, value: '—', updated: 'только что' }]
      : []
    notify('Параметры источника сохранены')
    await loadAnalytics()
  } catch (error: unknown) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    sourceSaving.value = false
  }
}

async function saveQueries() {
  queriesSaving.value = true
  try {
    const result = await crmFetch<{ imported: number }>(`/api/projects/${projectKey.value}/queries/import`, {
      method: 'POST',
      body: { rawText: queriesText.value },
      credentials: 'include'
    })
    notify(`Список запросов сохранён: ${result.imported}`)
    await loadAnalytics()
  } catch (error: unknown) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    queriesSaving.value = false
  }
}

const PROJECT_ROLE_LABEL: Record<ApiProjectRole, string> = {
  SEO_LEAD: 'Рук. SEO',
  PM: 'Менеджер',
  EXECUTOR: 'SEO-специалист',
  GUEST: 'Гость'
}

interface TeamViewRow {
  id: string
  userId: string
  isActive: boolean
  name: string
  initials: string
  note: string
  role: string
  projectRole: ApiProjectRole
  tone: string
  avatar: string
  isNew?: boolean
}

const team = ref<TeamViewRow[]>([])
const teamForTask = computed(() => [...new Map(team.value.filter(member => member.isActive)
  .map(member => [member.userId, member])).values()])
const responsibleUsers = ref({ pm: '', seo: '' })

async function loadProject() {
  if (!projectKey.value) return
  try {
    const row = await crmFetch<ApiProjectResponse>(`/api/projects/${projectKey.value}`, { credentials: 'include' })
    projectId.value = row.id
    projectTitle.value = row.name
    projectSite.value = row.domain || 'домен не указан'
    projectStatus.value = row.status
    clientId.value = row.client?.id ?? null
    projectStart.value = row.startDate ? new Date(row.startDate).toLocaleDateString('ru-RU') : '—'
    liveTasks.value = row.tasks ?? []
    monthScopedTasks.value = null
    roadmapStages.value = row.roadmapStages ?? []
    activePlans.value = row.monthlyPlans ?? []
    planTemplates.value = row.planTemplates?.length
      ? row.planTemplates
      : (row.monthlyPlans ?? []).map((mp, idx) => ({
          id: mp.id,
          name: mp.name,
          monthIndex: mp.monthIndex ?? idx + 1,
          items: (mp.items ?? []).map((item, iIdx) => ({
            id: item.id || `${mp.id}__${iIdx}`,
            roadmapTaskTemplateId: item.roadmapTaskTemplateId ?? null,
            title: item.title,
            hours: Number(item.hours) || 0,
            role: item.role
          }))
        }))
    projectReports.value = row.reports ?? []
    responsibleUsers.value = { pm: row.pmId ?? '', seo: row.seoId ?? '' }
    hoursLimit.value = row.hoursLimit ?? null
    spentHoursTotal.value = row.spentHoursTotal ?? 0
    finances.value = row.finances ?? null

    team.value = (row.members ?? []).map(m => {
      const label = PROJECT_ROLE_LABEL[m.projectRole] ?? m.projectRole
      return {
        id: m.id,
        userId: m.userId,
        isActive: m.isActive,
        name: m.name,
        initials: m.initials,
        note: [m.email, m.isPrimary ? 'Ответственный' : '', m.isActive ? '' : 'Доступ отключён'].filter(Boolean).join(' · '),
        role: label,
        projectRole: m.projectRole,
        tone: ROLE_TONE[label] ?? 'bg-zinc-100 text-zinc-700',
        avatar: m.projectRole === 'GUEST' ? 'bg-zinc-200 text-zinc-700' : 'bg-zinc-900 text-white'
      }
    })

  } catch (error) {
    projectTitle.value = 'Проект не найден'
    notify(apiErrorMessage(error), 'error')
  } finally {
    loaded.value = true
  }
}

onMounted(async () => {
  await Promise.all([loadProject(), loadMonthlyMetrics(), loadKpi(kpiMonth.value), loadAnalytics()])
})

/* ---------- Табы ---------- */
const tab = ref('roadmap')
const tabOptions = computed(() => [
  { value: 'roadmap', label: 'Дорожная карта' },
  { value: 'month', label: 'План месяца' },
  { value: 'reports', label: 'Отчёты', disabled: !canAny('report.view', 'portal.view'), tip: TIP_TEAM },
  { value: 'budget', label: 'Бюджет и расходы', disabled: !can('finance.hours.view'), tip: TIP_TEAM },
  { value: 'sources', label: 'Источники', disabled: hasRole(['contractor']), tip: DENY_TIP }
])

/* ---------- Дорожная карта из БД (ProjectRoadmapStage) ---------- */
const MONTH_NAMES_GEN = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']
function shortDate(d: string | null) {
  if (!d) return '—'
  const dt = new Date(d)
  if (Number.isNaN(dt.getTime())) return '—'
  return `${String(dt.getDate()).padStart(2, '0')}.${String(dt.getMonth() + 1).padStart(2, '0')}`
}

const roadmapDirs = computed(() => {
  return roadmapStages.value.map((stage, idx) => {
    const items = (stage.items ?? []).map((item) => {
      const linkedTasks = item.tasks ?? []
      return {
        id: item.id,
        stageId: stage.id,
        stageTitle: stage.title,
        title: item.title || 'Работа',
        hours: Number(item.hours) || 0,
        suggestedAssigneeId: item.role === 'seo' || item.role === 'pm' ? responsibleUsers.value[item.role] : '',
        inPlan: linkedTasks.length > 0,
        primaryTaskId: linkedTasks[0]?.id ?? null,
        tasks: linkedTasks
      }
    })
    const plannedCnt = items.filter(i => i.inPlan).length
    return {
      id: stage.id,
      name: stage.title,
      monthIndex: stage.monthIndex,
      progress: `${plannedCnt} из ${items.length} в плане`,
      open: idx === 0,
      items
    }
  })
})

/* ---------- План месяца из реальных задач ---------- */
interface Status { label: string; badge: string; dot: string }
const TASK_STATUS_STYLE: Record<string, Status> = {
  PLANNED: { label: 'Запланирована', badge: 'bg-zinc-100 text-zinc-700', dot: 'bg-zinc-500' },
  IN_PROGRESS: { label: 'В работе', badge: 'bg-blue-50 text-blue-700', dot: 'bg-blue-600' },
  ON_REVIEW: { label: 'На проверке', badge: 'bg-amber-50 text-amber-700', dot: 'bg-amber-600' },
  WAITING_CLIENT: { label: 'Ждёт клиента', badge: 'bg-violet-50 text-violet-700', dot: 'bg-violet-600' },
  DONE: { label: 'Принята', badge: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-600' }
}

const selectedPlanMonth = ref(currentYearMonth)
const monthScopedTasks = ref<ApiTask[] | null>(null)

watch(selectedPlanMonth, async (targetMonth) => {
  monthScopedTasks.value = null
  if (!projectKey.value || !loaded.value) return
  try {
    const rows = await crmFetch<ApiTask[]>(`/api/projects/${projectKey.value}/tasks`, {
      query: { planMonth: targetMonth },
      credentials: 'include'
    })
    if (selectedPlanMonth.value === targetMonth) {
      monthScopedTasks.value = rows
    }
  } catch { /* фолбэк на liveTasks */ }
})

const monthRawTasks = computed(() =>
  monthScopedTasks.value ?? liveTasks.value.filter(t => t.planMonth === selectedPlanMonth.value)
)

const monthSpentHours = computed(() => {
  const raw = monthRawTasks.value.reduce((sum, t) => sum + (Number(t.actualHours) || 0), 0)
  return Math.round(raw * 100) / 100
})

const projectHoursLimit = computed(() => {
  if (hoursLimit.value != null && hoursLimit.value > 0) return hoursLimit.value
  const budget = finances.value?.budgetMonthly
  const rate = finances.value?.ratePerHour
  return budget && rate && rate > 0 ? Math.round(budget / rate) : null
})

const monthTaskCounts = computed<Record<string, number>>(() => {
  const counts: Record<string, number> = {}
  for (const t of liveTasks.value) {
    if (t.planMonth) counts[t.planMonth] = (counts[t.planMonth] ?? 0) + 1
  }
  return counts
})

const selectedMonthLabel = computed(() => {
  const [y, m] = selectedPlanMonth.value.split('-').map(Number)
  return `${MONTHS[(m || 1) - 1] ?? ''} ${y}`
})

const monthTitle = computed(() => 'Задачи на ' + (MONTH_NAMES_GEN[Number(selectedPlanMonth.value.split('-')[1]) - 1] ?? selectedPlanMonth.value))
const monthTasks = computed(() => {
  return monthRawTasks.value.map(t => ({
    id: t.id,
    title: t.title,
    direction: t.roadmapStageTitle ?? undefined,
    executor: t.assigneeName
      ? { id: t.assigneeId ?? '', name: t.assigneeName, initials: t.assigneeInitials ?? '?' }
      : { id: '', name: 'Не назначен', initials: '—' },
    status: TASK_STATUS_STYLE[t.status] ?? TASK_STATUS_STYLE.PLANNED!,
    due: shortDate(t.deadline),
    plannedHours: t.plannedHours
  }))
})
const monthSub = computed(() => {
  const rows = monthRawTasks.value
  const n = rows.length
  if (!n) return 'На этот месяц задачи ещё не запланированы'
  const review = rows.filter(t => t.status === 'ON_REVIEW').length
  const wait = rows.filter(t => t.status === 'WAITING_CLIENT').length
  const done = rows.filter(t => t.status === 'DONE').length
  return `${n} ${plural(n, ['задача', 'задачи', 'задач'])} · ${done} принято${review ? ` · ${review} на проверке` : ''}${wait ? ` · ${wait} ждут клиента` : ''}`
})

/* ---------- Источники ---------- */
type IntStatus = 'connected' | 'expired' | 'off'
const integrations = ref<Record<'yandex' | 'google' | 'callibri', IntStatus>>({ yandex: 'off', google: 'off', callibri: 'off' })
async function readIntegrations() {
  try {
    const rows = await crmFetch<{ service: string; status: string }[]>('/api/integrations', { credentials: 'include' })
    const map = new Map(rows.map(r => [r.service, r.status]))
    integrations.value = {
      yandex: map.get('YANDEX_METRIKA') === 'CONNECTED' ? 'connected' : 'off',
      google: map.get('GOOGLE_SEARCH_CONSOLE') === 'CONNECTED' ? 'connected' : 'off',
      callibri: map.get('CALLIBRI') === 'CONNECTED' ? 'connected' : 'off'
    }
  } catch { /* ignore */ }
}
onMounted(readIntegrations)
const yandexOn = computed(() => integrations.value.yandex === 'connected')
const callibriOn = computed(() => integrations.value.callibri === 'connected')
const gscSource = computed(() => integrations.value.google === 'connected' ? `GSC · ${projectSite.value}` : 'GSC · не подключён')

interface SourceRow { metric: string; source: string; value: string; updated: string; loading?: boolean; isNew?: boolean; gsc?: boolean; callibri?: boolean; synced?: boolean }
const seoRows = ref<SourceRow[]>([])
const clientRows = ref<SourceRow[]>([])
const SOURCE_METRIC: Record<SourceConnected['type'], string> = { metrika: 'Трафик и цели', webmaster: 'Позиции и индексация', gsc: 'Показы и клики', callibri: 'Звонки и заявки' }
function onSource(s: SourceConnected) {
  const rows = s.type === 'callibri' ? clientRows : seoRows
  rows.value.push({ metric: SOURCE_METRIC[s.type], source: `${s.name} · ${s.id}`, value: '', updated: 'только что', loading: true, isNew: true })
}

const syncing = ref(false)
const lastExport = ref('сегодня в 04:15')
function sync() {
  if (syncing.value) return
  syncing.value = true
  setTimeout(() => {
    syncing.value = false
    seoRows.value.forEach(r => { if (r.synced) r.updated = 'только что' })
    lastExport.value = 'только что'
    notify('Данные за май успешно обновлены из Яндекс.Метрики')
  }, 900)
}

/* ---------- Команда ---------- */
const teamAddOpen = ref(false)
async function onTeamAdded({ userId, projectRole }: { userId: string; projectRole: ApiProjectRole }) {
  try {
    await crmFetch(`/api/projects/${projectKey.value}/members`, {
      method: 'POST',
      credentials: 'include',
      body: { userId, projectRole }
    })
    notify('Участник добавлен в команду', 'success')
    await loadProject()
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

const teamRoleOpen = ref(false)
const roleMember = ref<TeamViewRow | null>(null)
function openRole(m: TeamViewRow) {
  roleMember.value = m
  teamRoleOpen.value = true
}
async function onRoleSaved(projectRole: ApiProjectRole) {
  if (!roleMember.value) return
  const assignmentId = roleMember.value.id
  roleMember.value = null
  try {
    await crmFetch(`/api/projects/${projectKey.value}/members/${assignmentId}`, {
      method: 'PATCH',
      credentials: 'include',
      body: { projectRole }
    })
    notify('Роль участника обновлена', 'success')
    await loadProject()
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

async function removeMember(m: TeamViewRow) {
  if (!(await confirm({
    title: 'Снять проектное назначение сотрудника?',
    text: 'Доступ к проекту сохранится, если у сотрудника есть другое подходящее назначение.'
  }))) return
  try {
    await crmFetch(`/api/projects/${projectKey.value}/members/${m.id}`, {
      method: 'DELETE',
      credentials: 'include'
    })
    notify('Проектное назначение снято', 'success')
    await loadProject()
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

/* ---------- Действия проекта ---------- */
async function archive() {
  if (!(await confirm({
    title: 'Отправить проект в архив?',
    text: 'Проект уйдёт из активных. Задачи, отчёты и часы сохранятся — вернуть можно из архива.',
    ok: 'В архив'
  }))) return
  try {
    await crmFetch(`/api/projects/${projectKey.value}/archive`, { method: 'POST', credentials: 'include' })
    projectStatus.value = 'ARCHIVED'
    notify('Проект отправлен в архив', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
async function remove() {
  if (!(await confirm({
    title: `Удалить проект «${projectTitle.value}»?`,
    text: 'Удалятся дорожная карта, планы месяцев, задачи и отчёты проекта. Действие нельзя отменить.'
  }))) return
  try {
    await crmFetch(`/api/projects/${projectKey.value}`, { method: 'DELETE', credentials: 'include' })
    notify('Проект удалён', 'success')
    await navigateTo('/projects')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

const editOpen = ref(false)
async function onUpdated(p: { title?: string; site?: string; kpis: MetricKey[] }) {
  if (p.title) projectTitle.value = p.title
  if (p.site) projectSite.value = p.site
  if (p.kpis[0]) metric.value = p.kpis[0]
  await loadProject()
}
const sourceOpen = ref(false)
const loadPlanOpen = ref(false)
const workOpen = ref(false)
const scheduleOpen = ref(false)
const scheduleTarget = ref<ScheduleRoadmapTarget | null>(null)

function openScheduleItem(item: ScheduleRoadmapTarget) {
  scheduleTarget.value = item
  scheduleOpen.value = true
}

async function onPlanApplied(planMonth: string) {
  selectedPlanMonth.value = planMonth
  tab.value = 'month'
  await Promise.all([loadProject(), loadKpi(kpiMonth.value)])
}

async function onItemScheduled(_planMonth: string) {
  await Promise.all([loadProject(), loadKpi(kpiMonth.value)])
}

async function onWorkCreated() {
  await Promise.all([loadProject(), loadKpi(kpiMonth.value)])
}

const REPORT_STATUS: Record<string, { label: string; cls: string; dot: string }> = {
  DRAFT: { label: 'Черновик', cls: 'bg-zinc-100 text-zinc-700', dot: 'bg-zinc-500' },
  ON_REVIEW: { label: 'На проверке', cls: 'bg-amber-50 text-amber-700', dot: 'bg-amber-600' },
  SENT: { label: 'Отправлен', cls: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-600' },
  APPROVED: { label: 'Утверждён', cls: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-600' }
}

function fmtMoney(v: number | null | undefined, suffix = '₽') {
  return v == null ? '—' : `${v.toLocaleString('ru-RU')} ${suffix}`
}

const canDelete = computed(() => hasRole(['owner']) && can('project.delete'))
const canBrief = computed(() => hasRole(['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist']))
const canSources = computed(() => can('integrations.manage'))

const PILL = 'px-3.5 py-1.5 rounded-full bg-white border border-zinc-200 text-sm font-medium hover:bg-zinc-50 transition disabled:opacity-50 disabled:cursor-not-allowed'
const TAB_GHOST = 'h-8 lg:h-9 px-3.5 lg:px-4 rounded-full bg-white border border-zinc-200 text-xs font-medium text-zinc-700 hover:bg-zinc-50 transition shrink-0 disabled:opacity-50 disabled:cursor-not-allowed'
const TD = 'md:px-3 md:py-3 lg:py-4 text-sm min-w-0 before:block before:text-[11px] before:text-zinc-500 before:mb-0.5 before:content-[attr(data-label)] md:before:hidden'
const TD_END = 'md:px-4 lg:px-6 md:py-3 lg:py-4 text-sm min-w-0 before:block before:text-[11px] before:text-zinc-500 before:mb-0.5 before:content-[attr(data-label)] md:before:hidden'
const TH = 'text-xs font-medium text-zinc-500 whitespace-nowrap py-3'
const ROW = 'hover:bg-zinc-50/50 transition grid grid-cols-2 gap-x-4 gap-y-3 p-4 md:p-0 md:table-row'
const TAG = 'inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap'
</script>

<template>
  <PageSplit :title="projectTitle" :back="{ to: '/projects', label: 'Проекты' }" :crumbs="crumbs">
    <template #actions>
      <AccessGate :allowed="can('project.update')" :tip="TIP_TEAM">
        <UButton color="white" :disabled="!can('project.update')" class="gap-1.5 shrink-0" @click="editOpen = true">
          <svg class="w-3.5 h-3.5 text-zinc-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
          <span class="sm:hidden">Настройки</span><span class="hidden sm:inline">Настройки проекта</span>
        </UButton>
      </AccessGate>
    </template>

    <template #top>
      <div>
        <h2 class="text-2xl lg:text-3xl font-semibold tracking-tight">{{ projectTitle }}</h2>
        <p class="text-sm text-zinc-500 mt-1">{{ projectSite }} · Старт {{ projectStart }}<span v-if="projectStatus === 'ARCHIVED'" class="ml-2 text-amber-700 font-medium">· В архиве</span></p>
        <div class="flex flex-wrap gap-2 mt-3">
          <NuxtLink to="/audit" class="px-3.5 py-1.5 rounded-full bg-white border border-zinc-200 text-sm font-medium hover:bg-zinc-50 transition">ИИ-аудит</NuxtLink>
          <AccessGate :allowed="canBrief" :tip="TIP_TEAM">
            <NuxtLink
              :to="clientId ? `/brief?client=${clientId}` : '/brief'"
              class="inline-flex items-center justify-center shrink-0"
              :class="[PILL, !canBrief && 'opacity-50']"
              :aria-disabled="!canBrief || undefined"
              :tabindex="canBrief ? undefined : -1"
            >Бриф проекта</NuxtLink>
          </AccessGate>
          <AccessGate :allowed="can('project.update')" :tip="TIP_TEAM">
            <button type="button" :disabled="!can('project.update')" :class="PILL" @click="metricsPlanOpen = true">План метрик</button>
          </AccessGate>
          <AccessGate :allowed="can('project.update')" :tip="TIP_TEAM">
            <button type="button" :disabled="!can('project.update')" :class="PILL" @click="factOpen = true">Внести факт за месяц</button>
          </AccessGate>
          <AccessGate :allowed="can('project.assign_team')" :tip="TIP_TEAM">
          </AccessGate>
          <AccessGate :allowed="can('project.archive')" :tip="TIP_TEAM">
            <button type="button" :disabled="!can('project.archive')" :class="PILL" @click="archive">В архив</button>
          </AccessGate>
          <AccessGate :allowed="canDelete" tip="Удаление проекта доступно только владельцу компании">
            <button
              type="button"
              :disabled="!canDelete"
              data-deny-tip="Удаление проекта доступно только владельцу компании"
              class="px-3.5 py-1.5 rounded-full bg-white border border-zinc-200 text-sm font-medium text-red-600 hover:bg-red-50 transition disabled:opacity-50 disabled:cursor-not-allowed"
              @click="remove"
            >Удалить</button>
          </AccessGate>
        </div>
      </div>

      <section class="w-full bg-white rounded-3xl border border-zinc-200/70 p-4 sm:p-6 shadow-sm space-y-4">
        <div class="flex flex-wrap items-center justify-end gap-2">
          <span v-if="kpiLoading" class="text-xs text-zinc-400">Обновление…</span>
          <UiMonthNav v-model="kpiMonth" />
        </div>
        <div class="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4 w-full">
          <div
            v-for="k in kpis"
            :key="k.label"
            class="bg-zinc-50/70 border border-zinc-200/70 rounded-2xl p-4 flex flex-col justify-between min-w-0"
            :class="k.wide && 'col-span-2 lg:col-span-1'"
          >
            <div class="text-xs font-medium text-zinc-500 truncate mb-1">{{ k.label }}</div>
            <div class="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-1.5 min-w-0">
              <span class="text-lg sm:text-2xl font-bold tracking-tight text-ink tabular-nums leading-tight">{{ k.value }}</span>
              <span class="text-[11px] sm:text-xs text-zinc-400 tabular-nums">{{ k.of }}</span>
            </div>
            <div class="mt-2 h-1.5 bg-zinc-200/70 rounded-full overflow-hidden w-full">
              <div class="h-full rounded-full" :class="[k.bar, k.width]" :style="k.style" />
            </div>
            <div class="text-xs font-medium tabular-nums mt-1" :class="k.tone">{{ k.note }}</div>
          </div>
        </div>
      </section>

      <div id="analytics" ref="analytics" class="w-full scroll-mt-20">
        <SharedProjectDynamicsCard
          v-model:metric="metric"
          v-model:all-period="chartAllPeriod"
          v-model:from-month="chartFromMonth"
          v-model:to-month="chartToMonth"
          title="Динамика проекта"
          :months="metrics.months"
          :full-months="metrics.fullMonths"
          :series="metrics.series"
          :metric-options="metricOptions"
          :highlight="highlight"
        />
      </div>

      <section class="w-full bg-white rounded-2xl shadow-card p-4 lg:p-5">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-1">
          <h3 class="text-sm font-semibold tracking-tight">Маркерные запросы (ТОП)</h3>
          <span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-zinc-100 text-zinc-700 tabular-nums">Видимость ядра: {{ visibilityLabel }} в ТОП-10</span>
        </div>
        <p v-if="!markers.length" class="text-sm text-zinc-500 mt-3">Маркерных запросов пока нет. Добавьте фразы во вкладке «Источники».</p>
        <ul v-else class="mt-1 divide-y divide-zinc-100">
          <li v-for="item in markers" :key="item.id" class="py-2.5 flex items-start justify-between gap-3">
            <div class="min-w-0">
              <div class="text-sm font-medium truncate">{{ item.query }}</div>
              <div v-if="item.targetUrl" class="text-[11px] text-zinc-400 truncate">{{ item.targetUrl }}</div>
            </div>
            <span class="shrink-0 inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums" :class="positionBadge(item).cls">{{ positionBadge(item).text }}</span>
          </li>
        </ul>
      </section>

      <div class="w-full max-w-full bg-white rounded-2xl shadow-card overflow-hidden p-3 lg:p-3.5 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3">
        <UiSegmented v-model="tab" :options="tabOptions" :hash="true" aria-label="Разделы проекта" class="min-w-0" />
        <div class="flex items-center gap-2 shrink-0 ml-auto">
          <div v-if="tab === 'roadmap' || tab === 'month'" class="flex items-center gap-2">
            <UButton v-if="tab === 'month' && can('task.create')" color="white"
              :to="{ path: '/tasks/new', query: { project: projectId, planMonth: selectedPlanMonth } }">Добавить задачу</UButton>
            <AccessGate :allowed="can('project.update')" :tip="TIP_TEAM">
              <button type="button" :disabled="!can('project.update')" :class="TAB_GHOST" @click="loadPlanOpen = true">Загрузить план</button>
            </AccessGate>
            <AccessGate :allowed="can('task.create')" :tip="TIP_TEAM">
              <UButton :disabled="!can('task.create')" class="shrink-0" @click="workOpen = true">+ Работа</UButton>
            </AccessGate>
          </div>
          <div v-else-if="tab === 'reports'" class="flex items-center gap-2">
            <AccessGate :allowed="can('report.draft')" :tip="TIP_TEAM">
              <UButton to="/reports" :disabled="!can('report.draft')" class="shrink-0">+ Отчёт</UButton>
            </AccessGate>
          </div>
          <div v-else-if="tab === 'sources'" class="flex items-center gap-2">
            <AccessGate :allowed="canSources" :tip="TIP_SYSTEM">
              <UButton :disabled="!canSources" class="shrink-0" @click="sourceOpen = true">+ Источник</UButton>
            </AccessGate>
          </div>
        </div>
      </div>
    </template>

    <ProjectPlanningControls
      v-if="projectId && (tab === 'roadmap' || tab === 'month')"
      :key="tab"
      :project-id="projectKey"
      :mode="tab"
      :month="selectedPlanMonth"
      :stages="roadmapStages"
      :active-plan="activePlans.find(plan => plan.periodMonth.slice(0, 7) === selectedPlanMonth)?.name ?? null"
      :free-tasks="liveTasks.filter(task => !task.monthlyPlanId)"
      @changed="loadProject"
    />

    <!-- ДОРОЖНАЯ КАРТА -->
    <div v-if="tab === 'roadmap'" class="space-y-6">
      <section class="bg-white rounded-2xl shadow-card overflow-hidden">
        <div class="px-4 lg:px-6 py-4 flex items-center justify-between">
          <h3 class="text-sm font-semibold tracking-tight">Дорожная карта</h3>
        </div>
        <div v-if="loaded && !roadmapDirs.length" class="border-t border-zinc-100 px-4 lg:px-6 py-10 text-center">
          <div class="text-sm font-medium text-zinc-900">Дорожная карта не привязана</div>
          <div class="text-xs text-zinc-500 mt-1">Выберите шаблон при создании проекта или добавьте задачи вручную во вкладке «План месяца».</div>
        </div>
        <div v-else class="border-t border-zinc-100 divide-y divide-zinc-100">
          <details v-for="d in roadmapDirs" :key="d.id" :open="d.open" class="group">
            <summary class="px-4 lg:px-6 py-4 flex items-center justify-between cursor-pointer list-none hover:bg-zinc-50/50 transition gap-3">
              <div class="flex items-center gap-3 lg:gap-4 min-w-0">
                <svg class="w-3 h-3 text-zinc-500 transition-transform group-open:rotate-90 shrink-0" viewBox="0 0 12 12" fill="none"><path d="M4 2l4 4-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
                <span class="text-sm font-semibold text-zinc-900 truncate">{{ d.name }}</span>
              </div>
              <div class="text-xs text-zinc-400 tabular-nums shrink-0">{{ d.progress }}</div>
            </summary>
            <ul class="px-4 lg:px-6 pb-4 border-t border-zinc-100 pt-3 divide-y divide-zinc-50">
              <li v-for="it in d.items" :key="it.id" class="flex items-center justify-between gap-4 py-2.5 pl-6 lg:pl-8">
                <div class="flex items-center gap-2.5 min-w-0">
                  <NuxtLink
                    v-if="it.inPlan && it.primaryTaskId"
                    :to="`/tasks/${it.primaryTaskId}`"
                    class="text-sm font-medium text-zinc-800 hover:underline truncate"
                  >{{ it.title }}</NuxtLink>
                  <span v-else class="text-sm font-medium text-zinc-800 truncate">{{ it.title }}</span>
                  <SharedStatusBadge
                    :label="it.inPlan ? 'В плане' : 'Не в плане'"
                    :badge-class="it.inPlan ? 'bg-blue-50 text-blue-700' : 'bg-zinc-100 text-zinc-600'"
                  />
                </div>
                <div class="shrink-0 text-right">
                  <NuxtLink
                    v-if="it.inPlan && it.primaryTaskId"
                    :to="`/tasks/${it.primaryTaskId}`"
                    class="text-xs font-medium text-blue-600 hover:underline whitespace-nowrap"
                  >Задача →</NuxtLink>
                  <button
                    v-else
                    type="button"
                    class="text-xs font-medium text-zinc-600 hover:text-zinc-900 transition whitespace-nowrap"
                    @click="openScheduleItem({ id: it.id, title: it.title, stageTitle: it.stageTitle, hours: it.hours, suggestedAssigneeId: it.suggestedAssigneeId })"
                  >+ Запланировать</button>
                </div>
              </li>
            </ul>
          </details>
        </div>
      </section>
    </div>

    <!-- ПЛАН МЕСЯЦА -->
    <div v-else-if="tab === 'month'" class="space-y-6">
      <section class="bg-white rounded-2xl shadow-card overflow-hidden">
        <div class="px-4 lg:px-6 py-4 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <h3 class="text-sm font-semibold tracking-tight">{{ monthTitle }}</h3>
            <p class="text-xs text-zinc-500 mt-0.5">{{ monthSub }}</p>
          </div>
          <UiMonthNav v-model="selectedPlanMonth" />
        </div>

        <div v-if="loaded && !monthTasks.length" class="border-t border-zinc-100 px-4 lg:px-6 py-10 text-center">
          <div class="text-sm font-medium text-zinc-900">На {{ selectedMonthLabel }} задачи ещё не запланированы</div>
          <div class="text-xs text-zinc-500 mt-1">Загрузите готовый план из шаблона в правом верхнем углу или запланируйте отдельные работы из дорожной карты</div>
        </div>
        <div v-else class="overflow-x-auto border-t border-zinc-100">
          <table class="w-full block md:table">
            <thead class="hidden md:table-header-group">
              <tr class="border-b border-zinc-100">
                <th class="text-left px-4 lg:px-6" :class="TH">Задача</th>
                <th class="text-left px-3" :class="TH">Исполнитель</th>
                <th class="text-left px-3" :class="TH">Статус</th>
                <th class="text-right px-4 lg:px-6" :class="TH">Срок</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-zinc-100 block md:table-row-group">
              <tr v-for="t in monthTasks" :key="t.id" :class="ROW">
                <td class="md:px-4 lg:px-6 md:py-3 lg:py-4 col-span-2 md:col-span-1">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <NuxtLink :to="`/tasks/${t.id}`" class="text-base font-medium hover:underline">{{ t.title }}</NuxtLink>
                  </div>
                  <div v-if="t.direction" class="text-xs text-zinc-500 mt-0.5">{{ t.direction }}</div>
                </td>
                <td data-label="Исполнитель" :class="TD">
                  <div class="flex items-center gap-2">
                    <span class="w-7 h-7 rounded-full bg-zinc-900 text-white text-[10px] font-semibold flex items-center justify-center shrink-0 ring-2 ring-white">{{ t.executor.initials }}</span>
                    <span class="text-sm whitespace-nowrap">{{ t.executor.name }}</span>
                  </div>
                </td>
                <td data-label="Статус" :class="TD">
                  <SharedStatusBadge :label="t.status.label" :badge-class="t.status.badge" />
                </td>
                <td data-label="Срок" :class="TD_END" class="md:text-right whitespace-nowrap tabular-nums text-zinc-500">{{ t.due }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>

    <!-- ОТЧЁТЫ -->
    <ProjectBudgetPanel v-else-if="tab === 'budget'" :project-id="projectKey" :default-month="kpiMonth" />
    <div v-else-if="tab === 'reports'" class="space-y-6">
      <section class="bg-white rounded-2xl shadow-card overflow-hidden">
        <div class="px-4 lg:px-6 py-4">
          <h3 class="text-sm font-semibold tracking-tight">Отчёты клиенту</h3>
        </div>
        <p v-if="loaded && !projectReports.length" class="border-t border-zinc-100 px-4 lg:px-6 py-8 text-sm text-zinc-500">Отчётов по проекту пока нет.</p>
        <ul v-else class="divide-y divide-zinc-100 border-t border-zinc-100">
          <li v-for="r in projectReports" :key="r.id">
            <NuxtLink :to="`/reports/${r.id}`" class="px-4 lg:px-6 py-4 flex items-center justify-between gap-3 hover:bg-zinc-50 transition">
              <div class="min-w-0">
                <div class="text-sm font-medium">{{ r.title }}</div>
                <div class="text-xs text-zinc-500 mt-0.5">{{ r.sentAt ? `Отправлен ${shortDate(r.sentAt)} · ${r.sentToEmail ?? ''}` : `Создан ${shortDate(r.createdAt)}` }}</div>
              </div>
              <SharedStatusBadge
                :label="REPORT_STATUS[r.status]?.label ?? r.status"
                :badge-class="REPORT_STATUS[r.status]?.cls ?? 'bg-zinc-100 text-zinc-700'"
              />
            </NuxtLink>
          </li>
        </ul>
      </section>
    </div>

    <!-- ИСТОЧНИКИ -->
    <div v-else-if="tab === 'sources'" class="space-y-6">
      <section class="bg-white rounded-2xl shadow-card p-4 lg:p-6 space-y-4">
        <div>
          <h3 class="text-sm font-semibold tracking-tight">Привязка Яндекс.Метрики</h3>
          <p class="text-xs text-zinc-500 mt-0.5">Без токена интеграции график остаётся на ручных фактах.</p>
        </div>
        <div class="grid sm:grid-cols-2 gap-3">
          <label class="block">
            <span class="block text-xs font-medium text-zinc-500 mb-1.5">Номер счётчика</span>
            <input v-model="sourceForm.metrikaCounter" type="text" inputmode="numeric" placeholder="94512367" class="w-full h-10 px-3 rounded-xl border border-zinc-200 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-accent/30">
          </label>
          <label class="block">
            <span class="block text-xs font-medium text-zinc-500 mb-1.5">Номера целей через запятую</span>
            <input v-model="sourceForm.goalIds" type="text" placeholder="31245612, 31245615" class="w-full h-10 px-3 rounded-xl border border-zinc-200 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-accent/30">
          </label>
        </div>
        <UButton :loading="sourceSaving" :disabled="sourceSaving" @click="saveSource">Сохранить параметры источника</UButton>
      </section>

      <section class="bg-white rounded-2xl shadow-card p-4 lg:p-6 space-y-4">
        <div>
          <h3 class="text-sm font-semibold tracking-tight">Семантическое ядро проекта</h3>
          <p class="text-xs text-zinc-500 mt-0.5">Первые 10 фраз становятся маркерными.</p>
        </div>
        <textarea v-model="queriesText" rows="6" class="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-accent/30" :placeholder="queryPlaceholder" />
        <UButton :loading="queriesSaving" :disabled="queriesSaving" @click="saveQueries">Сохранить список запросов</UButton>
      </section>

      <div v-if="!yandexOn" class="rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-4 sm:px-5 flex flex-col sm:flex-row sm:items-center gap-3">
        <div class="min-w-0 flex-1">
          <div class="text-sm font-medium text-amber-950">Автоматический сбор данных не настроен</div>
          <p class="text-xs text-amber-900/80 mt-1 leading-relaxed">Вы можете вносить фактические показатели вручную в разделе аналитики проекта.</p>
        </div>
        <AccessGate :allowed="can('project.update')" :tip="TIP_TEAM">
          <button type="button" :disabled="!can('project.update')" class="shrink-0 h-9 px-4 rounded-full bg-white border border-amber-200 text-sm font-medium text-amber-950 hover:bg-amber-100/60 transition inline-flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed" @click="factOpen = true">Внести факт за месяц</button>
        </AccessGate>
      </div>

      <section v-if="yandexOn" class="bg-white rounded-2xl shadow-card overflow-hidden">
        <div class="px-4 lg:px-6 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <div class="flex items-center gap-3 flex-1 min-w-0">
            <span class="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
            <div class="min-w-0">
              <h3 class="text-sm font-semibold tracking-tight">Привязанные счётчики</h3>
              <p class="text-xs text-zinc-500 mt-0.5">Источники данных проекта «{{ projectTitle }}»</p>
            </div>
          </div>
          <AccessGate :allowed="can('project.sources.link')" :tip="TIP_SYSTEM">
            <button type="button" :disabled="!can('project.sources.link') || syncing" class="shrink-0 h-9 px-3.5 rounded-full bg-white border border-zinc-200 text-xs font-medium hover:bg-zinc-50 transition inline-flex items-center gap-1.5 disabled:cursor-not-allowed" :class="!can('project.sources.link') && 'opacity-50'" @click="sync">
              <svg class="w-3.5 h-3.5" :class="syncing && 'animate-spin'" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
              Синхронизировать данные
            </button>
          </AccessGate>
        </div>
        <ul class="border-t border-zinc-100 divide-y divide-zinc-100">
          <li v-if="sourceForm.metrikaCounter" class="px-4 lg:px-6 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
            <span class="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center font-bold shrink-0">Я</span>
            <div class="min-w-0 flex-1">
              <div class="text-sm font-medium">Яндекс.Метрика</div>
              <div class="text-xs text-zinc-500 mt-0.5 tabular-nums">ID счётчика <span class="text-zinc-800 font-medium">{{ sourceForm.metrikaCounter }}</span></div>
            </div>
            <SharedStatusBadge label="Активен" tone="emerald" />
          </li>
          <li v-else class="px-4 lg:px-6 py-8 text-sm text-zinc-500">Счётчики не подключены</li>
        </ul>
      </section>

      <section
        v-for="block in [
          { key: 'seo', dot: 'bg-blue-600', title: 'SEO-инструменты', sub: 'Метрика, Вебмастер, GSC', rows: seoRows },
          { key: 'client', dot: 'bg-amber-600', title: 'Клиентские метрики', sub: 'Коллтрекинг и CRM', rows: clientRows }
        ]"
        :key="block.key"
        class="bg-white rounded-2xl shadow-card overflow-hidden"
      >
        <div class="px-4 lg:px-6 py-4 flex items-center gap-3">
          <span class="w-2 h-2 rounded-full shrink-0" :class="block.dot" />
          <div class="flex-1 min-w-0">
            <h3 class="text-sm font-semibold tracking-tight">{{ block.title }}</h3>
            <p class="text-xs text-zinc-500 mt-0.5">{{ block.sub }}</p>
          </div>
        </div>
        <div class="overflow-x-auto border-t border-zinc-100">
          <table class="w-full block md:table">
            <thead class="hidden md:table-header-group">
              <tr class="border-b border-zinc-100">
                <th class="text-left px-4 lg:px-6" :class="TH">Метрика</th>
                <th class="text-left px-3" :class="TH">Источник</th>
                <th class="text-right px-3" :class="TH">Значение</th>
                <th class="text-right px-4 lg:px-6" :class="TH">Обновлено</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-zinc-100 block md:table-row-group">
              <template v-for="r in block.rows" :key="r.metric + r.source">
                <tr v-if="!r.callibri || callibriOn" :class="[ROW, r.isNew && 'bg-accent/5']">
                  <td class="md:px-4 lg:px-6 md:py-3 lg:py-4 text-sm font-medium col-span-2 md:col-span-1">{{ r.metric }}</td>
                  <td data-label="Источник" :class="TD" class="text-zinc-500">{{ r.gsc ? gscSource : r.source }}</td>
                  <td data-label="Значение" :class="TD" class="md:text-right tabular-nums">
                    <span v-if="r.loading" class="text-xs font-medium text-blue-700">загружается</span>
                    <template v-else>{{ r.value }}</template>
                  </td>
                  <td data-label="Обновлено" :class="TD_END" class="md:text-right text-zinc-500 tabular-nums whitespace-nowrap">{{ r.updated }}</td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
        <div v-if="block.key === 'client' && !callibriOn" class="px-4 lg:px-6 py-5 text-sm text-zinc-500 border-t border-zinc-100">
          Callibri не подключён на уровне компании — лиды из звонков можно внести вручную через «Внести факт».
        </div>
      </section>
    </div>

    <template #aside>
      <section class="bg-white rounded-2xl shadow-card p-5">
        <div class="flex items-center justify-between mb-4">
          <h3 class="text-sm font-semibold tracking-tight">Команда проекта</h3>
          <AccessGate :allowed="can('project.assign_team')" tip="Назначать команду проекта могут менеджер и руководство">
            <button type="button" :disabled="!can('project.assign_team')" data-deny-tip="Назначать команду проекта могут менеджер и руководство" class="text-xs text-zinc-500 hover:text-zinc-900 transition disabled:opacity-50 disabled:cursor-not-allowed" @click="teamAddOpen = true">+ Добавить</button>
          </AccessGate>
        </div>
        <p v-if="loaded && !team.length" class="px-5 py-6 -mx-5 border-t border-zinc-100 text-sm text-zinc-500">Команда пока не назначена</p>
        <ul v-else class="divide-y divide-zinc-100 -mx-5 border-t border-zinc-100">
          <li v-for="m in team" :key="m.id" class="px-5 py-3 flex items-center gap-3" :class="m.isNew && 'bg-accent/5'">
            <span class="w-8 h-8 rounded-full text-[10px] font-semibold flex items-center justify-center shrink-0" :class="m.avatar">{{ m.initials }}</span>
            <div class="min-w-0 flex-1"><div class="text-sm font-medium">{{ m.name }}</div><div class="text-xs text-zinc-500">{{ m.note }}</div></div>
            <AccessGate :allowed="can('project.assign_team')" :tip="TIP_SYSTEM">
              <button type="button" :disabled="!can('project.assign_team')" class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium shrink-0 hover:ring-2 hover:ring-accent/20 transition disabled:opacity-50 disabled:cursor-not-allowed" :class="m.tone" @click="openRole(m)">{{ m.role }}</button>
            </AccessGate>
            <AccessGate :allowed="can('project.assign_team')" tip="Убирать участников команды могут менеджер и руководство">
              <button type="button" :disabled="!can('project.assign_team')" data-deny-tip="Убирать участников команды могут менеджер и руководство" aria-label="Удалить из команды" class="h-7 w-7 rounded-full hover:bg-red-50 hover:text-red-600 text-zinc-400 flex items-center justify-center transition shrink-0 disabled:opacity-50 disabled:cursor-not-allowed" @click="removeMember(m)">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </AccessGate>
          </li>
        </ul>
      </section>

      <section v-if="can('finance.fee.view')" class="bg-white rounded-2xl shadow-card p-5">
        <h3 class="text-sm font-semibold tracking-tight mb-4">Финансы проекта</h3>
        <dl class="grid grid-cols-3 gap-3 pt-4 border-t border-zinc-100">
          <div class="min-w-0">
            <dt class="text-xs text-zinc-500 whitespace-nowrap mb-0.5">Чек в месяц</dt>
            <dd class="text-sm sm:text-base font-semibold tabular-nums whitespace-nowrap">{{ fmtMoney(finances?.budgetMonthly) }}</dd>
          </div>
          <div class="min-w-0">
            <dt class="text-xs text-zinc-500 whitespace-nowrap mb-0.5">Ставка</dt>
            <dd class="text-sm sm:text-base font-semibold tabular-nums whitespace-nowrap">{{ fmtMoney(finances?.ratePerHour, '₽/ч') }}</dd>
          </div>
          <div class="min-w-0">
            <dt class="text-xs text-zinc-500 whitespace-nowrap mb-0.5">Время</dt>
            <dd
              class="text-sm sm:text-base font-semibold tabular-nums whitespace-nowrap"
              :class="projectHoursLimit != null && monthSpentHours > projectHoursLimit && 'text-red-600'"
            >{{ projectHoursLimit != null ? `${monthSpentHours} / ${projectHoursLimit} ч` : `${monthSpentHours} ч` }}</dd>
          </div>
        </dl>
      </section>
    </template>

    <ModalsProjectEdit v-model="editOpen" @updated="onUpdated" />
    <ModalsProjectMetricsPlanModal v-model="metricsPlanOpen" :project-id="projectKey" :project-name="projectTitle" :monthly-metrics="monthlyMetrics" :initial-year="Number(kpiMonth.slice(0, 4))" @saved="onMetricsSaved" />
    <ModalsProjectMetricFactModal v-model="factOpen" :project-id="projectKey" :project-name="projectTitle" :monthly-metrics="monthlyMetrics" :default-month="kpiMonth" @saved="onMetricsSaved" />
    <ModalsSource v-model="sourceOpen" @connected="onSource" />
    <ModalsTeamAdd v-model="teamAddOpen" :project="projectTitle" :assignments="team" @added="onTeamAdded" />
    <ModalsTeamRole v-model="teamRoleOpen" :name="roleMember?.name" :current="roleMember?.projectRole" @saved="onRoleSaved" />
    <ModalsLoadMonthPlanModal v-model="loadPlanOpen" :project-id="projectKey" :plans="planTemplates" :month-task-counts="monthTaskCounts" :default-month="selectedPlanMonth" @applied="onPlanApplied" />
    <ModalsScheduleRoadmapWorkModal v-model="scheduleOpen" :project-id="projectKey" :item="scheduleTarget" :members="teamForTask" :month-task-counts="monthTaskCounts" :default-month="selectedPlanMonth" @scheduled="onItemScheduled" />
    <ProjectWorkModal v-model="workOpen" :project-id="projectKey" :stages="roadmapStages" :members="teamForTask" :month-task-counts="monthTaskCounts" :default-month="selectedPlanMonth" @created="onWorkCreated" />
  </PageSplit>
</template>
