<script setup lang="ts">
interface Settings { widgets: string[]; month: string; projectId: string; userId: string; team: '' | 'seo' | 'managers'; scope: 'all' | 'mine' }
interface WorkItem { id: string; title: string; detail?: string; href?: string; review?: boolean }
interface Widget { key: string; count: number | null; items: WorkItem[]; error?: boolean; href?: string }
interface Dashboard {
  settings: Settings
  widgets: Widget[]
  catalog: { key: string; label: string }[]
  projects: { id: string; name: string }[]
  members: { id: string; name: string }[]
}
const props = withDefaults(defineProps<{ external?: boolean }>(), { external: false })
const route = useRoute()
const notify = useNotify()
const { confirm } = useConfirm()
const data = ref<Dashboard | null>(null)
const settings = ref<Settings | null>(null)
const configuring = ref(false)
const loading = ref(true)
const error = ref('')
const changing = ref('')
const returned = ref<WorkItem | null>(null)
const reason = ref('')
const returnOpen = computed({ get: () => Boolean(returned.value), set: open => { if (!open) returned.value = null } })

function urlFilters() {
  const scalar = (key: string) => typeof route.query[key] === 'string' ? String(route.query[key]) : undefined
  const month = scalar('month')
  const scope = scalar('scope')
  const team = scalar('team')
  return {
    month: month && /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : undefined,
    projectId: scalar('projectId'),
    userId: scalar('userId'),
    scope: scope === 'all' || scope === 'mine' ? scope : undefined,
    team: team === 'seo' || team === 'managers' || team === '' ? team : undefined
  }
}

async function load(filters?: Settings, initial = false) {
  loading.value = true
  error.value = ''
  try {
    data.value = await crmFetch<Dashboard>('/api/dashboard', { query: filters ? {
      month: filters.month, projectId: filters.projectId, userId: filters.userId, scope: filters.scope, team: filters.team
    } : initial ? urlFilters() : undefined })
    settings.value = { ...data.value.settings, widgets: [...data.value.settings.widgets] }
  } catch (failure) { error.value = apiErrorMessage(failure) }
  finally { loading.value = false }
}
onMounted(() => load(undefined, true))

async function save() {
  if (!settings.value) return
  try {
    await crmFetch('/api/dashboard/settings', { method: 'PUT', body: settings.value })
    configuring.value = false
    await load()
  } catch (failure) { notify(apiErrorMessage(failure), 'error') }
}

async function reset() {
  try {
    await crmFetch('/api/dashboard/settings', { method: 'DELETE' })
    configuring.value = false
    await load()
  } catch (failure) { notify(apiErrorMessage(failure), 'error') }
}

function toggleWidget(key: string, enabled: boolean) {
  if (!settings.value) return
  settings.value.widgets = enabled ? [...settings.value.widgets, key] : settings.value.widgets.filter(widget => widget !== key)
}

function moveWidget(key: string, direction: -1 | 1) {
  if (!settings.value) return
  const widgets = [...settings.value.widgets]
  const index = widgets.indexOf(key)
  if (index < 0 || !widgets[index + direction]) return
  widgets.splice(index, 1)
  widgets.splice(index + direction, 0, key)
  settings.value.widgets = widgets
}

async function transition(task: WorkItem, action: 'accept' | 'rework') {
  if (changing.value) return
  if (action === 'accept' && !await confirm({ title: 'Принять результат задачи?', ok: 'Принять', toast: false })) return
  changing.value = task.id
  try {
    await crmFetch(`/api/tasks/${task.id}/transition`, { method: 'POST', body: { action, comment: action === 'rework' ? reason.value.trim() : undefined } })
    returned.value = null
    await load(settings.value ?? undefined)
    notify(action === 'accept' ? 'Задача принята' : 'Задача возвращена', 'success')
  } catch (failure) { notify(apiErrorMessage(failure), 'error') }
  finally { changing.value = '' }
}

const widgetTitle = (key: string) => data.value?.catalog.find(item => item.key === key)?.label ?? key
const orderedCatalog = computed(() => [...(data.value?.catalog || [])].sort((a, b) => {
  const widgets = settings.value?.widgets ?? []
  const index = (key: string) => widgets.includes(key) ? widgets.indexOf(key) : widgets.length
  return index(a.key) - index(b.key)
}))
</script>

<template>
  <div class="space-y-4">
    <div v-if="settings" class="flex flex-wrap items-end gap-3">
      <UiField label="Период"><UInput v-model="settings.month" type="month" :disabled="loading" @change="load(settings)" /></UiField>
      <UiField v-if="!props.external" label="Область"><USelect v-model="settings.scope"
        :options="[{ value: 'all', label: 'Доступные проекты' }, { value: 'mine', label: 'Мои проекты' }]"
        :disabled="loading" @change="settings.projectId = ''; load(settings)" /></UiField>
      <UiField v-if="data?.projects.length" label="Проект"><USelect v-model="settings.projectId" :disabled="loading" @change="load(settings)"
        :options="[{ value: '', label: 'Все проекты' }, ...data.projects.map(row => ({ value: row.id, label: row.name }))]" /></UiField>
      <UiField v-if="data?.members.length" label="Сотрудник"><USelect v-model="settings.userId" :disabled="loading" @change="load(settings)"
        :options="[{ value: '', label: 'Все сотрудники' }, ...data.members.map(row => ({ value: row.id, label: row.name }))]" /></UiField>
      <UiField v-if="data?.catalog.some(widget => widget.key === 'teamLoad')" label="Команда">
        <USelect v-model="settings.team" :disabled="loading" @change="load(settings)"
          :options="[{ value: '', label: 'Все команды' }, { value: 'seo', label: 'SEO' }, { value: 'managers', label: 'Менеджеры' }]" />
      </UiField>
      <UButton color="white" :disabled="loading" @click="configuring = !configuring">Настроить виджеты</UButton>
      <UButton color="white" :disabled="loading" @click="load(settings)">Обновить</UButton>
    </div>
    <section v-if="configuring && settings" class="rounded-2xl bg-white shadow-card p-4 space-y-3">
      <h2 class="text-sm font-semibold">Виджеты и их порядок</h2>
      <ul class="max-w-2xl divide-y divide-zinc-100">
        <li v-for="entry in orderedCatalog" :key="entry.key" class="flex justify-between items-center gap-2 py-2">
          <UCheckbox :label="entry.label" :model-value="settings.widgets.includes(entry.key)" @update:model-value="toggleWidget(entry.key, Boolean($event))" />
          <div v-if="settings.widgets.includes(entry.key)" class="flex gap-1 shrink-0">
            <UButton color="white" size="xs" :aria-label="`Переместить выше · ${entry.label}`" @click="moveWidget(entry.key, -1)">↑</UButton>
            <UButton color="white" size="xs" :aria-label="`Переместить ниже · ${entry.label}`" @click="moveWidget(entry.key, 1)">↓</UButton>
          </div>
        </li>
      </ul>
      <div class="flex flex-wrap gap-2"><UButton @click="save">Сохранить обзор</UButton><UButton color="white" @click="reset">Стандартный набор</UButton></div>
    </section>
    <p v-if="loading" role="status" class="text-sm text-zinc-500">Обновление обзора…</p>
    <div v-if="error" class="flex flex-wrap items-center gap-2"><p role="alert" class="text-sm text-red-700">{{ error }}</p><UButton color="white" @click="load()">Повторить</UButton></div>
    <div v-else-if="data" class="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
      <section v-for="widget in data.widgets" :key="widget.key" class="rounded-2xl bg-white shadow-card p-4 space-y-3 min-w-0">
        <div class="flex items-start justify-between gap-2">
          <h2 class="text-sm font-semibold">{{ widgetTitle(widget.key) }}</h2>
          <NuxtLink v-if="widget.href && widget.count !== null" :to="widget.href" :aria-label="'Открыть список · ' + widgetTitle(widget.key)"
            class="text-sm tabular-nums text-blue-700 hover:underline">{{ widget.count }}</NuxtLink>
          <span v-else-if="widget.count !== null" class="text-sm tabular-nums text-zinc-700">{{ widget.count }}</span>
        </div>
        <p v-if="widget.error" class="text-sm text-red-700">Данные временно недоступны.</p>
        <p v-else-if="!widget.items.length" class="text-sm text-zinc-500">Записей нет.</p>
        <ul v-else class="divide-y divide-zinc-100">
          <li v-for="row in widget.items" :key="row.id" class="py-2 first:pt-0 last:pb-0">
            <NuxtLink v-if="row.href" :to="row.href" class="text-sm text-blue-700 font-medium break-words hover:underline">{{ row.title }}</NuxtLink>
            <p v-else class="text-sm font-medium break-words">{{ row.title }}</p>
            <p v-if="row.detail" class="text-xs text-zinc-600 mt-1 break-words">{{ row.detail }}</p>
            <div v-if="row.review && widget.key === 'review'" class="flex flex-wrap gap-1 mt-2">
              <UButton color="white" size="xs" :disabled="Boolean(changing)" @click="transition(row, 'accept')">Принять</UButton>
              <UButton color="white" size="xs" :disabled="Boolean(changing)" @click="returned = row; reason = ''">Вернуть</UButton>
            </div>
          </li>
        </ul>
      </section>
    </div>
    <UiSheet v-model="returnOpen" title="Вернуть задачу" submit="Вернуть" manual :submit-allowed="Boolean(reason.trim()) && !changing" @submit="returned && transition(returned, 'rework')">
      <UiField label="Причина возврата"><UTextarea v-model="reason" required :rows="3" /></UiField>
    </UiSheet>
  </div>
</template>
