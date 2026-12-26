<script setup lang="ts">
import { expenseCategories as categories, expenseSources as sources } from '~/types/tasks'
const props = defineProps<{ projectId: string; defaultMonth?: string }>()

interface Budget {
  month: string
  currency: string
  budget: string | null
  hourlyRate: string | null
  projectManualHoursLimit: string | null
  originalHours: string | null
  budgetExpenses: string | null
  separateExpenses: string | null
  spentHours: string
  availableHours: string | null
  remainingHours: string | null
  remainingBudget: string | null
  budgetOverrun: boolean
  hasBudget: boolean
  hasRate: boolean
  breakdown: { category: string; amount: string; source: string }[]
  canManage: boolean
}

const labelFor = (labels: Record<string, string>, value: string) => labels[value] ?? value
const today = new Date().toISOString().slice(0, 10)
const month = ref(props.defaultMonth || today.slice(0, 7))
const endpoint = computed(() => '/api/projects/' + encodeURIComponent(props.projectId) + '/budget')
const notify = useNotify()
const data = ref<Budget | null>(null)
const loading = ref(false)
const error = ref('')
let generation = 0

async function load() {
  if (!props.projectId || !month.value) return
  const request = ++generation
  loading.value = true
  error.value = ''
  data.value = null
  try {
    const result = await crmFetch<Budget>(endpoint.value, { query: { month: month.value } })
    if (request !== generation) return
    data.value = result
  } catch (failure) {
    if (request === generation) error.value = apiErrorMessage(failure)
  } finally {
    if (request === generation) loading.value = false
  }
}

watch([month, () => props.projectId], () => { void load() })
onMounted(load)

const amountLabel = (value: string | null) => value === null ? '—' : new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: data.value?.currency || 'RUB'
}).format(Number(value))

const saving = ref(false)
const conditions = ref<{ budget: string; hourlyRate: string } | null>(null)
function openConditions() {
  if (data.value) conditions.value = { budget: data.value.budget ?? '', hourlyRate: data.value.hourlyRate ?? '' }
}
async function saveConditions() {
  if (!conditions.value || saving.value) return
  saving.value = true
  try {
    const asMoney = (value: string) => value.trim().replace(',', '.') || null
    await crmFetch(endpoint.value + '/conditions', {
      method: 'PUT', body: { month: month.value, budget: asMoney(conditions.value.budget), hourlyRate: asMoney(conditions.value.hourlyRate) }
    })
    conditions.value = null
    await load()
    notify('Условия периода сохранены', 'success')
  } catch (failure) {
    notify(apiErrorMessage(failure), 'error')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="rounded-2xl bg-white shadow-card p-4 sm:p-6 space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h3 class="font-semibold">Бюджет и расходы</h3>
      <UPopover>
        <UButton color="white" icon="i-heroicons-calendar-days" aria-label="Бюджетный период">{{ month }}</UButton>
        <template #panel><div class="p-3 w-72"><UiSingleMonthPicker v-model="month" label="Бюджетный период" /></div></template>
      </UPopover>
    </div>
    <p v-if="loading" role="status" class="text-sm text-zinc-500">Загружаем период…</p>
    <p v-else-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
    <template v-else-if="data">
        <p v-if="!data.hasBudget || !data.hasRate" class="text-sm text-zinc-600">
          {{ !data.hasBudget ? 'Бюджет не настроен' : 'Расчётная ставка не задана' }}
        </p>
        <dl class="grid grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
          <div v-if="data.budget !== null"><dt class="text-zinc-500">Чек</dt><dd>{{ amountLabel(data.budget) }}</dd></div>
          <div v-if="data.hourlyRate !== null"><dt class="text-zinc-500">Ставка проекта</dt><dd>{{ amountLabel(data.hourlyRate) }} / ч</dd></div>
          <div v-if="data.originalHours !== null"><dt class="text-zinc-500">Исходный бюджет времени</dt><dd>{{ data.originalHours }} ч</dd></div>
          <div v-if="data.projectManualHoursLimit !== null"><dt class="text-zinc-500">Ручной плановый лимит</dt><dd>{{ data.projectManualHoursLimit }} ч</dd></div>
          <div v-if="data.budgetExpenses !== null"><dt class="text-zinc-500">Расходы из чека</dt><dd>{{ amountLabel(data.budgetExpenses) }}</dd></div>
          <div v-if="data.separateExpenses !== null"><dt class="text-zinc-500">Отдельные расходы</dt><dd>{{ amountLabel(data.separateExpenses) }}</dd></div>
          <div><dt class="text-zinc-500">Затрачено</dt><dd>{{ data.spentHours }} ч</dd></div>
          <div v-if="data.availableHours !== null"><dt class="text-zinc-500">Доступные часы после расходов</dt><dd>{{ data.availableHours }} ч</dd></div>
          <div v-if="data.remainingHours !== null"><dt class="text-zinc-500">Остаток времени</dt><dd :class="data.budgetOverrun && 'text-red-700'">{{ data.remainingHours }} ч</dd></div>
          <div v-if="data.remainingBudget !== null"><dt class="text-zinc-500">Расчётный остаток</dt><dd>{{ amountLabel(data.remainingBudget) }}</dd></div>
        </dl>
        <p v-if="data.budgetOverrun" role="status" class="text-sm font-medium text-red-700">Расчётный перерасход</p>
        <UButton v-if="data.canManage" color="white" @click="openConditions">Изменить условия периода</UButton>
        <ul v-if="data.breakdown.length" class="space-y-1 text-sm">
          <li v-for="item in data.breakdown" :key="item.category + item.source">
            {{ labelFor(categories, item.category) }} · {{ labelFor(sources, item.source) }} · {{ amountLabel(item.amount) }}
          </li>
        </ul>
      <form v-if="conditions" class="grid sm:grid-cols-2 gap-3 rounded-xl border p-4" @submit.prevent="saveConditions">
        <UiField label="Чек периода"><UInput v-model="conditions.budget" inputmode="decimal" /></UiField>
        <UiField label="Расчётная ставка"><UInput v-model="conditions.hourlyRate" inputmode="decimal" /></UiField>
        <div class="flex gap-2">
          <UButton type="submit" :loading="saving">Сохранить</UButton>
          <UButton color="white" @click="conditions = null">Отмена</UButton>
        </div>
      </form>
    </template>
  </section>
</template>
