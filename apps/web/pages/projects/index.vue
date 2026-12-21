<script setup lang="ts">
import { registryBinding, useRegistryContext, useRegistryPreferences, useRegistryRows } from '~/composables/useRegistryPreferences'
// Реестр проектов: сводные KPI по месяцу, многолетний график «План / Факт» по отделу и таблица проектов.
import { MONTHS_SHORT } from '~/constants/directory'
import type { MetricSeries } from '~/types/ui'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist'] })
useHead({ title: 'Проекты — SEO Control' })

const { can } = useRole()

import type { KpiTone } from '~/utils/kpiColor'

interface MetricCell { value: string; pct: string; tone: KpiTone; plan: string; metric?: 'traffic' | 'leads' | 'top10' }
interface ProjectRow {
  id: string
  canOpen: boolean
  name: string
  site: string
  health: { dot: string; label: string }
  status: { label: string; badge: string; dot: string; note?: string }
  traffic: MetricCell | null
  leads: MetricCell | null
  top10: MetricCell | null
  works: MetricCell
  hours: { used: number; limit: number; pct: string }
  fee: string
  isNew?: boolean
}

interface OverviewSeriesItem {
  month: string
  trafficActual: number | null
  trafficPlan: number | null
  leadsActual: number | null
  leadsPlan: number | null
  top10Actual: number | null
  top10Plan: number | null
}

interface OverviewPayload {
  kpiMonth: string
  scope: 'all' | 'my'
  activeProjectsCount: number
  kpi: {
    traffic: { actual: number | null; plan: number | null }
    leads: { actual: number | null; plan: number | null }
    top10: { actual: number | null; plan: number | null }
    works: { done: number; total: number; planned: number }
    hours: { spent: number; limit: number }
  }
  availableMonths: string[]
  series: OverviewSeriesItem[]
}

interface ApiProjectListItem {
  id: string
  canOpen: boolean
  slug: string
  name: string
  domain: string | null
  clientName: string
  status: string
  monthlyBudget: number | null
  taskCount: number | null
  targetTraffic: number | null
  targetLeads: number | null
  metrics?: {
    traffic: { actual: number | null; plan: number | null }
    leads: { actual: number | null; plan: number | null }
    top10: { actual: number | null; plan: number | null }
    works: { done: number; total: number; planned: number }
    hours: { spent: number; limit: number | null }
  } | null
}

interface SummaryCard {
  label: string
  value: string
  of: string
  bar: string
  style: string
  note: string
  tone: string
  wide?: boolean
}

const nowDate = new Date()
const currentYearMonth = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`

const scope = ref('all')
const scopeOptions = [{ value: 'all', label: 'Все' }, { value: 'mine', label: 'Мои' }]
const apiScope = computed<'all' | 'my'>(() => (scope.value === 'mine' ? 'my' : 'all'))

const kpiMonth = ref(currentYearMonth)
const chartAllPeriod = ref(true)
const chartFromMonth = ref('')
const chartToMonth = ref('')
const availableMonths = ref<string[]>([])
const overviewLoading = ref(false)
const projectsLoaded = ref(false)
const projectError = ref('')
let projectRequest = 0

const summaryCards = ref<SummaryCard[]>([
  { label: 'Трафик', value: '—', of: 'план не задан', bar: 'bg-zinc-200', style: 'width: 0%', note: 'нет данных', tone: 'text-zinc-500' },
  { label: 'Лиды', value: '—', of: 'план не задан', bar: 'bg-zinc-200', style: 'width: 0%', note: 'нет данных', tone: 'text-zinc-500' },
  { label: 'ТОП-10', value: '—', of: 'план не задан', bar: 'bg-zinc-200', style: 'width: 0%', note: 'нет данных', tone: 'text-zinc-500' },
  { label: 'Работы', value: '0', of: 'из 0', bar: 'bg-zinc-200', style: 'width: 0%', note: 'задач нет', tone: 'text-zinc-500' },
  { label: 'Часы', value: '0', of: 'лимит не задан', bar: 'bg-zinc-200', style: 'width: 0%', note: '—', tone: 'text-zinc-500', wide: true }
])

const chart = ref<{ months: string[]; fullMonths: string[]; series: Record<string, MetricSeries> }>({
  months: [],
  fullMonths: [],
  series: {
    traffic: { label: 'Трафик', color: '#0071e3', fact: [], plan: [] },
    leads: { label: 'Лиды', color: '#059669', fact: [], plan: [] },
    top10: { label: '% в ТОП-10', color: '#7c3aed', suffix: '%', fact: [], plan: [] }
  }
})

const metric = ref('leads')
const metricOptions = [
  { value: 'leads', label: 'Лиды' },
  { value: 'traffic', label: 'Трафик' },
  { value: 'top10', label: '% в ТОП-10' }
]

function formatMetricMonthLabel(monthKey: string, short = true): string {
  const [yStr, mStr] = monthKey.split('-')
  const y = Number(yStr)
  const m = Number(mStr)
  if (!y || !m) return monthKey
  if (short) return `${MONTHS_SHORT[m - 1] ?? ''} ${String(y).slice(-2)}`
  return `${MONTHS[m - 1] ?? ''} ${y}`
}

const ACTIVE = { label: 'Активен', badge: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-600' }
const rows = ref<ProjectRow[]>([])

const TONE: Record<KpiTone, string> = {
  emerald: 'text-emerald-600',
  amber: 'text-amber-600',
  rose: 'text-rose-600',
  zinc: 'text-zinc-400'
}
const METRIC_TITLE = { traffic: 'трафик', leads: 'лиды', top10: 'ТОП-10' } as const

const q = ref(typeof useRoute().query.search === 'string' ? String(useRoute().query.search) : '')
const columns = [
  { key: 'name', label: 'Проект', required: true }, { key: 'status', label: 'Статус' },
  { key: 'traffic', label: 'Трафик' }, { key: 'leads', label: 'Лиды' }, { key: 'top10', label: 'Топ-10' },
  { key: 'works', label: 'Работы' }, { key: 'hours', label: 'Часы' },
  ...(can('finance.fee.view') ? [{ key: 'fee', label: 'Чек' }] : [])
]
const sortable = ['name', 'status', 'traffic', 'leads', 'top10', 'works', 'hours']
const preferences = useRegistryPreferences('projects', { columns, filters: {
  scope: registryBinding(scope, 'scope', value => ['all', 'mine'].includes(value)),
  month: registryBinding(kpiMonth, 'month', value => /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value))
} })
const { visibleColumns, widths, sort, pageSize } = preferences
const isMetric = (key: string): key is 'traffic' | 'leads' | 'top10' => ['traffic', 'leads', 'top10'].includes(key)
const dirty = computed(() => !!(q.value.trim() || scope.value !== 'all'))
function resetFilters() {
  scope.value = 'all'
  q.value = ''
}
const visible = computed(() => {
  const needle = q.value.trim().toLowerCase()
  return rows.value.filter(row => !needle || `${row.name} ${row.site} ${row.status.label}`.toLowerCase().includes(needle))
})
const { paged, page, pages, start } = useRegistryRows(visible, pageSize, sort, (row, key) => {
  if (key === 'name') return row.name
  if (key === 'status') return row.status.label
  if (key === 'hours') return row.hours.used
  if (key === 'works' || isMetric(key)) {
    const value = Number.parseFloat(row[key]?.value.replace(/\s/g, '') ?? '')
    return Number.isFinite(value) ? value : null
  }
  return null
})
useRegistryContext('projects', q, page, pages, projectsLoaded)


const createOpen = ref(false)

function buildMetricSummary(label: string, actual: number | null, plan: number | null, suffix = ''): SummaryCard {
  const digits = suffix === '%' ? 1 : 0
  const fmt = (v: number) => `${v.toLocaleString('ru-RU', { maximumFractionDigits: digits })}${suffix}`
  if (!plan || plan <= 0) {
    const emptyTheme = getKpiPlanColor(null, null)
    return {
      label,
      value: actual != null ? fmt(actual) : '—',
      of: plan === null ? 'план не задан' : `из ${fmt(plan)}`,
      bar: emptyTheme.bar,
      style: 'width: 0%',
      note: '—',
      tone: emptyTheme.text
    }
  }
  if (actual == null) {
    const emptyTheme = getKpiPlanColor(null, plan)
    return {
      label,
      value: '—',
      of: `из ${fmt(plan)}`,
      bar: emptyTheme.bar,
      style: 'width: 0%',
      note: 'факт не внесён',
      tone: emptyTheme.text
    }
  }
  const pct = Math.round((actual / plan) * 100)
  const theme = getKpiPlanColor(pct, plan)
  return {
    label,
    value: fmt(actual),
    of: `из ${fmt(plan)}`,
    bar: theme.bar,
    style: `width: ${Math.min(pct, 100)}%`,
    note: `${pct}% плана`,
    tone: theme.text
  }
}

function applyOverview(data: OverviewPayload) {
  const worksPct = data.kpi.works.total > 0 ? Math.round((data.kpi.works.done / data.kpi.works.total) * 100) : null
  const worksTheme = getKpiPlanColor(worksPct, data.kpi.works.total)
  const hoursLimit = data.kpi.hours.limit
  const hoursSpent = data.kpi.hours.spent
  const hoursPct = hoursLimit > 0 ? Math.round((hoursSpent / hoursLimit) * 100) : null
  const hoursTheme = getHoursLimitColor(hoursSpent, hoursLimit)

  summaryCards.value = [
    buildMetricSummary('Трафик', data.kpi.traffic.actual, data.kpi.traffic.plan),
    buildMetricSummary('Лиды', data.kpi.leads.actual, data.kpi.leads.plan),
    buildMetricSummary('ТОП-10', data.kpi.top10.actual, data.kpi.top10.plan, '%'),
    {
      label: 'Работы',
      value: String(data.kpi.works.done),
      of: `из ${data.kpi.works.total}`,
      bar: worksTheme.bar,
      style: `width: ${worksPct != null ? Math.min(worksPct, 100) : 0}%`,
      note: data.kpi.works.total ? `В исходном плане: ${data.kpi.works.planned}` : 'задач нет',
      tone: worksTheme.text
    },
    {
      label: 'Часы',
      value: String(hoursSpent),
      of: hoursLimit > 0 ? `из ${hoursLimit} ч` : 'лимит не задан',
      bar: hoursTheme.bar,
      style: `width: ${hoursPct != null ? Math.min(hoursPct, 100) : 0}%`,
      note: hoursPct != null ? `${hoursPct}% лимита` : '—',
      tone: hoursTheme.text,
      wide: true
    }
  ]

  availableMonths.value = data.availableMonths
  if (data.availableMonths.length) {
    if (!chartFromMonth.value) chartFromMonth.value = data.availableMonths[0]!
    if (!chartToMonth.value) chartToMonth.value = data.availableMonths[data.availableMonths.length - 1]!
  }

  chart.value = {
    months: data.series.map(s => formatMetricMonthLabel(s.month, true)),
    fullMonths: data.series.map(s => formatMetricMonthLabel(s.month, false)),
    series: {
      traffic: {
        label: 'Трафик',
        color: '#0071e3',
        fact: data.series.map(s => s.trafficActual),
        plan: data.series.map(s => s.trafficPlan)
      },
      leads: {
        label: 'Лиды',
        color: '#059669',
        fact: data.series.map(s => s.leadsActual),
        plan: data.series.map(s => s.leadsPlan)
      },
      top10: {
        label: '% в ТОП-10',
        color: '#7c3aed',
        suffix: '%',
        fact: data.series.map(s => s.top10Actual),
        plan: data.series.map(s => s.top10Plan)
      }
    }
  }
}

function mapRowMetric(
  key: 'traffic' | 'leads' | 'top10',
  actual: number | null | undefined,
  plan: number | null | undefined
): { cell: MetricCell | null; pct: number | null } {
  const digits = key === 'top10' ? 1 : 0
  const suffix = key === 'top10' ? '%' : ''
  const fmt = (v: number) => `${v.toLocaleString('ru-RU', { maximumFractionDigits: digits })}${suffix}`
  if (actual == null && plan == null) return { cell: null, pct: null }
  if (plan != null && plan > 0 && actual != null) {
    const pct = Math.round((actual / plan) * 100)
    return {
      cell: { value: fmt(actual), pct: `${pct}%`, tone: getKpiPlanColor(pct, plan).tone, plan: fmt(plan), metric: key },
      pct
    }
  }
  return {
    cell: {
      value: actual != null ? fmt(actual) : '—',
      pct: '—',
      tone: 'zinc',
      plan: plan != null ? fmt(plan) : 'не задан',
      metric: key
    },
    pct: null
  }
}

function buildHealth(pcts: (number | null)[]): { dot: string; label: string } {
  const valid = pcts.filter((v): v is number => v != null)
  if (!valid.length) return { dot: getKpiPlanColor(null).dot, label: 'Нет данных за месяц' }
  const minPct = Math.min(...valid)
  const theme = getKpiPlanColor(minPct)
  const label = minPct >= 90 ? 'В плане' : minPct >= 75 ? 'Небольшое отставание' : 'Отставание от плана'
  return { dot: theme.dot, label }
}

async function loadOverview() {
  overviewLoading.value = true
  try {
    const query: Record<string, string> = {
      kpiMonth: kpiMonth.value,
      scope: apiScope.value
    }
    if (!chartAllPeriod.value) {
      if (chartFromMonth.value) query.fromMonth = chartFromMonth.value
      if (chartToMonth.value) query.toMonth = chartToMonth.value
    }
    const data = await crmFetch<OverviewPayload>('/api/projects/analytics/overview', {
      query,
      credentials: 'include'
    })
    applyOverview(data)
  } catch { /* ignore */ } finally {
    overviewLoading.value = false
  }
}

async function loadProjects() {
  const current = ++projectRequest
  projectError.value = ''
  projectsLoaded.value = false
  try {
    const list = await crmFetch<ApiProjectListItem[]>('/api/projects', {
      query: { kpiMonth: kpiMonth.value, scope: apiScope.value },
      credentials: 'include'
    })
    if (current !== projectRequest) return
    rows.value = list.map((project) => {
      const m = project.metrics
      const tr = mapRowMetric('traffic', m?.traffic.actual, m?.traffic.plan ?? project.targetTraffic)
      const ld = mapRowMetric('leads', m?.leads.actual, m?.leads.plan ?? project.targetLeads)
      const t10 = mapRowMetric('top10', m?.top10.actual, m?.top10.plan)
      const worksDone = m?.works.done ?? 0
      const worksTotal = m?.works.total ?? 0
      const worksPct = worksTotal > 0 ? Math.round((worksDone / worksTotal) * 100) : null
      const spent = m?.hours.spent ?? 0
      const limit = m?.hours.limit ?? 0
      const hoursPct = limit > 0 ? `${Math.round((spent / limit) * 100)}%` : ''

      return {
        id: project.slug || project.id,
        canOpen: project.canOpen,
        name: project.name,
        site: [project.domain, project.clientName].filter(Boolean).join(' · ') || '—',
        health: buildHealth([tr.pct, ld.pct, t10.pct]),
        status: project.status === 'ACTIVE'
          ? ACTIVE
          : project.status === 'ARCHIVED'
            ? { label: 'В архиве', badge: 'bg-amber-50 text-amber-700', dot: 'bg-amber-600' }
            : project.status === 'DRAFT'
              ? { label: 'Запуск', badge: 'bg-blue-50 text-blue-700', dot: 'bg-blue-600' }
              : { label: 'На паузе', badge: 'bg-zinc-100 text-zinc-700', dot: 'bg-zinc-500' },
        traffic: tr.cell,
        leads: ld.cell,
        top10: t10.cell,
        works: {
          value: String(worksDone),
          pct: worksPct != null ? `${worksPct}%` : '',
          tone: worksPct != null ? getKpiPlanColor(worksPct, worksTotal).tone : 'zinc',
          plan: worksTotal > 0 ? String(worksTotal) : ''
        },
        hours: { used: spent, limit, pct: hoursPct },
        fee: project.monthlyBudget ? fmtMoney(project.monthlyBudget) : '—'
      }
    })
  } catch (failure) {
    if (current === projectRequest) projectError.value = apiErrorMessage(failure)
  } finally {
    if (current === projectRequest) projectsLoaded.value = true
  }
}

onMounted(async () => {
  await Promise.all([loadOverview(), loadProjects()])
})

watch([kpiMonth, scope], async () => {
  await Promise.all([loadOverview(), loadProjects()])
})

watch([chartAllPeriod, chartFromMonth, chartToMonth], async () => {
  await loadOverview()
})

async function onCreated(_p: { id: string; title: string; site: string; client: string; budget: string }) {
  await Promise.all([loadOverview(), loadProjects()])
}

const TD = 'md:px-3 md:py-3 lg:py-4 text-sm min-w-0 before:block before:text-[11px] before:text-zinc-500 before:mb-0.5 before:content-[attr(data-label)] md:before:hidden'
</script>

<template>
  <PageRegistry title="Проекты">
    <template #actions>
      <AccessGate :allowed="can('project.create')" tip="Создание проектов доступно менеджеру или руководству">
        <UButton :disabled="!can('project.create')" data-deny-tip="Создание проектов доступно менеджеру или руководству" @click="createOpen = true">
          <span class="sm:hidden">+ Создать</span><span class="hidden sm:inline">+ Новый проект</span>
        </UButton>
      </AccessGate>
    </template>

    <div class="space-y-6">
      <section class="bg-white rounded-3xl border border-zinc-200/70 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <UiSegmented v-model="scope" :options="scopeOptions" size="sm" class="h-9 items-center" aria-label="Проекты" />

        <div class="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div class="relative w-full sm:w-72">
            <svg class="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fill-rule="evenodd" d="M9 3.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM2 9a7 7 0 1112.452 4.391l3.328 3.329a.75.75 0 11-1.06 1.06l-3.329-3.328A7 7 0 012 9z" clip-rule="evenodd" />
            </svg>
            <input
              v-model="q"
              type="search"
              placeholder="Поиск"
              aria-label="Поиск проектов"
              class="h-9 w-full rounded-full border border-zinc-200/80 bg-white pl-9 pr-4 text-xs text-zinc-700 placeholder:text-zinc-400 focus:border-[#0071e3] focus:outline-none transition"
            >
          </div>
          <button
            v-if="dirty"
            type="button"
            class="h-9 px-3 rounded-full bg-zinc-100 hover:bg-zinc-200 text-xs font-medium text-zinc-700 transition whitespace-nowrap"
            @click="resetFilters"
          >Сбросить</button>
        </div>
      </section>
      <section class="w-full bg-white rounded-3xl border border-zinc-200/70 p-4 sm:p-6 shadow-sm space-y-4">
        <div class="flex flex-wrap items-center justify-end gap-2">
          <span v-if="overviewLoading" class="text-xs text-zinc-400">Обновление…</span>
          <UiMonthNav v-model="kpiMonth" />
        </div>
        <div class="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4 w-full">
          <div
            v-for="s in summaryCards"
            :key="s.label"
            class="bg-zinc-50/70 border border-zinc-200/70 rounded-2xl p-4 flex flex-col justify-between min-w-0"
            :class="s.wide && 'col-span-2 lg:col-span-1'"
          >
            <div class="text-xs font-medium text-zinc-500 truncate mb-1">{{ s.label }}</div>
            <div class="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-1.5 min-w-0">
              <span class="text-lg sm:text-2xl font-bold tracking-tight text-ink tabular-nums leading-tight">{{ s.value }}</span>
              <span class="text-[11px] sm:text-xs text-zinc-400 tabular-nums">{{ s.of }}</span>
            </div>
            <div class="mt-2 h-1.5 bg-zinc-200/70 rounded-full overflow-hidden w-full">
              <div class="h-full rounded-full" :class="s.bar" :style="s.style" />
            </div>
            <div class="text-xs font-medium tabular-nums mt-1" :class="s.tone">{{ s.note }}</div>
          </div>
        </div>
      </section>

      <SharedProjectDynamicsCard
        v-model:metric="metric"
        v-model:all-period="chartAllPeriod"
        v-model:from-month="chartFromMonth"
        v-model:to-month="chartToMonth"
        title="Динамика проектов"
        :months="chart.months"
        :full-months="chart.fullMonths"
        :series="chart.series"
        :metric-options="metricOptions"
      />
    </div>

    <section class="bg-white rounded-2xl shadow-card overflow-hidden">
      <div class="px-4 pt-3"><UiRegistryOptions :preferences="preferences" resize filter-presets /></div>
      <div class="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0 max-w-full">
        <table class="w-full block md:table">
          <UiRegistryHeader :columns="columns" :order="visibleColumns" :sortable="sortable"
            :widths="widths" :sort="sort" @sort="preferences.changeSort" />
          <tbody class="divide-y divide-zinc-100 block md:table-row-group">
            <tr
              v-for="r in paged"
              :key="r.id"
              class="hover:bg-zinc-50/50 transition grid grid-cols-2 gap-x-4 gap-y-3 p-4 md:p-0 md:table-row align-top"
              :class="r.isNew && 'bg-accent/5'"
            >
              <template v-for="key in visibleColumns" :key="key">
                <td v-if="key === 'name'" class="md:px-4 lg:px-6 md:py-3 lg:py-4 col-span-2 md:col-span-1">
                  <span class="inline-flex items-center gap-2">
                    <span role="img" :aria-label="r.health.label" :title="r.health.label" class="relative flex w-2.5 h-2.5 shrink-0"><span class="relative w-2.5 h-2.5 rounded-full ring-2 ring-white" :class="r.health.dot" /></span>
                    <NuxtLink v-if="r.canOpen" :to="`/projects/${r.id}`" class="text-base font-medium hover:underline">{{ r.name }}</NuxtLink>
                    <span v-else class="text-base" title="Детали доступны участникам проекта">{{ r.name }}</span>
                  </span>
                  <div class="text-xs text-zinc-500 mt-0.5 pl-[18px]">{{ r.site }}</div>
                </td>
                <td v-else-if="key === 'status'" data-label="Статус" :class="TD">
                  <SharedStatusBadge :label="r.status.label" :badge-class="r.status.badge" :dot-class="r.status.dot" />
                  <div v-if="r.status.note" class="text-xs text-zinc-500 mt-0.5">{{ r.status.note }}</div>
                </td>
                <template v-else-if="isMetric(key)">
                  <td v-if="r[key]" :data-label="key === 'top10' ? 'Топ-10' : key === 'leads' ? 'Лиды' : 'Трафик'" :class="[TD, 'tabular-nums']">
                    <div class="font-medium text-sm tabular-nums whitespace-nowrap">{{ r[key]!.value }} · <NuxtLink :to="`/projects/${r.id}?metric=${key}#analytics`" :title="`Открыть динамику: ${METRIC_TITLE[key]}`" class="font-semibold hover:underline underline-offset-2" :class="TONE[r[key]!.tone]">{{ r[key]!.pct }}</NuxtLink></div>
                    <div class="text-xs text-zinc-400 mt-0.5 whitespace-nowrap">план: {{ r[key]!.plan }}</div>
                  </td>
                  <td v-else :data-label="key === 'top10' ? 'Топ-10' : key === 'leads' ? 'Лиды' : 'Трафик'" :class="[TD, 'md:text-right whitespace-nowrap tabular-nums text-zinc-400']">—</td>
                </template>
                <td v-else-if="key === 'works'" data-label="Работы" :class="[TD, 'tabular-nums']">
                  <template v-if="r.works.plan">
                    <div class="font-medium text-sm tabular-nums whitespace-nowrap">{{ r.works.value }} · <span class="font-semibold" :class="TONE[r.works.tone]">{{ r.works.pct }}</span></div>
                    <div class="text-xs text-zinc-400 mt-0.5 whitespace-nowrap">план: {{ r.works.plan }}</div>
                  </template>
                  <span v-else class="text-zinc-400">—</span>
                </td>
                <td v-else-if="key === 'hours'" data-label="Часы" :class="[TD, 'md:text-right whitespace-nowrap tabular-nums']">
                  <template v-if="r.hours.limit">{{ r.hours.used }} <span class="text-zinc-500">/{{ r.hours.limit }}</span> <span class="text-xs font-medium text-zinc-500 ml-2">{{ r.hours.pct }}</span></template>
                  <span v-else class="text-zinc-400">—</span>
                </td>
                <td v-else-if="key === 'fee' && can('finance.fee.view')" data-label="Чек" class="md:px-4 lg:px-6 md:py-3 lg:py-4 text-sm min-w-0 before:block before:text-[11px] before:text-zinc-500 before:mb-0.5 before:content-[attr(data-label)] md:before:hidden md:text-right whitespace-nowrap tabular-nums">{{ r.fee }}</td>
              </template>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="projectError" role="alert" class="px-4 py-3 text-sm text-red-700">{{ projectError }} <UButton variant="link" @click="loadProjects">Повторить</UButton></p>
      <p v-else-if="!projectsLoaded" role="status" class="px-4 py-3 text-sm text-zinc-600">Загружаем проекты…</p>
      <div v-else-if="!visible.length" class="px-4 lg:px-6 py-14 text-center">
        <div class="mx-auto w-12 h-12 rounded-2xl bg-zinc-100 text-zinc-400 flex items-center justify-center mb-3">
          <AppIcon name="folder" class="w-6 h-6" />
        </div>
        <h3 class="text-sm font-semibold text-zinc-900">{{ rows.length ? 'Ничего не найдено' : 'Проектов пока нет' }}</h3>
        <p class="text-xs text-zinc-500 mt-1">{{ rows.length ? 'Попробуйте изменить параметры поиска или сбросить фильтры' : 'Создайте первый проект — карточки появятся из базы' }}</p>
        <UButton color="gray" variant="ghost" size="xs" class="mt-4 bg-zinc-100 hover:bg-zinc-200 text-zinc-700" @click="resetFilters">Сбросить фильтры</UButton>
      </div>
      <UiRegistryPager v-model:page="page" v-model:size="pageSize" :count="paged.length" :total="visible.length" :start="start" :pages="pages" />
    </section>

    <ModalsProjectCreate v-model="createOpen" @created="onCreated" />
  </PageRegistry>
</template>
