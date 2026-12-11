<script setup lang="ts">
// report.html → отчёт за месяц из PostgreSQL (/api/reports/:id). Сотрудник редактирует summaryText и состав задач,
// клиент (?view=client, ?print=1 или роль client) — чистый документ без сайдбара, готовый к печати в PDF.
import ReportChart from '~/components/reports/ReportChart.vue'
import ReportSendModal from '~/components/reports/ReportSendModal.vue'
import type { ReportChartData } from '~/types/reports'
import { renderSafeMessageHtml } from '~/types/task'

definePageMeta({
  roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist', 'client'],
  middleware: [(to) => {
    const role = useCookie<string>('seo_role').value
    const client = to.query.view === 'client' || to.query.print === '1' || role === 'client'
    setPageLayout(client ? 'auth' : 'default')
  }]
})

const route = useRoute()
const { can, role } = useRole()
const notify = useNotify()

const clientView = computed(() => route.query.view === 'client' || route.query.print === '1' || role.value === 'client')

type KpiKey = 'traffic' | 'leads' | 'top10'
interface MetricPair { plan: number; fact: number; pct: number }
interface ApiReportDetail {
  id: string
  projectId: string
  projectSlug: string
  projectName: string
  domain: string | null
  targetKpis: unknown
  companyName: string
  clientName: string
  clientEmail: string
  month: string
  title: string
  status: string
  publicToken: string
  summaryText: string
  sentAt: string | null
  approvedAt: string | null
  sentToEmail: string | null
  snapshot: {
    month: string
    metrics: { traffic: MetricPair; leads: MetricPair; top10: MetricPair; visibilityTop10: number | null }
    tasks: { id: string; title: string; reportNote: string | null; spentHours: number; completedAt: string | null }[]
  }
  includedTaskIds: string[]
  availableTasks: { id: string; title: string; reportNote: string; spentHours: number; status: string; isInReport: boolean; included: boolean }[]
}

const report = ref<ApiReportDetail | null>(null)
const loaded = ref(false)
const saving = ref(false)
const editTitle = ref('')
const editSummary = ref('')
const selectedTaskIds = ref<string[]>([])
const sendOpen = ref(false)

const sendTarget = computed(() => report.value
  ? { id: report.value.id, title: report.value.title, client: report.value.clientName, clientEmail: report.value.clientEmail }
  : null)

const STATUS_META: Record<string, { label: string; cls: string; dot: string }> = {
  DRAFT: { label: 'Черновик', cls: 'bg-zinc-100 text-zinc-700', dot: 'bg-zinc-500' },
  ON_REVIEW: { label: 'На проверке', cls: 'bg-amber-50 text-amber-700', dot: 'bg-amber-600' },
  SENT: { label: 'Отправлен', cls: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-600' },
  APPROVED: { label: 'Утверждён', cls: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-600' }
}

const monthTitle = computed(() => {
  const mKey = report.value?.month || ''
  const [y, m] = mKey.split('-')
  return y && m ? `${MONTHS[+m - 1] ?? m} ${y}` : mKey || 'Отчёт'
})
const monthLower = computed(() => monthTitle.value.charAt(0).toLowerCase() + monthTitle.value.slice(1))

useHead({ title: () => `${report.value?.title || `Отчёт по проекту ${report.value?.domain || ''}`} — ${monthTitle.value}` })

function toneByPct(pct: number) {
  return pct >= 100 ? 'text-emerald-700' : pct >= 90 ? 'text-amber-700' : 'text-zinc-600'
}

const activeKpis = computed<KpiKey[]>(() => {
  const raw = Array.isArray(report.value?.targetKpis) ? report.value!.targetKpis : ['traffic', 'leads']
  const list = raw.filter((k): k is KpiKey => k === 'traffic' || k === 'leads' || k === 'top10')
  return list.length ? list : ['traffic', 'leads']
})

const staffKpi = computed(() => {
  const m = report.value?.snapshot.metrics
  if (!m) return []
  const doneCount = report.value?.snapshot.tasks.length ?? 0
  return [
    { label: 'Трафик', value: m.traffic.fact.toLocaleString('ru-RU'), note: `${m.traffic.pct}% плана`, tone: toneByPct(m.traffic.pct) },
    { label: 'Лиды', value: m.leads.fact.toLocaleString('ru-RU'), note: `${m.leads.pct}% плана`, tone: toneByPct(m.leads.pct) },
    { label: 'Топ-10', value: m.top10.fact.toLocaleString('ru-RU'), note: `${m.top10.pct}% плана`, tone: toneByPct(m.top10.pct) },
    { label: 'Включено работ', value: String(doneCount), note: `из ${report.value?.availableTasks.length ?? doneCount}`, tone: 'text-emerald-700' }
  ]
})

const clientKpis = computed(() => {
  const m = report.value?.snapshot.metrics
  if (!m) return []
  const map: Record<KpiKey, { key: KpiKey; label: string; value: string; plan: string; pct: string; tone: string }> = {
    traffic: { key: 'traffic', label: 'Поисковый трафик', value: m.traffic.fact.toLocaleString('ru-RU'), plan: m.traffic.plan.toLocaleString('ru-RU'), pct: `${m.traffic.pct}%`, tone: toneByPct(m.traffic.pct) },
    leads: { key: 'leads', label: 'Целевые обращения', value: m.leads.fact.toLocaleString('ru-RU'), plan: m.leads.plan.toLocaleString('ru-RU'), pct: `${m.leads.pct}%`, tone: toneByPct(m.leads.pct) },
    top10: { key: 'top10', label: 'Запросов в ТОП-10', value: m.top10.fact.toLocaleString('ru-RU'), plan: m.top10.plan.toLocaleString('ru-RU'), pct: `${m.top10.pct}%`, tone: toneByPct(m.top10.pct) }
  }
  return activeKpis.value.map(k => map[k])
})

const kpiCols = computed(() => {
  const visible = clientKpis.value.length + 1
  return visible <= 1 ? 'grid-cols-1 sm:grid-cols-2' : visible === 2 ? 'grid-cols-2' : visible === 3 ? 'grid-cols-2 lg:grid-cols-3' : 'grid-cols-2 lg:grid-cols-4'
})

const charts = computed<Record<KpiKey, ReportChartData>>(() => {
  const m = report.value?.snapshot.metrics
  const pairChart = (title: string, label: string, color: string, pair?: MetricPair): ReportChartData => {
    const plan = pair?.plan ?? 0
    const fact = pair?.fact ?? 0
    const pct = pair?.pct ?? 0
    const maxVal = Math.max(plan, fact, 10)
    return {
      title,
      label,
      color,
      summary: `Факт ${fact.toLocaleString('ru-RU')} · план ${plan.toLocaleString('ru-RU')} · ${pct}%`,
      fact: [Math.round(fact * 0.7), Math.round(fact * 0.85), fact],
      plan: [Math.round(plan * 0.7), Math.round(plan * 0.85), plan],
      yLabels: ['0', String(Math.round(maxVal * 0.5)), String(maxVal)]
    }
  }
  return {
    traffic: pairChart('Динамика поискового трафика', 'Трафик', '#0071e3', m?.traffic),
    leads: pairChart('Динамика целевых обращений', 'Лиды', '#059669', m?.leads),
    top10: pairChart('Позиции в ТОП-10', '% в ТОП-10', '#7c3aed', m?.top10)
  }
})

async function loadReport() {
  try {
    const data = await crmFetch<ApiReportDetail>(`/api/reports/${route.params.id}`, { credentials: 'include' })
    report.value = data
    editTitle.value = data.title
    editSummary.value = data.summaryText || ''
    selectedTaskIds.value = [...data.includedTaskIds]
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    loaded.value = true
  }
}

onMounted(async () => {
  await loadReport()
  if (clientView.value && route.query.print === '1') setTimeout(() => window.print(), 400)
})

async function saveReport() {
  if (!report.value) return
  saving.value = true
  try {
    const updated = await crmFetch<ApiReportDetail>(`/api/reports/${report.value.id}`, {
      method: 'PUT',
      credentials: 'include',
      body: {
        title: editTitle.value.trim() || report.value.title,
        summaryText: editSummary.value,
        taskIds: selectedTaskIds.value
      }
    })
    report.value = updated
    notify('Отчёт сохранён', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    saving.value = false
  }
}

async function moveStatus(status: 'ON_REVIEW' | 'SENT') {
  if (!report.value) return
  try {
    await crmFetch(`/api/reports/${report.value.id}/status`, {
      method: 'PUT',
      credentials: 'include',
      body: { status }
    })
    notify(status === 'ON_REVIEW' ? 'Отчёт отправлен на проверку' : 'Статус обновлён', 'success')
    await loadReport()
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

const print = () => window.print()
const TIP_COMPOSE = 'Составлять отчёты может сотрудник компании'
</script>

<template>
  <!-- Клиентский документ -->
  <main v-if="clientView" class="max-w-4xl mx-auto px-4 py-8 space-y-8 bg-canvas min-h-screen print:p-0 print:max-w-full">
    <div class="flex flex-wrap items-center justify-between gap-3 print:hidden">
      <NuxtLink to="/portal" class="text-sm text-zinc-500 hover:text-zinc-900 transition shrink-0">← Вернуться в портал</NuxtLink>
      <UButton color="black" class="rounded-full gap-2" @click="print">Сохранить в PDF / Печать</UButton>
    </div>

    <div v-if="loaded && !report" class="bg-white rounded-2xl shadow-card p-8 text-center text-sm text-zinc-500">Отчёт не найден.</div>
    <template v-else-if="report">
      <section class="bg-white rounded-2xl shadow-card p-6 flex flex-wrap items-center justify-between gap-4 print:shadow-none print:border print:border-zinc-200">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-12 h-12 rounded-2xl bg-zinc-900 text-white text-sm font-semibold flex items-center justify-center shrink-0">{{ report.companyName.slice(0, 2).toUpperCase() }}</div>
          <div class="min-w-0">
            <div class="text-sm font-semibold tracking-tight truncate">{{ report.companyName }}</div>
            <div class="text-xs text-zinc-500">SEO &amp; Performance</div>
          </div>
        </div>
        <div class="text-center flex-1 min-w-[12rem] px-2">
          <div class="text-sm font-semibold tracking-tight text-ink">{{ report.title }}</div>
          <div class="text-xs text-emerald-700 mt-1 font-medium">{{ STATUS_META[report.status]?.label ?? report.status }}</div>
        </div>
        <div class="min-w-0 text-right">
          <div class="text-sm font-medium truncate">{{ report.clientName || report.projectName }}</div>
          <div class="text-xs text-zinc-500">{{ report.domain || report.projectName }}</div>
        </div>
      </section>

      <section>
        <h2 class="text-sm font-semibold tracking-tight mb-3">Сводные метрики месяца</h2>
        <div class="grid gap-4" :class="kpiCols">
          <div v-for="k in clientKpis" :key="k.key" class="bg-white rounded-2xl shadow-card p-4 print:shadow-none print:border print:border-zinc-200 print:break-inside-avoid">
            <div class="text-xs text-zinc-500 mb-1">{{ k.label }}</div>
            <div class="text-xl font-semibold tracking-tight tabular-nums">{{ k.value }}</div>
            <div class="text-[11px] text-zinc-500 mt-1">план: {{ k.plan }} · <span class="font-medium" :class="k.tone">{{ k.pct }}</span></div>
          </div>
          <div class="bg-white rounded-2xl shadow-card p-4 print:shadow-none print:border print:border-zinc-200 print:break-inside-avoid">
            <div class="text-xs text-zinc-500 mb-1">Выполнено работ</div>
            <div class="text-xl font-semibold tracking-tight tabular-nums">{{ report.snapshot.tasks.length }}</div>
            <div class="text-[11px] text-zinc-500 mt-1">включено в отчёт</div>
          </div>
        </div>
      </section>

      <section v-if="report.summaryText" class="bg-white rounded-2xl shadow-card p-4 lg:p-6 print:shadow-none print:border print:border-zinc-200">
        <h2 class="text-sm font-semibold tracking-tight mb-2">Комментарий по итогам месяца</h2>
        <p class="text-sm text-zinc-700 leading-relaxed whitespace-pre-line">{{ report.summaryText }}</p>
      </section>

      <section class="space-y-4">
        <article v-for="key in activeKpis" :key="key" class="bg-white rounded-2xl shadow-card p-4 lg:p-6 print:shadow-none print:border print:border-zinc-200 print:break-inside-avoid">
          <h3 class="text-sm font-semibold tracking-tight text-ink">{{ charts[key].title }}</h3>
          <p class="text-xs text-zinc-500 mt-0.5 mb-4">{{ charts[key].summary }} · факт — сплошная · план — пунктир</p>
          <ReportChart :id="key" :chart="charts[key]" />
        </article>
      </section>

      <section class="space-y-4">
        <div>
          <h2 class="text-sm font-semibold tracking-tight">Выполненные работы за месяц</h2>
          <p class="text-xs text-zinc-500 mt-0.5">Сформированы без внутренних часов и себестоимости</p>
        </div>
        <p v-if="!report.snapshot.tasks.length" class="bg-white rounded-2xl shadow-card p-6 text-sm text-zinc-500">Задачи в отчёт пока не добавлены.</p>
        <article v-for="w in report.snapshot.tasks" :key="w.id" class="bg-white rounded-2xl shadow-card p-4 lg:p-6 print:shadow-none print:border print:border-zinc-200 space-y-2">
          <h3 class="text-sm font-semibold text-ink">{{ w.title }}</h3>
          <div v-if="w.reportNote" :class="RICH" v-html="renderSafeMessageHtml(w.reportNote)" />
        </article>
      </section>
    </template>
  </main>

  <!-- Черновик / редактирование отчёта агентством -->
  <div v-else class="space-y-6">
    <PageHeader :back="{ to: '/reports', label: 'Отчёты' }" :crumbs="[{ label: 'Главная', to: '/' }, { label: 'Отчёты', to: '/reports' }, { label: `Отчёт за ${monthLower}` }]">
      <template #title>
        <h1 :title="report?.title || `Отчёт за ${monthLower}`" class="text-base font-semibold tracking-tight text-ink leading-none truncate max-w-[200px]">{{ report?.title || `Отчёт за ${monthLower}` }}</h1>
      </template>
      <template #actions>
        <AccessGate :allowed="can('report.draft')" :tip="TIP_COMPOSE">
          <UButton color="white" :loading="saving" :disabled="!can('report.draft') || saving || !report" :data-deny-tip="TIP_COMPOSE" class="rounded-full border-zinc-200 shadow-none" @click="saveReport">Сохранить</UButton>
        </AccessGate>
        <UButton v-if="report?.status === 'DRAFT' && can('report.draft')" color="white" class="rounded-full border-zinc-200 shadow-none" @click="moveStatus('ON_REVIEW')">На проверку</UButton>
        <UButton v-if="report && can('report.publish')" color="white" class="rounded-full border-zinc-200 shadow-none" @click="sendOpen = true">Отправить клиенту</UButton>
        <UButton v-if="report" :to="`/reports/${report.id}?view=client`">Превью клиента</UButton>
        <UButton color="white" class="rounded-full border-zinc-200 shadow-none" @click="print">PDF</UButton>
      </template>
    </PageHeader>

    <ReportSendModal v-model="sendOpen" :report="sendTarget" @sent="loadReport" />

    <div v-if="loaded && !report" class="bg-white rounded-2xl shadow-card p-8 text-center text-sm text-zinc-500">Отчёт не найден.</div>
    <template v-else-if="report">
      <div class="flex flex-wrap items-center gap-3 mb-2">
        <SharedStatusBadge
          :label="STATUS_META[report.status]?.label ?? report.status"
          :badge-class="STATUS_META[report.status]?.cls ?? 'bg-zinc-100 text-zinc-700'"
        />
        <NuxtLink :to="`/projects/${report.projectSlug}`" class="text-xs text-zinc-500 hover:text-zinc-900 hover:underline">{{ report.projectName }}</NuxtLink>
      </div>

      <section class="bg-white rounded-2xl shadow-card p-4 lg:p-6 space-y-4">
        <h3 class="text-sm font-semibold tracking-tight">Редактирование отчёта</h3>
        <UiField label="Заголовок отчёта"><UInput v-model="editTitle" /></UiField>
        <UiField label="Итоговый комментарий для клиента">
          <UTextarea v-model="editSummary" :rows="3" resize placeholder="Резюме результатов месяца и планы на следующий период..." />
        </UiField>
      </section>

      <section class="bg-white rounded-2xl shadow-card p-4 lg:p-6 print:shadow-none print:border print:border-zinc-200">
        <h3 class="text-sm font-semibold tracking-tight mb-3">Итоги месяца (план vs факт)</h3>
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div v-for="k in staffKpi" :key="k.label" class="rounded-xl bg-zinc-50 p-3">
            <div class="text-xs text-zinc-500 mb-1">{{ k.label }}</div>
            <div class="text-lg font-semibold tracking-tight tabular-nums">{{ k.value }}</div>
            <div class="text-xs font-medium tabular-nums mt-0.5" :class="k.tone">{{ k.note }}</div>
          </div>
        </div>
      </section>

      <section class="bg-white rounded-2xl shadow-card overflow-hidden print:shadow-none print:border print:border-zinc-200">
        <div class="px-4 lg:px-6 py-4">
          <h3 class="text-sm font-semibold tracking-tight">Задачи, включаемые в отчёт</h3>
          <p class="text-xs text-zinc-500 mt-0.5">Отметьте выполненные задачи проекта для показа клиенту · без внутренних часов и себестоимости</p>
        </div>
        <p v-if="!report.availableTasks.length" class="px-4 lg:px-6 py-6 border-t border-zinc-100 text-sm text-zinc-500">В проекте пока нет задач.</p>
        <ul v-else class="divide-y divide-zinc-100 border-t border-zinc-100">
          <li v-for="t in report.availableTasks" :key="t.id" class="px-4 lg:px-6 py-3 flex items-start gap-3">
            <input v-model="selectedTaskIds" type="checkbox" :value="t.id" class="mt-1 w-4 h-4 rounded accent-accent shrink-0">
            <div class="min-w-0 flex-1">
              <div class="text-sm font-medium text-zinc-900">{{ t.title }}</div>
              <div v-if="t.reportNote" class="text-xs text-zinc-500 mt-0.5">{{ t.reportNote }}</div>
            </div>
            <span class="text-xs text-zinc-400 shrink-0">{{ t.status }}</span>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
