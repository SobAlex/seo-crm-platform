<script setup lang="ts">
import { CALENDAR_KINDS, localDay, type CalendarChoice, type CalendarEvent } from '~/types/calendar'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist'] })
useHead({ title: 'Календарь — SEO Control' })

interface CalendarData { events: CalendarEvent[]; projects: CalendarChoice[]; clients: CalendarChoice[]; employees: CalendarChoice[] }
const categoryNames = { tasks: 'Задачи и комментарии', deadlines: 'Сроки задач', clients: 'Брифы и согласования',
  reports: 'Отчёты', chat: 'Чаты', calendar: 'Рабочий календарь', projects: 'Назначения на проекты' }
const tabs = [{ value: 'calendar', label: 'Календарь' }, { value: 'settings', label: 'Уведомления' }]
const tab = ref('calendar')
const today = localDay(new Date())
const selected = ref(today)
const month = ref(today.slice(0, 7))
const filters = reactive({ projectId: '', userId: '', kind: '' })
const data = ref<CalendarData>()
const pending = ref(true)
const error = ref('')
const modal = ref(false)
const editing = ref<CalendarEvent | null>(null)
const timeZone = ref('')
const disabled = ref<string[]>([])
const preferenceError = ref('')
const preferencesReady = ref(false)
const savingPreferences = ref(false)
const notify = useNotify()
let request = 0
const dates = computed(() => {
  const [year, number] = month.value.split('-').map(Number)
  const first = new Date(year, number - 1, 1)
  const offset = (first.getDay() + 6) % 7
  return Array.from({ length: 43 }, (_, index) => new Date(year, number - 1, index + 1 - offset))
})
const cells = computed(() => dates.value.slice(0, 42).map(date => {
  const key = localDay(date)
  const events = data.value?.events.filter(event => {
    if (!event.allDay) return localDay(new Date(event.startsAt)) === key
    return key >= event.startsAt.slice(0, 10) && key <= (event.endsOn ?? event.startsAt.slice(0, 10))
  }) ?? []
  return { key, number: date.getDate(), current: key.startsWith(month.value), events }
}))
const agenda = computed(() => cells.value.find(day => day.key === selected.value)?.events ?? [])
const displayDate = computed(() => new Date(selected.value + 'T12:00:00').toLocaleDateString('ru-RU', { dateStyle: 'full' }))
const choice = (name: string, rows?: CalendarChoice[]) => [{ value: '', label: name }, ...(rows ?? []).map(row => ({ value: row.id, label: row.name }))]
const kinds = [{ value: '', label: 'Все события' }, ...Object.entries(CALENDAR_KINDS).map(([value, label]) => ({ value, label }))]

async function load() {
  const current = ++request
  pending.value = true
  error.value = ''
  try {
    const value = await crmFetch<CalendarData>('/api/calendar', { query: {
      from: dates.value[0].toISOString(), to: dates.value[42].toISOString(), ...filters
    } })
    if (request === current) data.value = value
  } catch (failure) { if (request === current) error.value = apiErrorMessage(failure) }
  finally { if (request === current) pending.value = false }
}
function select(date: string) {
  selected.value = date
  month.value = date.slice(0, 7)
}
function step(amount: number) {
  const [year, number] = month.value.split('-').map(Number)
  select(localDay(new Date(year, number - 1 + amount, 1)))
}
function edit(event: CalendarEvent | null) {
  editing.value = event
  modal.value = true
}
function eventTime(event: CalendarEvent) {
  if (event.allDay) return 'Весь день'
  const formatter = new Intl.DateTimeFormat('ru-RU', { timeStyle: 'short' })
  const date = new Date(event.startsAt)
  return formatter.format(date) + (event.durationMin ? '–' + formatter.format(new Date(date.getTime() + event.durationMin * 60000)) : '')
}
async function loadPreferences() {
  preferenceError.value = ''
  try {
    disabled.value = (await crmFetch<{ disabled: string[] }>('/api/notifications/settings')).disabled
    preferencesReady.value = true
  } catch (failure) { preferenceError.value = apiErrorMessage(failure) }
}
async function savePreferences() {
  savingPreferences.value = true
  preferenceError.value = ''
  try {
    await crmFetch('/api/notifications/settings', { method: 'PUT', body: { disabled: disabled.value } })
    notify('Настройки уведомлений сохранены', 'success')
  } catch (failure) { preferenceError.value = apiErrorMessage(failure) }
  finally { savingPreferences.value = false }
}
onMounted(() => {
  timeZone.value = Intl.DateTimeFormat().resolvedOptions().timeZone
  void load()
})
watch([month, filters], () => void load())
watch(tab, value => { if (value === 'settings' && !preferencesReady.value) void loadPreferences() })
</script>

<template>
  <PageRegistry title="Рабочий календарь">
    <div class="space-y-4">
      <div class="flex flex-wrap gap-2">
        <UButton v-for="item in tabs" :key="item.value" :color="tab === item.value ? 'primary' : 'white'"
          :aria-pressed="tab === item.value" @click="tab = item.value">{{ item.label }}</UButton>
      </div>
      <template v-if="tab === 'calendar'">
        <div class="flex flex-wrap items-end gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <UButton color="white" icon="i-heroicons-chevron-left" aria-label="Предыдущий месяц" @click="step(-1)" />
            <UInput :model-value="month" type="month" aria-label="Месяц календаря"
              @update:model-value="value => { if (/^\d{4}-\d{2}$/.test(value)) select(value + '-01') }" />
            <UButton color="white" icon="i-heroicons-chevron-right" aria-label="Следующий месяц" @click="step(1)" />
            <UButton color="white" @click="select(today)">Сегодня</UButton>
          </div>
          <UButton class="sm:ml-auto" :disabled="!data" icon="i-heroicons-plus" @click="edit(null)">Событие</UButton>
        </div>
        <div class="flex flex-wrap items-end gap-3">
          <UiField label="Проект"><USelect v-model="filters.projectId" :options="choice('Все проекты', data?.projects)" /></UiField>
          <UiField label="Сотрудник"><USelect v-model="filters.userId" :options="choice('Все сотрудники', data?.employees)" /></UiField>
          <UiField label="Тип события"><USelect v-model="filters.kind" :options="kinds" /></UiField>
          <p v-if="timeZone" class="text-xs text-zinc-600">{{ timeZone }}</p>
        </div>
        <p v-if="error" role="alert" class="text-sm text-red-700">{{ error }} <UButton variant="link" @click="load">Повторить</UButton></p>
        <p v-if="pending" role="status" class="text-sm text-zinc-600">Обновляем события…</p>
        <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <CalendarMonthGrid :cells="cells" :selected="selected" :today="today" @select="select" />
          <section class="space-y-3 rounded-2xl bg-white p-4 shadow-card">
            <h2 class="font-semibold capitalize">{{ displayDate }}</h2>
            <p v-if="!pending && !agenda.length && !error" class="text-sm text-zinc-600">На этот день событий нет.</p>
            <ul v-else class="divide-y divide-zinc-100">
              <li v-for="event in agenda" :key="event.kind + event.id" class="space-y-1 py-3">
                <p class="text-xs text-zinc-600">{{ eventTime(event) }} · {{ CALENDAR_KINDS[event.kind] }}</p>
                <NuxtLink v-if="event.href" :to="event.href" class="break-words text-sm font-semibold text-accent hover:underline">{{ event.title }}</NuxtLink>
                <UButton v-else-if="event.editable" variant="link" :padded="false" @click="edit(event)">{{ event.title }}</UButton>
                <p v-else class="break-words text-sm font-semibold">{{ event.title }}</p>
                <p v-if="event.context" class="text-sm text-zinc-600">{{ event.context }}</p>
                <p v-if="event.description" class="whitespace-pre-wrap break-words text-sm text-zinc-600">{{ event.description }}</p>
              </li>
            </ul>
          </section>
        </div>
        <CalendarEventModal v-model="modal" :event="editing" :date="selected" :projects="data?.projects ?? []"
          :clients="data?.clients ?? []" :employees="data?.employees ?? []" @saved="load" />
      </template>
      <section v-else class="max-w-xl space-y-3 rounded-2xl bg-white p-5 shadow-card">
        <h2 class="font-semibold">Категории уведомлений</h2>
        <p v-if="preferenceError" role="alert" class="text-sm text-red-700">{{ preferenceError }}
          <UButton v-if="!preferencesReady" variant="link" @click="loadPreferences">Повторить</UButton>
        </p>
        <p v-if="!preferencesReady && !preferenceError" role="status">Загружаем настройки…</p>
        <template v-if="preferencesReady">
          <UCheckbox v-for="(label, key) in categoryNames" :key="key" :label="label"
            :model-value="!disabled.includes(key)" :disabled="savingPreferences"
            @update:model-value="enabled => disabled = enabled ? disabled.filter(category => category !== key) : [...disabled, key]" />
          <UButton :loading="savingPreferences" @click="savePreferences">Сохранить</UButton>
        </template>
      </section>
    </div>
  </PageRegistry>
</template>
