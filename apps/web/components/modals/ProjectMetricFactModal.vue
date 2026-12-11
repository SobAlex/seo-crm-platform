<script setup lang="ts">
import { MONTHS_SHORT } from '~/constants/directory'
import type { MetricKey, ProjectMonthlyMetricRow } from '~/types/project'

const open = defineModel<boolean>({ required: true })
const props = defineProps<{
  projectId: string
  projectName?: string
  monthlyMetrics: ProjectMonthlyMetricRow[]
  defaultMonth?: string
}>()
const emit = defineEmits<{ saved: [] }>()

const { can } = useRole()
const notify = useNotify()

const SOURCE_OPTIONS = [
  { value: 'manual', label: 'Ручной ввод данных' },
  { value: 'metrika', label: 'Сверка с Яндекс.Метрикой' },
  { value: 'crm', label: 'Данные клиента из CRM' }
]

interface FactDraft {
  actualTraffic: number | null
  actualLeads: number | null
  actualTop10: number | null
  trafficInput: string
  leadsInput: string
  top10Input: string
  source: string
  comment: string
  showInReport: boolean
  hadSavedFact: boolean
  isDirty: boolean
}

const now = new Date()
const curYear = now.getFullYear()
const MIN_YEAR = 2020
const MAX_YEAR = curYear + 10
const fallbackMonthNum = String(now.getMonth() + 1).padStart(2, '0')

const saving = ref(false)
const singleYear = ref(curYear)
const singleMonth = ref(fallbackMonthNum)
const drafts = reactive<Record<string, FactDraft>>({})

function draftFromRow(row?: ProjectMonthlyMetricRow): FactDraft {
  const actualTraffic = row?.actualTraffic ?? null
  const actualLeads = row?.actualLeads ?? null
  const actualTop10 = row?.actualTop10 ?? null
  const hadSavedFact = actualTraffic !== null || actualLeads !== null || actualTop10 !== null
  return {
    actualTraffic,
    actualLeads,
    actualTop10,
    trafficInput: actualTraffic !== null ? String(actualTraffic) : '',
    leadsInput: actualLeads !== null ? String(actualLeads) : '',
    top10Input: actualTop10 !== null ? String(actualTop10) : '',
    source: 'manual',
    comment: '',
    showInReport: true,
    hadSavedFact,
    isDirty: false
  }
}

function monthKey(y: number, mIdx: number) {
  return `${y}-${String(mIdx + 1).padStart(2, '0')}`
}

const activeMonthKey = computed(() => `${singleYear.value}-${singleMonth.value}`)

const metricMap = computed(() => {
  const map: Record<string, ProjectMonthlyMetricRow> = {}
  for (const r of props.monthlyMetrics) map[r.month] = r
  return map
})

function ensureDraft(key: string): FactDraft {
  if (!drafts[key]) {
    drafts[key] = draftFromRow(metricMap.value[key])
  }
  return drafts[key]!
}

const currentDraft = computed(() => drafts[activeMonthKey.value] ?? draftFromRow(metricMap.value[activeMonthKey.value]))

function parseInputToNullable(raw: MetricCellInput | null | undefined, isPct: boolean): { text: string; num: number | null; valid: boolean } {
  if (raw === '' || raw === null || raw === undefined || (typeof raw === 'number' && Number.isNaN(raw))) {
    return { text: '', num: null, valid: true }
  }
  const str = String(raw)
  if (!str.trim()) {
    return { text: '', num: null, valid: true }
  }
  const parsed = isPct ? parseOptionalMetricPct(raw) : parseOptionalMetricInt(raw)
  if (parsed === 'invalid') {
    return { text: str, num: null, valid: false }
  }
  return { text: str, num: parsed, valid: true }
}

function bindNumericInput(
  inputKey: 'trafficInput' | 'leadsInput' | 'top10Input',
  numKey: 'actualTraffic' | 'actualLeads' | 'actualTop10',
  isPct = false
) {
  return computed<string | number>({
    get: () => currentDraft.value[inputKey],
    set: (raw) => {
      const target = ensureDraft(activeMonthKey.value)
      const { text, num, valid } = parseInputToNullable(raw, isPct)
      target[inputKey] = text
      if (valid) target[numKey] = num
      target.isDirty = true
    }
  })
}

function bindMetaField<K extends 'source' | 'comment' | 'showInReport'>(field: K) {
  return computed({
    get: () => currentDraft.value[field],
    set: (val: FactDraft[K]) => {
      const target = ensureDraft(activeMonthKey.value)
      target[field] = val
      target.isDirty = true
    }
  })
}

const draftTraffic = bindNumericInput('trafficInput', 'actualTraffic', false)
const draftLeads = bindNumericInput('leadsInput', 'actualLeads', false)
const draftTop10 = bindNumericInput('top10Input', 'actualTop10', true)
const draftSource = bindMetaField('source')
const draftComment = bindMetaField('comment')
const draftShowInReport = bindMetaField('showInReport')

const hasCurrentMonthData = computed(() => {
  const d = currentDraft.value
  return (
    d.actualTraffic !== null ||
    d.actualLeads !== null ||
    d.actualTop10 !== null ||
    d.trafficInput !== '' ||
    d.leadsInput !== '' ||
    d.top10Input !== ''
  )
})

function clearActiveMonth() {
  const target = ensureDraft(activeMonthKey.value)
  target.actualTraffic = null
  target.actualLeads = null
  target.actualTop10 = null
  target.trafficInput = ''
  target.leadsInput = ''
  target.top10Input = ''
  target.isDirty = true
}

function monthIndicator(key: string, selected: boolean): string | null {
  const d = drafts[key]
  if (d) {
    const hasValues = d.actualTraffic !== null || d.actualLeads !== null || d.actualTop10 !== null
    if (d.isDirty) {
      if (!hasValues) return null
      return selected ? 'bg-amber-300' : 'bg-amber-500'
    }
    if (hasValues) return selected ? 'bg-white' : 'bg-emerald-500'
    return null
  }
  const row = metricMap.value[key]
  const saved = !!(row && (row.actualTraffic != null || row.actualLeads != null || row.actualTop10 != null))
  if (saved) return selected ? 'bg-white' : 'bg-emerald-500'
  return null
}

const hints = computed<Record<MetricKey, string>>(() => {
  const row = metricMap.value[activeMonthKey.value]
  const fmtPlan = (val: number | null | undefined, suffix = '') =>
    val != null && val > 0 ? `План: ${fmtNum(val, suffix)}` : 'План не задан'
  return {
    traffic: fmtPlan(row?.plannedTraffic) + (row?.actualTraffic != null ? ` · сейчас ${fmtNum(row.actualTraffic)}` : ''),
    leads: fmtPlan(row?.plannedLeads) + (row?.actualLeads != null ? ` · сейчас ${fmtNum(row.actualLeads)}` : ''),
    top10: fmtPlan(row?.plannedTop10, '%') + (row?.actualTop10 != null ? ` · сейчас ${fmtNum(row.actualTop10, '%')}` : '')
  }
})

const dirtyCount = computed(() =>
  Object.values(drafts).filter((d) => {
    if (!d.isDirty) return false
    const hasVal = d.actualTraffic !== null || d.actualLeads !== null || d.actualTop10 !== null
    return hasVal || d.hadSavedFact
  }).length
)

watch(activeMonthKey, (key) => {
  if (open.value) ensureDraft(key)
})

watch(open, (isOpen) => {
  if (!isOpen) return
  for (const k of Object.keys(drafts)) delete drafts[k]
  for (const row of props.monthlyMetrics) {
    drafts[row.month] = draftFromRow(row)
  }
  const match = props.defaultMonth?.match(/^(\d{4})-(\d{2})$/)
  singleYear.value = Math.min(MAX_YEAR, Math.max(MIN_YEAR, match ? Number(match[1]) : curYear))
  singleMonth.value = match ? match[2]! : fallbackMonthNum
  ensureDraft(activeMonthKey.value)
})

async function handleSave() {
  if (!can('project.update') || !props.projectId || saving.value) return

  const items: {
    month: string
    actualTraffic: number | null
    actualLeads: number | null
    actualTop10: number | null
  }[] = []

  for (const [month, d] of Object.entries(drafts).sort((a, b) => a[0].localeCompare(b[0]))) {
    if (!d.isDirty) continue
    const actualTraffic = parseOptionalMetricInt(d.trafficInput)
    const actualLeads = parseOptionalMetricInt(d.leadsInput)
    const actualTop10 = parseOptionalMetricPct(d.top10Input)

    if (actualTraffic === 'invalid' || actualLeads === 'invalid' || actualTop10 === 'invalid') {
      notify(`Проверьте значения за ${month}: числа ≥ 0, % в ТОП-10 до 100`, 'error')
      return
    }

    const hasAnyValue = actualTraffic !== null || actualLeads !== null || actualTop10 !== null
    if (!hasAnyValue && !d.hadSavedFact) continue
    items.push({ month, actualTraffic, actualLeads, actualTop10 })
  }

  if (!items.length) {
    open.value = false
    return
  }

  saving.value = true
  try {
    await crmFetch(`/api/projects/${props.projectId}/metrics/facts`, {
      method: 'PUT',
      credentials: 'include',
      body: { items }
    })
    open.value = false
    emit('saved')
    notify(
      items.length === 1
        ? 'Фактические показатели сохранены'
        : `Фактические показатели сохранены (${items.length} мес.)`,
      'success'
    )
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
    size="md"
    title="Внести фактические показатели"
    subtitle="Ручные значения обновляют факты без перезаписи плана"
    manual
    @submit="handleSave"
  >
    <form class="space-y-4" @submit.prevent="handleSave">
      <UiField label="Проект">
        <UInput :model-value="projectName || 'Текущий проект'" disabled />
      </UiField>

      <div class="space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <span class="text-xs font-medium text-zinc-700">Период <span class="text-red-500">*</span></span>
            <button
              v-if="hasCurrentMonthData"
              type="button"
              class="text-xs text-rose-600 hover:text-rose-700 font-medium transition"
              @click="clearActiveMonth"
            >Очистить факт</button>
            <span v-else-if="dirtyCount > 0" class="text-[11px] font-medium text-amber-600 tabular-nums">
              Изменено месяцев: {{ dirtyCount }}
            </span>
          </div>
          <UiYearNav v-model="singleYear" :min="MIN_YEAR" :max="MAX_YEAR" />
        </div>

        <div class="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
          <button
            v-for="(shortLabel, idx) in MONTHS_SHORT"
            :key="`${singleYear}-${idx}`"
            type="button"
            class="h-8 px-2 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 transition tabular-nums"
            :class="singleMonth === String(idx + 1).padStart(2, '0')
              ? 'bg-[#0071e3] text-white shadow-sm'
              : 'bg-zinc-50 hover:bg-zinc-100 text-zinc-700 border border-zinc-200/70'"
            @click="singleMonth = String(idx + 1).padStart(2, '0')"
          >
            <span>{{ shortLabel }}</span>
            <span
              v-if="monthIndicator(monthKey(singleYear, idx), singleMonth === String(idx + 1).padStart(2, '0'))"
              class="w-1.5 h-1.5 rounded-full shrink-0"
              :class="monthIndicator(monthKey(singleYear, idx), singleMonth === String(idx + 1).padStart(2, '0'))"
            />
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <UiField label="Трафик, визиты" :hint="hints.traffic">
          <UInput v-model="draftTraffic" type="number" min="0" step="1" placeholder="—" input-class="tabular-nums" />
        </UiField>
        <UiField label="Лиды" :hint="hints.leads">
          <UInput v-model="draftLeads" type="number" min="0" step="1" placeholder="—" input-class="tabular-nums" />
        </UiField>
        <UiField label="% в ТОП-10" :hint="hints.top10">
          <UInput v-model="draftTop10" type="number" min="0" max="100" step="0.1" placeholder="—" input-class="tabular-nums" />
        </UiField>
      </div>

      <UiField label="Источник цифр"><USelect v-model="draftSource" :options="SOURCE_OPTIONS" /></UiField>
      <UiField label="Комментарий" opt="опционально">
        <UTextarea v-model="draftComment" :rows="2" resize placeholder="Например: часть лидов пришла по телефону, учтено вручную" />
      </UiField>
      <label class="flex items-start gap-2.5 text-sm cursor-pointer">
        <input v-model="draftShowInReport" type="checkbox" class="mt-0.5 w-4 h-4 rounded border-zinc-300 accent-accent">
        <span>Показать в отчёте клиенту за этот месяц</span>
      </label>
    </form>

    <template #footer>
      <UButton type="button" color="white" :disabled="saving" @click="open = false">Отмена</UButton>
      <AccessGate :allowed="can('project.update')" :tip="TIP_TEAM">
        <UButton
          type="button"
          color="primary"
          :loading="saving"
          :disabled="!can('project.update') || saving"
          @click="handleSave"
        >
          {{ saving ? 'Сохранение…' : dirtyCount > 1 ? `Сохранить (${dirtyCount} мес.)` : 'Сохранить факт' }}
        </UButton>
      </AccessGate>
    </template>
  </UiSheet>
</template>
