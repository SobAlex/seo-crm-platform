<script setup lang="ts">
import { registryBinding, useRegistryPreferences, useRegistryRows } from '~/composables/useRegistryPreferences'
const props = defineProps<{ projectId: string; taskId?: string; defaultMonth?: string }>()

interface Expense {
  id: string
  taskId: string | null
  category: string
  source: string
  description: string
  amount: string
  incurredOn: string
  attachment: { name: string; url: string } | null
  voidedAt: string | null
}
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
  expenses: Expense[]
  taskExpenses: { ownOnly: boolean; month: Record<ExpenseSource, string>; total: Record<ExpenseSource, string> } | null
  history: { id: string; entityId: string; summary: string; createdAt: string }[]
  breakdown: { category: string; amount: string; source: string }[]
  canWrite: boolean
  canCorrect: boolean
  canManage: boolean
}

const categories = {
  DEVELOPMENT: 'Программные работы', COPYWRITING: 'Копирайтинг', PROMOTION: 'Ссылки и продвижение',
  SERVICES: 'Платные сервисы', DESIGN: 'Дизайн', OTHER: 'Другие расходы'
}
const sources = { PROJECT_BUDGET: 'Из чека проекта', CLIENT_SEPARATE: 'Заказчик оплачивает отдельно' }
type ExpenseSource = keyof typeof sources
const choices = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }))
const labelFor = (labels: Record<string, string>, value: string) => labels[value] ?? value
const today = new Date().toISOString().slice(0, 10)
const month = ref(props.defaultMonth || today.slice(0, 7))
const endpoint = computed(() => '/api/projects/' + encodeURIComponent(props.projectId) + '/budget')
const notify = useNotify()
const { uploadFile, isUploading } = useFileUpload({ maxMb: 20 })
const data = ref<Budget | null>(null)
const loading = ref(false)
const error = ref('')
const category = ref('')
const source = ref('')
const search = ref('')
const columns = [{ key: 'description', label: 'Описание', required: true }, { key: 'amount', label: 'Сумма' },
  { key: 'date', label: 'Дата' }, { key: 'category', label: 'Категория' }, { key: 'source', label: 'Источник' },
  { key: 'attachment', label: 'Подтверждение' }, { key: 'actions', label: 'Действия' }]
const preferences = useRegistryPreferences('expenses', { columns, filters: {
  month: registryBinding(month, 'budgetMonth', value => /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value)),
  category: registryBinding(category, 'expenseCategory', value => !value || Object.hasOwn(categories, value)),
  source: registryBinding(source, 'expenseSource', value => !value || Object.hasOwn(sources, value))
} })
const { visibleColumns, pageSize, sort } = preferences
const expenses = computed(() => (data.value?.expenses ?? []).filter(row => (!category.value || row.category === category.value)
  && (!source.value || row.source === source.value) && row.description.toLowerCase().includes(search.value.trim().toLowerCase())))
const { paged, page, pages, start } = useRegistryRows(expenses, pageSize, sort, (row, key) => {
  if (key === 'amount') return Number(row.amount)
  if (key === 'date') return row.incurredOn
  if (key === 'category') return labelFor(categories, row.category)
  return row.description
})
const sortOptions = [{ value: 'date', label: 'По дате' }, { value: 'description', label: 'По описанию' },
  { value: 'amount', label: 'По сумме' }, { value: 'category', label: 'По категории' }]
let generation = 0

async function load() {
  if (!props.projectId || !month.value) return
  const request = ++generation
  loading.value = true
  error.value = ''
  data.value = null
  try {
    const result = await crmFetch<Budget>(endpoint.value, { query: { month: month.value, taskId: props.taskId } })
    if (request !== generation) return
    data.value = result
  } catch (failure) {
    if (request === generation) error.value = apiErrorMessage(failure)
  } finally {
    if (request === generation) loading.value = false
  }
}

watch([month, () => props.projectId, () => props.taskId], () => { void load() })
onMounted(load)

const amountLabel = (value: string | null) => value === null ? '—' : new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: data.value?.currency || 'RUB'
}).format(Number(value))

const saving = ref(false)
const expenseOpen = ref(false)
const blank = () => ({
  description: '', amount: '', category: 'OTHER', source: 'PROJECT_BUDGET',
  incurredOn: month.value === today.slice(0, 7) ? today : month.value + '-01',
  attachmentUrl: '', attachmentName: '', requestId: crypto.randomUUID()
})
const expense = ref<ReturnType<typeof blank> | null>(null)
function openExpense() {
  expense.value = blank()
  expenseOpen.value = true
}

async function chooseFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file || !expense.value) return
  const uploaded = await uploadFile(file)
  if (uploaded && expense.value) {
    expense.value.attachmentUrl = uploaded.url
    expense.value.attachmentName = uploaded.originalName
  }
}

async function writeExpense() {
  if (!expense.value || saving.value || isUploading.value) return
  saving.value = true
  try {
    const { attachmentName, attachmentUrl, ...values } = expense.value
    await crmFetch(endpoint.value + '/expenses', {
      method: 'POST',
      body: { ...values, amount: values.amount.trim().replace(',', '.'), attachmentUrl: attachmentUrl || undefined, taskId: props.taskId }
    })
    expenseOpen.value = false
    expense.value = null
    if (month.value !== values.incurredOn.slice(0, 7)) month.value = values.incurredOn.slice(0, 7)
    else await load()
    notify('Расход сохранён', 'success')
  } catch (failure) {
    notify(apiErrorMessage(failure), 'error')
  } finally {
    saving.value = false
  }
}

const correction = ref<{ id: string; amount: string; source: string; reason: string; voided: boolean } | null>(null)
function openCorrection(entry: Expense, voided = false) {
  correction.value = { id: entry.id, amount: entry.amount, source: entry.source, reason: '', voided }
}
async function saveCorrection() {
  if (!correction.value || saving.value) return
  saving.value = true
  try {
    const { id, amount, source, reason, voided } = correction.value
    await crmFetch(endpoint.value + '/expenses/' + encodeURIComponent(id), {
      method: 'PATCH',
      body: { amount: voided ? undefined : amount.trim().replace(',', '.'), source, reason, voided }
    })
    correction.value = null
    await load()
    notify(voided ? 'Расход отменён' : 'Корректировка сохранена', 'success')
  } catch (failure) {
    notify(apiErrorMessage(failure), 'error')
  } finally {
    saving.value = false
  }
}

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
      <h3 class="font-semibold">{{ taskId ? 'Расходы задачи' : 'Бюджет и расходы' }}</h3>
      <UInput v-model="month" type="month" aria-label="Бюджетный период" />
      <UButton v-if="data?.canWrite" color="white" @click="openExpense">Добавить расход</UButton>
    </div>
    <p v-if="loading" role="status" class="text-sm text-zinc-500">Загружаем период…</p>
    <p v-else-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
    <template v-else-if="data">
      <template v-if="!taskId">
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
      </template>
      <dl v-else-if="data.taskExpenses" class="grid sm:grid-cols-2 gap-4 text-sm">
        <div v-for="(label, source) in sources" :key="source">
          <dt class="font-medium">{{ label }}{{ data.taskExpenses.ownOnly ? ' · мои расходы' : '' }}</dt>
          <dd class="text-zinc-600">
            Месяц {{ amountLabel(data.taskExpenses.month[source]) }} · Всего {{ amountLabel(data.taskExpenses.total[source]) }}
          </dd>
        </div>
      </dl>
      <form v-if="conditions" class="grid sm:grid-cols-2 gap-3 rounded-xl border p-4" @submit.prevent="saveConditions">
        <UiField label="Чек периода"><UInput v-model="conditions.budget" inputmode="decimal" /></UiField>
        <UiField label="Расчётная ставка"><UInput v-model="conditions.hourlyRate" inputmode="decimal" /></UiField>
        <div class="flex gap-2">
          <UButton type="submit" :loading="saving">Сохранить</UButton>
          <UButton color="white" @click="conditions = null">Отмена</UButton>
        </div>
      </form>
      <form v-if="expenseOpen && expense" class="grid sm:grid-cols-2 gap-3 rounded-xl border p-4" @submit.prevent="writeExpense">
        <UiField label="Описание расхода" req><UInput v-model="expense.description" required /></UiField>
        <UiField label="Сумма, ₽" req><UInput v-model="expense.amount" required inputmode="decimal" /></UiField>
        <UiField label="Категория"><USelect v-model="expense.category" :options="choices(categories)" /></UiField>
        <UiField label="Источник оплаты"><USelect v-model="expense.source" :options="choices(sources)" /></UiField>
        <UiField label="Дата расхода" req><UInput v-model="expense.incurredOn" type="date" required /></UiField>
        <UiField label="Подтверждение"><input type="file" class="max-w-full text-sm" @change="chooseFile"><span v-if="expense.attachmentName" class="block text-xs">{{ expense.attachmentName }}</span></UiField>
        <div class="flex gap-2">
          <UButton type="submit" :loading="saving" :disabled="isUploading">Сохранить расход</UButton>
          <UButton color="white" @click="expenseOpen = false">Отмена</UButton>
        </div>
      </form>
      <div class="flex flex-wrap items-center gap-2">
        <UInput v-model="search" type="search" aria-label="Поиск расходов" placeholder="Поиск расходов" />
        <USelect v-model="category" :options="[{ value: '', label: 'Все категории' }, ...choices(categories)]" aria-label="Категория расхода" />
        <USelect v-model="source" :options="[{ value: '', label: 'Все источники' }, ...choices(sources)]" aria-label="Источник оплаты" />
        <USelect :model-value="sort?.key ?? 'date'" :options="sortOptions" aria-label="Сортировка расходов" @update:model-value="preferences.changeSort" />
        <UButton color="white" size="xs" aria-label="Изменить направление сортировки" @click="preferences.changeSort(sort?.key ?? 'date')">{{ sort?.direction === 'asc' ? '↑' : '↓' }}</UButton>
        <UButton v-if="category || source || search" color="white" size="xs" @click="category = ''; source = ''; search = ''">Сбросить фильтры</UButton>
        <UiRegistryOptions :preferences="preferences" filter-presets />
      </div>
      <p v-if="!expenses.length" class="text-sm text-zinc-500">{{ data.expenses.length ? 'Расходы по этим фильтрам не найдены.' : 'Доступных записей за месяц нет.' }}</p>
      <ul v-else class="divide-y divide-zinc-100">
        <li v-for="row in paged" :key="row.id" class="space-y-2 py-3 text-sm">
          <template v-for="key in visibleColumns" :key="key">
            <p v-if="key === 'description'" class="font-medium break-words">{{ row.description }}</p>
            <p v-else-if="key === 'amount'" :class="row.voidedAt && 'line-through'">{{ amountLabel(row.amount) }}</p>
            <p v-else-if="key === 'date'" class="text-zinc-600">{{ fmtDate(row.incurredOn) }}</p>
            <p v-else-if="key === 'category'" class="text-zinc-600">{{ labelFor(categories, row.category) }}</p>
            <p v-else-if="key === 'source'" class="text-zinc-600">{{ labelFor(sources, row.source) }}</p>
            <p v-else-if="key === 'attachment' && row.attachment" class="break-all">
              <a :href="row.attachment.url" target="_blank" rel="noopener noreferrer" class="underline">{{ row.attachment.name }}</a>
            </p>
            <div v-else-if="key === 'actions'" class="flex flex-wrap gap-2">
              <NuxtLink v-if="row.taskId && !taskId" :to="'/tasks/' + row.taskId" class="underline">Задача</NuxtLink>
              <span v-if="row.voidedAt" class="text-zinc-500">Отменён</span>
              <template v-else-if="data.canCorrect">
                <UButton color="white" size="xs" @click="openCorrection(row)">Корректировать</UButton>
                <UButton color="white" size="xs" @click="openCorrection(row, true)">Отменить расход</UButton>
              </template>
            </div>
          </template>
          <details v-if="data.history.some(entry => entry.entityId === row.id)">
            <summary class="cursor-pointer text-zinc-600">История</summary>
            <p v-for="entry in data.history.filter(item => item.entityId === row.id)" :key="entry.id">{{ fmtDate(entry.createdAt) }} · {{ entry.summary }}</p>
          </details>
          <form v-if="correction?.id === row.id" class="grid sm:grid-cols-2 gap-3 rounded-xl border p-3" @submit.prevent="saveCorrection">
            <UiField v-if="!correction.voided" label="Сумма"><UInput v-model="correction.amount" inputmode="decimal" required /></UiField>
            <UiField v-if="!correction.voided" label="Источник"><USelect v-model="correction.source" :options="choices(sources)" /></UiField>
            <UiField label="Причина" req><UInput v-model="correction.reason" required /></UiField>
            <div class="flex gap-2">
              <UButton type="submit" :loading="saving">{{ correction.voided ? 'Подтвердить отмену' : 'Сохранить' }}</UButton>
              <UButton color="white" @click="correction = null">Закрыть</UButton>
            </div>
          </form>
        </li>
      </ul>
      <UiRegistryPager v-model:page="page" v-model:size="pageSize" :count="paged.length" :total="expenses.length" :start="start" :pages="pages" />
    </template>
  </section>
</template>
