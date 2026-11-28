<script setup lang="ts">
// project.html → Сетка 2 (Split): шапка проекта, KPI, динамика, табы «Дорожная карта / План месяца / Отчёты / Источники», сайдбар команды и финансов.
import type { FactSaved, MetricKey, ProjectMetrics, SourceConnected, TeamPerson } from '~/types/project'
import { ROLE_TONE, readProjectKpis } from '~/types/project'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'pm', 'employee'] })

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
  roadmapStageId: string | null
  roadmapStageTitle: string | null
  monthlyPlanId: string | null
  assigneeId: string | null
  assigneeName: string | null
  assigneeInitials: string | null
}

interface ApiStage {
  id: string
  title: string
  monthIndex: number
  periodMonth: string
  items: { roadmapTaskTemplateId?: string | null; title?: string; hours?: number; role?: string }[]
}

interface ApiMonthlyPlan {
  id: string
  name: string
  monthIndex: number
  periodMonth: string
  items: { title: string; hours: number; role?: string }[]
}

interface ApiMember {
  userId: string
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
    cost: number | null
    margin: number | null
    marginPct: number | null
  } | null
  client: { id: string; name: string } | null
  members: ApiMember[]
  roadmapStages: ApiStage[]
  monthlyPlans: ApiMonthlyPlan[]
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
const projectMonthlyPlans = ref<ApiMonthlyPlan[]>([])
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
interface Kpi { key?: MetricKey; label: string; value: string; of: string; bar: string; width: string; style?: string; note: string; tone: string; wide?: boolean }
const kpis = ref<Kpi[]>([
  { key: 'traffic', label: 'Трафик', value: '0', of: 'из 0', bar: 'bg-zinc-300', width: 'w-0', note: 'нет данных', tone: 'text-zinc-500' },
  { key: 'leads', label: 'Лиды', value: '0', of: 'из 0', bar: 'bg-zinc-300', width: 'w-0', note: 'нет данных', tone: 'text-zinc-500' },
  { key: 'top10', label: 'ТОП-10', value: '0', of: 'из 0', bar: 'bg-zinc-300', width: 'w-0', note: 'нет данных', tone: 'text-zinc-500' },
  { label: 'Работы', value: '0', of: 'из 0', bar: 'bg-zinc-300', width: 'w-0', note: '0% плана', tone: 'text-zinc-500' },
  { label: 'Часы', value: '0', of: 'лимит не задан', bar: 'bg-zinc-300', width: 'w-0', note: '—', tone: 'text-zinc-500', wide: true }
])

/* ---------- Динамика проекта ---------- */
const metrics = ref<ProjectMetrics>({
  months: [],
  series: {
    traffic: { label: 'Трафик', color: '#0071e3', fact: [], plan: [] },
    leads: { label: 'Лиды', color: '#059669', fact: [], plan: [] },
    top10: { label: '% в ТОП-10', color: '#7c3aed', suffix: '%', fact: [], plan: [] }
  }
})
const chartCaption = ref('Факты и план показателей по месяцам')

interface MarkerItem {
  id: string
  query: string
  targetUrl: string | null
  position: number | null
  delta: number | null
}
interface DashboardPayload {
  mode: 'live' | 'fallback'
  periodLabel: string
  visibilityTop10: number | null
  months: string[]
  series: Record<MetricKey, { fact: number[]; plan: number[] }>
  kpi: Record<MetricKey, { fact: number; plan: number; pct: number }>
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
const TONE = (pct: number) => pct >= 100 ? ['text-emerald-700', 'bg-emerald-500'] : pct >= 90 ? ['text-amber-700', 'bg-amber-500'] : ['text-red-700', 'bg-red-500']
async function onFact({ index, values, monthKey }: FactSaved) {
  const m = metrics.value
  if (index >= 0 && index < m.months.length) {
    ;(Object.keys(values) as MetricKey[]).forEach(k => { m.series[k].fact[index] = values[k] })
  }
  if (monthKey) {
    try {
      await $fetch(`/api/projects/${projectKey.value}/metrics/fact`, {
        method: 'PUT',
        credentials: 'include',
        body: {
          month: monthKey,
          factTraffic: Math.round(values.traffic),
          factLeads: Math.round(values.leads),
          factTop10: Number(values.top10)
        }
      })
      await loadAnalytics()
    } catch (error) {
      notify(apiErrorMessage(error), 'error')
    }
  }
}

function paintKpi(card: Kpi, fact: number, plan: number, percent: number) {
  const [text, bar] = TONE(percent) as [string, string]
  const digits = card.key === 'top10' ? 1 : 0
  card.value = fact.toLocaleString('ru-RU', { maximumFractionDigits: digits })
  card.of = `из ${plan.toLocaleString('ru-RU', { maximumFractionDigits: digits })}`
  card.note = `${percent}% плана`
  card.tone = text
  card.bar = bar
  card.width = ''
  card.style = `width: ${Math.min(percent, 100)}%`
}

function applyDashboard(data: DashboardPayload) {
  if (data.months.length >= 2) {
    (Object.keys(data.series) as MetricKey[]).forEach(key => {
      metrics.value.series[key].fact = data.series[key].fact
      metrics.value.series[key].plan = data.series[key].plan
    })
    metrics.value.months = data.months
    chartCaption.value = `${data.periodLabel} · пунктир — план из дорожной карты`
  }
  visibilityTop10.value = data.visibilityTop10
  kpis.value.forEach(card => {
    if (!card.key) return
    const point = data.kpi[card.key]
    paintKpi(card, point.fact, point.plan, point.pct)
  })
}

async function loadAnalytics() {
  const id = projectKey.value
  const [dashboard, marker, source] = await Promise.allSettled([
    $fetch<DashboardPayload>(`/api/projects/${id}/analytics/dashboard`, { credentials: 'include' }),
    $fetch<{ visibilityTop10: number | null; items: MarkerItem[] }>(`/api/projects/${id}/analytics/marker-queries`, { credentials: 'include' }),
    $fetch<{ metrikaCounter: string | null; goalIds: string[] }>(`/api/projects/${id}/source`, { credentials: 'include' })
  ])
  if (dashboard.status === 'fulfilled') applyDashboard(dashboard.value)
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
    const saved = await $fetch<{ metrikaCounter: string | null; goalIds: string[] }>(`/api/projects/${projectKey.value}/source`, {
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
    const result = await $fetch<{ imported: number }>(`/api/projects/${projectKey.value}/queries/import`, {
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
  GUEST: 'Подрядчик'
}

interface TeamViewRow {
  id: string
  userId: string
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

async function loadProject() {
  if (!projectKey.value) return
  try {
    const row = await $fetch<ApiProjectResponse>(`/api/projects/${projectKey.value}`, { credentials: 'include' })
    projectId.value = row.id
    projectTitle.value = row.name
    projectSite.value = row.domain || 'домен не указан'
    projectStatus.value = row.status
    clientId.value = row.client?.id ?? null
    projectStart.value = row.startDate ? new Date(row.startDate).toLocaleDateString('ru-RU') : '—'
    if (row.startDate) month.value = row.startDate.slice(0, 7)
    liveTasks.value = row.tasks ?? []
    roadmapStages.value = row.roadmapStages ?? []
    projectMonthlyPlans.value = row.monthlyPlans ?? []
    projectReports.value = row.reports ?? []
    hoursLimit.value = row.hoursLimit ?? null
    spentHoursTotal.value = row.spentHoursTotal ?? 0
    finances.value = row.finances ?? null

    team.value = (row.members ?? []).map(m => {
      const label = PROJECT_ROLE_LABEL[m.projectRole] ?? m.projectRole
      return {
        id: m.userId,
        userId: m.userId,
        name: m.name,
        initials: m.initials,
        note: m.email,
        role: label,
        projectRole: m.projectRole,
        tone: ROLE_TONE[label] ?? 'bg-zinc-100 text-zinc-700',
        avatar: m.projectRole === 'GUEST' ? 'bg-zinc-200 text-zinc-700' : 'bg-zinc-900 text-white'
      }
    })

    const doneCount = liveTasks.value.filter(t => t.status === 'DONE').length
    const totalTasks = liveTasks.value.length
    const workPct = totalTasks ? Math.round((doneCount / totalTasks) * 100) : 0
    const worksCard = kpis.value.find(c => c.label === 'Работы')
    if (worksCard) {
      const [tone, bar] = TONE(workPct) as [string, string]
      worksCard.value = String(doneCount)
      worksCard.of = `из ${totalTasks}`
      worksCard.note = `${workPct}% плана`
      worksCard.tone = tone
      worksCard.bar = bar
      worksCard.width = ''
      worksCard.style = `width: ${Math.min(workPct, 100)}%`
    }
    const hoursCard = kpis.value.find(c => c.label === 'Часы')
    if (hoursCard) {
      const limit = row.hoursLimit || 0
      const spent = row.spentHoursTotal || 0
      const hPct = limit ? Math.round((spent / limit) * 100) : 0
      hoursCard.value = String(spent)
      hoursCard.of = limit ? `из ${limit} ч` : 'лимит не задан'
      hoursCard.note = limit ? `${hPct}% лимита` : '—'
      hoursCard.width = ''
      hoursCard.style = `width: ${Math.min(hPct, 100)}%`
    }

    if (row.plan) {
      const traffic = kpis.value.find(item => item.key === 'traffic')
      const leads = kpis.value.find(item => item.key === 'leads')
      if (traffic && traffic.of === 'из 0') traffic.of = `из ${row.plan.targetTraffic.toLocaleString('ru-RU')}`
      if (leads && leads.of === 'из 0') leads.of = `из ${row.plan.targetLeads.toLocaleString('ru-RU')}`
    }
  } catch (error) {
    projectTitle.value = 'Проект не найден'
    notify(apiErrorMessage(error), 'error')
  } finally {
    loaded.value = true
  }
}

onMounted(async () => {
  await Promise.all([loadProject(), loadAnalytics()])
})

/* ---------- Табы ---------- */
const tab = ref('roadmap')
const tabOptions = computed(() => [
  { value: 'roadmap', label: 'Дорожная карта' },
  { value: 'month', label: 'План месяца' },
  { value: 'reports', label: 'Отчёты', disabled: !canAny('report.view', 'portal.view'), tip: TIP_TEAM },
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
    const stageTasks = liveTasks.value.filter(t => t.roadmapStageId === stage.id)
    const rawItems = Array.isArray(stage.items) ? stage.items : []
    const items = rawItems.map(item => {
      const title = item.title || 'Работа'
      const matched = stageTasks.find(t => t.title === title)
      if (matched) {
        if (matched.status === 'DONE') {
          return { kind: 'done' as const, taskId: matched.id, title, date: shortDate(matched.deadline), hours: item.hours ?? matched.plannedHours }
        }
        return {
          kind: 'active' as const,
          taskId: matched.id,
          title,
          month: MONTH_NAMES_GEN[new Date(stage.periodMonth).getUTCMonth()] ?? '',
          date: shortDate(matched.deadline),
          hours: item.hours ?? matched.plannedHours
        }
      }
      return { kind: 'todo' as const, title, hours: item.hours ?? 0 }
    })
    // Also surface ad-hoc tasks linked to stage that weren't in stage.items
    for (const st of stageTasks) {
      if (!rawItems.some(i => i.title === st.title)) {
        if (st.status === 'DONE') items.push({ kind: 'done', taskId: st.id, title: st.title, date: shortDate(st.deadline), hours: st.plannedHours })
        else items.push({ kind: 'active', taskId: st.id, title: st.title, month: MONTH_NAMES_GEN[new Date(stage.periodMonth).getUTCMonth()] ?? '', date: shortDate(st.deadline), hours: st.plannedHours })
      }
    }
    const plannedCnt = items.filter(i => i.kind !== 'todo').length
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

const nowDate = new Date()
const month = ref(`${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`)
const monthTitle = computed(() => 'Задачи на ' + (MONTH_NAMES_GEN[Number(month.value.split('-')[1]) - 1] ?? month.value))
const monthTasks = computed(() => {
  return liveTasks.value.map(t => ({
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
  const n = monthTasks.value.length
  if (!n) return 'Задач в плане пока нет'
  const review = liveTasks.value.filter(t => t.status === 'ON_REVIEW').length
  const wait = liveTasks.value.filter(t => t.status === 'WAITING_CLIENT').length
  const done = liveTasks.value.filter(t => t.status === 'DONE').length
  return `${n} задач · ${done} принято${review ? ` · ${review} на проверке` : ''}${wait ? ` · ${wait} ждут клиента` : ''}`
})

/* ---------- Источники ---------- */
type IntStatus = 'connected' | 'expired' | 'off'
const integrations = ref<Record<'yandex' | 'google' | 'callibri', IntStatus>>({ yandex: 'off', google: 'off', callibri: 'off' })
async function readIntegrations() {
  try {
    const rows = await $fetch<{ service: string; status: string }[]>('/api/integrations', { credentials: 'include' })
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
    await $fetch(`/api/projects/${projectKey.value}/members`, {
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
  const targetUserId = roleMember.value.userId
  roleMember.value = null
  try {
    await $fetch(`/api/projects/${projectKey.value}/members/${targetUserId}`, {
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
    title: 'Удалить сотрудника из команды проекта?',
    text: 'Сотрудник потеряет доступ к задачам и отчётам этого проекта.'
  }))) return
  try {
    await $fetch(`/api/projects/${projectKey.value}/members/${m.userId}`, {
      method: 'DELETE',
      credentials: 'include'
    })
    team.value = team.value.filter(x => x.userId !== m.userId)
    notify('Сотрудник удалён из команды проекта', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

const transferOpen = ref(false)
async function onTransferred({ person }: { person: TeamPerson }) {
  await onTeamAdded({ userId: person.id, projectRole: 'SEO_LEAD' })
}

/* ---------- Действия проекта ---------- */
async function archive() {
  if (!(await confirm({
    title: 'Отправить проект в архив?',
    text: 'Проект уйдёт из активных. Задачи, отчёты и часы сохранятся — вернуть можно из архива.',
    ok: 'В архив'
  }))) return
  try {
    await $fetch(`/api/projects/${projectKey.value}/archive`, { method: 'POST', credentials: 'include' })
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
    await $fetch(`/api/projects/${projectKey.value}`, { method: 'DELETE', credentials: 'include' })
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
const roadmapEditOpen = ref(false)
const templateOpen = ref(false)
const workOpen = ref(false)
const workPrefill = ref<{ title?: string; stageId?: string; hours?: number } | null>(null)
function scheduleWork(prefill?: { title?: string; stageId?: string; hours?: number }) {
  workPrefill.value = prefill ?? null
  workOpen.value = true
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
const canBrief = computed(() => hasRole(['owner', 'seo_head', 'mgr_head', 'pm', 'employee']))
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
          <AccessGate :allowed="can('project.assign_team')" :tip="TIP_TEAM">
            <button type="button" :disabled="!can('project.assign_team')" :class="PILL" @click="transferOpen = true">Передать проект</button>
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

      <section class="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4 w-full">
        <div
          v-for="k in kpis"
          :key="k.label"
          class="bg-white rounded-2xl shadow-card p-3 sm:p-4 flex flex-col justify-between min-w-0"
          :class="k.wide && 'col-span-2 md:col-span-1 xl:col-span-1'"
        >
          <div class="text-xs font-medium text-zinc-500 truncate mb-1">{{ k.label }}</div>
          <div class="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-1.5 min-w-0">
            <span class="text-lg sm:text-2xl font-bold tracking-tight text-ink tabular-nums leading-tight">{{ k.value }}</span>
            <span class="text-[11px] sm:text-xs text-zinc-400 tabular-nums">{{ k.of }}</span>
          </div>
          <div class="mt-2 h-1.5 bg-zinc-100 rounded-full overflow-hidden w-full">
            <div class="h-full rounded-full" :class="[k.bar, k.width]" :style="k.style" />
          </div>
          <div class="text-xs font-medium tabular-nums mt-1" :class="k.tone">{{ k.note }}</div>
        </div>
      </section>

      <section
        id="analytics"
        ref="analytics"
        class="w-full bg-white rounded-2xl shadow-card p-4 lg:p-6 scroll-mt-20 transition-shadow duration-700"
        :class="highlight && 'ring-4 ring-accent/20'"
      >
        <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 class="text-sm font-semibold tracking-tight">Динамика проекта</h3>
            <p class="text-xs text-zinc-500 mt-0.5">{{ chartCaption }}</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <UiSegmented v-model="metric" :options="metricOptions" size="md" aria-label="Показатель" />
            <AccessGate :allowed="can('project.update')" :tip="TIP_TEAM">
              <UButton :disabled="!can('project.update')" class="whitespace-nowrap" @click="factOpen = true">Внести факт за месяц</UButton>
            </AccessGate>
          </div>
        </div>
        <UiMetricChart :months="metrics.months" :series="metrics.series" :metric="metric" />
      </section>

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
          <div v-if="tab === 'roadmap'" class="flex items-center gap-2">
            <AccessGate :allowed="can('project.update')" :tip="TIP_TEAM">
              <button type="button" :disabled="!can('project.update')" :class="TAB_GHOST" @click="roadmapEditOpen = true">Редактировать карту</button>
            </AccessGate>
            <AccessGate :allowed="can('task.create')" :tip="TIP_TEAM">
              <UButton :disabled="!can('task.create')" class="shrink-0" @click="scheduleWork()">+ Работа</UButton>
            </AccessGate>
          </div>
          <div v-else-if="tab === 'month'" class="flex items-center gap-2">
            <AccessGate :allowed="can('project.update')" :tip="TIP_TEAM">
              <button type="button" :disabled="!can('project.update')" :class="TAB_GHOST" @click="templateOpen = true">Загрузить шаблон</button>
            </AccessGate>
            <AccessGate :allowed="can('task.create')" :tip="TIP_TEAM">
              <UButton :disabled="!can('task.create')" class="shrink-0" @click="scheduleWork()">+ Задача</UButton>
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

    <!-- ДОРОЖНАЯ КАРТА -->
    <div v-show="tab === 'roadmap'" class="mt-0 pt-0 space-y-6">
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
              <li v-for="(it, idx) in d.items" :key="`${d.id}-${idx}`" class="flex items-center justify-between gap-4 py-2.5 pl-6 lg:pl-8">
                <div class="flex items-center gap-2.5 min-w-0">
                  <NuxtLink
                    v-if="it.kind !== 'todo'"
                    :to="`/tasks/${it.taskId}`"
                    class="text-sm font-medium text-zinc-800 hover:underline truncate"
                  >{{ it.title }}</NuxtLink>
                  <span v-else class="text-sm font-medium text-zinc-800 truncate">{{ it.title }}</span>
                  <SharedStatusBadge
                    :label="it.kind !== 'todo' ? 'В плане' : 'Не в плане'"
                    :badge-class="it.kind !== 'todo' ? 'bg-blue-50 text-blue-700' : 'bg-zinc-100 text-zinc-600'"
                  />
                </div>
                <div class="shrink-0 text-right">
                  <NuxtLink
                    v-if="it.kind !== 'todo'"
                    :to="`/tasks/${it.taskId}`"
                    class="text-xs font-medium text-blue-600 hover:underline whitespace-nowrap"
                  >Задача →</NuxtLink>
                  <button
                    v-else
                    type="button"
                    class="text-xs font-medium text-zinc-600 hover:text-zinc-900 transition whitespace-nowrap"
                    @click="scheduleWork({ title: it.title, stageId: d.id, hours: it.hours })"
                  >+ Запланировать</button>
                </div>
              </li>
            </ul>
          </details>
        </div>
      </section>
    </div>

    <!-- ПЛАН МЕСЯЦА -->
    <div v-show="tab === 'month'" class="mt-0 pt-0 space-y-6">
      <section class="bg-white rounded-2xl shadow-card overflow-hidden">
        <div class="px-4 lg:px-6 py-4 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <h3 class="text-sm font-semibold tracking-tight">{{ monthTitle }}</h3>
            <p class="text-xs text-zinc-500 mt-0.5">{{ monthSub }}</p>
          </div>
          <UiMonthNav v-model="month" />
        </div>

        <div v-if="loaded && !monthTasks.length" class="border-t border-zinc-100 px-4 lg:px-6 py-10 text-center">
          <div class="text-sm font-medium">Задач пока нет</div>
          <div class="text-xs text-zinc-500 mt-1">Разверните задачи из месячного плана или создайте задачу вручную</div>
          <UButton v-if="can('project.update')" class="mt-4" @click="templateOpen = true">Собрать из шаблона</UButton>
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
    <div v-show="tab === 'reports'" class="mt-0 pt-0 space-y-6">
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
    <div v-show="tab === 'sources'" class="mt-0 pt-0 space-y-6">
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
          <li v-for="m in team" :key="m.userId" class="px-5 py-3 flex items-center gap-3" :class="m.isNew && 'bg-accent/5'">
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
        <dl class="grid grid-cols-2 gap-x-4 gap-y-4 text-sm pt-4 border-t border-zinc-100">
          <div><dt class="text-xs text-zinc-500 mb-0.5">Чек в месяц</dt><dd class="font-medium tabular-nums">{{ fmtMoney(finances?.budgetMonthly) }}</dd></div>
          <div><dt class="text-xs text-zinc-500 mb-0.5">Ставка</dt><dd class="font-medium tabular-nums">{{ fmtMoney(finances?.ratePerHour, '₽/ч') }}</dd></div>
          <template v-if="can('finance.cost.view')">
            <div><dt class="text-xs text-zinc-500 mb-0.5">Себестоимость часов</dt><dd class="font-medium tabular-nums">{{ fmtMoney(finances?.cost) }}</dd></div>
            <div><dt class="text-xs text-zinc-500 mb-0.5">Маржа</dt><dd class="font-medium tabular-nums" :class="(finances?.margin ?? 0) >= 0 ? 'text-emerald-700' : 'text-red-600'">{{ finances?.margin != null ? `${finances.margin.toLocaleString('ru-RU')} ₽${finances.marginPct != null ? ` · ${finances.marginPct}%` : ''}` : '—' }}</dd></div>
          </template>
        </dl>
      </section>
    </template>

    <ModalsProjectEdit v-model="editOpen" @updated="onUpdated" />
    <ModalsFact v-model="factOpen" :metrics="metrics" :project="projectKey" :project-name="projectTitle" @saved="onFact" />
    <ModalsSource v-model="sourceOpen" @connected="onSource" />
    <ModalsTeamAdd v-model="teamAddOpen" :project="projectTitle" :existing-ids="team.map(t => t.userId)" @added="onTeamAdded" />
    <ModalsTeamRole v-model="teamRoleOpen" :name="roleMember?.name" :current="roleMember?.projectRole" @saved="onRoleSaved" />
    <ModalsTransfer v-model="transferOpen" @transferred="onTransferred" />
    <ProjectRoadmapEditModal v-model="roadmapEditOpen" :project-name="projectTitle" />
    <ProjectTemplateModal v-model="templateOpen" :project-id="projectKey" :plans="projectMonthlyPlans" :default-month="month" @applied="loadProject" />
    <ProjectWorkModal v-model="workOpen" :project-id="projectKey" :stages="roadmapStages" :prefill="workPrefill" @created="loadProject" />
  </PageSplit>
</template>
