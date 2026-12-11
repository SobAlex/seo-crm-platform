<script setup lang="ts">
import type { ProjectMonthlyMetricRow } from '~/types/project'

const open = defineModel<boolean>({ required: true })
const props = defineProps<{
  projectId: string
  projectName?: string
  monthlyMetrics: ProjectMonthlyMetricRow[]
  initialYear?: number
}>()
const emit = defineEmits<{ saved: [] }>()

const { can } = useRole()
const notify = useNotify()

const MONTH_LABELS = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
]

type CellVal = string | number

interface DraftRow {
  plannedTraffic: CellVal
  plannedLeads: CellVal
  plannedTop10: CellVal
}

const curYear = new Date().getFullYear()
const year = ref(props.initialYear ?? curYear)
const touchedYears = ref<Set<number>>(new Set())
const drafts = ref<Record<string, DraftRow>>({})
const saving = ref(false)

function monthKey(y: number, mIdx: number) {
  return `${y}-${String(mIdx + 1).padStart(2, '0')}`
}

function asStr(v: CellVal): string {
  return v == null ? '' : String(v).trim()
}

function hasVal(v: CellVal): boolean {
  return asStr(v) !== ''
}

function fromRow(row?: ProjectMonthlyMetricRow): DraftRow {
  return {
    plannedTraffic: row?.plannedTraffic != null ? String(row.plannedTraffic) : '',
    plannedLeads: row?.plannedLeads != null ? String(row.plannedLeads) : '',
    plannedTop10: row?.plannedTop10 != null ? String(row.plannedTop10) : ''
  }
}

const factMap = computed(() => {
  const map: Record<string, ProjectMonthlyMetricRow> = {}
  for (const row of props.monthlyMetrics) map[row.month] = row
  return map
})

function ensureYearDrafts(y: number) {
  touchedYears.value.add(y)
  for (let m = 0; m < 12; m++) {
    const key = monthKey(y, m)
    if (!drafts.value[key]) {
      drafts.value[key] = fromRow(factMap.value[key])
    }
  }
}

watch(open, (isOpen) => {
  if (!isOpen) return
  year.value = props.initialYear ?? new Date().getFullYear()
  touchedYears.value = new Set([year.value])
  const nextDrafts: Record<string, DraftRow> = {}
  for (const row of props.monthlyMetrics) {
    nextDrafts[row.month] = fromRow(row)
  }
  drafts.value = nextDrafts
  ensureYearDrafts(year.value)
})

watch(year, (y) => {
  if (open.value) ensureYearDrafts(y)
})

const yearRows = computed(() =>
  MONTH_LABELS.map((label, idx) => {
    const key = monthKey(year.value, idx)
    if (!drafts.value[key]) {
      drafts.value[key] = fromRow(factMap.value[key])
    }
    return {
      key,
      label,
      draft: drafts.value[key]!
    }
  })
)

function parseOptionalInt(raw: CellVal): number | null | 'invalid' {
  const trimmed = asStr(raw)
  if (!trimmed) return null
  const num = Number(trimmed)
  if (!Number.isFinite(num) || num < 0) return 'invalid'
  return Math.round(num)
}

function parseOptionalTop10(raw: CellVal): number | null | 'invalid' {
  const trimmed = asStr(raw).replace(',', '.')
  if (!trimmed) return null
  const num = Number(trimmed)
  if (!Number.isFinite(num) || num < 0 || num > 100) return 'invalid'
  return Math.round(num * 10) / 10
}

function fillRemainingFromFirst() {
  ensureYearDrafts(year.value)
  const firstIdx = MONTH_LABELS.findIndex((_, idx) => {
    const d = drafts.value[monthKey(year.value, idx)]
    return d && (hasVal(d.plannedTraffic) || hasVal(d.plannedLeads) || hasVal(d.plannedTop10))
  })
  if (firstIdx < 0) {
    notify('Сначала заполните план хотя бы для одного месяца этого года', 'info')
    return
  }
  const source = drafts.value[monthKey(year.value, firstIdx)]!
  let updatedCount = 0
  for (let idx = firstIdx + 1; idx < 12; idx++) {
    const target = drafts.value[monthKey(year.value, idx)]!
    const isEmpty = !hasVal(target.plannedTraffic) && !hasVal(target.plannedLeads) && !hasVal(target.plannedTop10)
    if (!isEmpty) continue
    target.plannedTraffic = source.plannedTraffic
    target.plannedLeads = source.plannedLeads
    target.plannedTop10 = source.plannedTop10
    updatedCount++
  }
  notify(
    updatedCount > 0
      ? `Скопировано в ${updatedCount} пустых мес. по образцу ${MONTH_LABELS[firstIdx]!.toLowerCase()}`
      : 'Нет пустых месяцев после первого заполненного',
    updatedCount > 0 ? 'success' : 'info'
  )
}

async function handleSave() {
  if (!can('project.update') || !props.projectId || saving.value) return
  saving.value = true
  try {
    ensureYearDrafts(year.value)
    const monthKeys = new Set<string>()
    for (const y of touchedYears.value) {
      for (let m = 0; m < 12; m++) monthKeys.add(monthKey(y, m))
    }

    const items: {
      month: string
      plannedTraffic: number | null
      plannedLeads: number | null
      plannedTop10: number | null
    }[] = []

    for (const month of Array.from(monthKeys).sort()) {
      const d = drafts.value[month] ?? { plannedTraffic: '', plannedLeads: '', plannedTop10: '' }
      const plannedTraffic = parseOptionalInt(d.plannedTraffic)
      const plannedLeads = parseOptionalInt(d.plannedLeads)
      const plannedTop10 = parseOptionalTop10(d.plannedTop10)
      if (plannedTraffic === 'invalid' || plannedLeads === 'invalid' || plannedTop10 === 'invalid') {
        notify(`Проверьте значения за ${month}: числа не меньше 0, ТОП-10 от 0 до 100%`, 'error')
        return
      }
      items.push({ month, plannedTraffic, plannedLeads, plannedTop10 })
    }

    await crmFetch(`/api/projects/${props.projectId}/metrics/plans`, {
      method: 'PUT',
      credentials: 'include',
      body: { items }
    })
    open.value = false
    emit('saved')
    notify('План метрик сохранён', 'success')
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
    size="xl"
    title="План метрик по месяцам"
    :subtitle="`${projectName || 'Проект'} · плановые ориентиры для расчёта KPI и графика`"
    manual
    @submit="handleSave"
  >
    <form class="space-y-4" @submit.prevent="handleSave">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <UiYearNav v-model="year" :min="2020" :max="curYear + 10" />

        <UButton
          type="button"
          color="white"
          size="xs"
          :disabled="!can('project.update') || saving"
          @click="fillRemainingFromFirst"
        >
          Заполнить остальные месяцы по первому заполненному
        </UButton>
      </div>

      <div class="border border-zinc-200 rounded-2xl overflow-hidden">
        <table class="w-full text-sm">
          <thead class="bg-zinc-50 border-b border-zinc-200">
            <tr>
              <th class="text-left text-xs font-medium text-zinc-500 px-3.5 py-2.5 w-40">Месяц</th>
              <th class="text-left text-xs font-medium text-zinc-500 px-2.5 py-2.5">Трафик (план)</th>
              <th class="text-left text-xs font-medium text-zinc-500 px-2.5 py-2.5">Лиды (план)</th>
              <th class="text-left text-xs font-medium text-zinc-500 px-3 py-2.5">ТОП-10, % (план)</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-zinc-100">
            <tr v-for="row in yearRows" :key="row.key" class="hover:bg-zinc-50/60 transition">
              <td class="px-3.5 py-2 align-middle">
                <div class="flex items-center font-medium text-zinc-900">{{ row.label }}</div>
              </td>
              <td class="px-2 py-2 align-middle">
                <UInput
                  v-model="row.draft.plannedTraffic"
                  type="number"
                  min="0"
                  step="1"
                  size="sm"
                  placeholder="—"
                  input-class="tabular-nums"
                  :disabled="!can('project.update') || saving"
                />
              </td>
              <td class="px-2 py-2 align-middle">
                <UInput
                  v-model="row.draft.plannedLeads"
                  type="number"
                  min="0"
                  step="1"
                  size="sm"
                  placeholder="—"
                  input-class="tabular-nums"
                  :disabled="!can('project.update') || saving"
                />
              </td>
              <td class="px-2.5 py-2 align-middle">
                <UInput
                  v-model="row.draft.plannedTop10"
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  size="sm"
                  placeholder="—"
                  input-class="tabular-nums"
                  :disabled="!can('project.update') || saving"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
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
          {{ saving ? 'Сохранение…' : 'Сохранить план' }}
        </UButton>
      </AccessGate>
    </template>
  </UiSheet>
</template>
