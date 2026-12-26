<script setup lang="ts">
import type { Action } from '@crm/access'
import { registryBinding, useRegistryPreferences, useRegistryRows } from '~/composables/useRegistryPreferences'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'seo_specialist', 'account_manager'] })
useHead({ title: 'Архив и корзина — SEO Control' })
const { can, role } = useRole()
const { confirm } = useConfirm()
const notify = useNotify()
const types: { value: string; label: string; permission: Action; template?: boolean }[] = [
  { value: 'project-type', label: 'Типы проектов', permission: 'templates.manage', template: true },
  { value: 'roadmap-template', label: 'Шаблоны дорожных карт', permission: 'templates.manage', template: true },
  { value: 'plan-template', label: 'Шаблоны месячных планов', permission: 'templates.manage', template: true },
  { value: 'workflow-template', label: 'Бизнес-процессы', permission: 'workflows.manage', template: true },
  { value: 'brief-template', label: 'Шаблоны брифов', permission: 'brief.manage', template: true },
  { value: 'project', label: 'Проекты', permission: 'project.archive' },
  { value: 'client', label: 'Клиенты', permission: 'client.manage' },
  { value: 'task', label: 'Задачи', permission: 'task.delete' },
  { value: 'roadmap', label: 'Дорожные карты', permission: 'project.update' },
  { value: 'stage', label: 'Этапы', permission: 'project.update' },
  { value: 'work', label: 'Работы', permission: 'project.update' },
  { value: 'plan', label: 'Месячные планы', permission: 'project.update' },
  { value: 'report', label: 'Отчёты', permission: 'report.draft' },
  { value: 'brief', label: 'Брифы клиентов', permission: 'client.manage' }
]
const allowed = computed(() => types.filter(type => can(type.permission)))
const route = useRoute()
const router = useRouter()
const kind = ref(allowed.value[0]?.value ?? 'task')
type State = 'archive' | 'trash' | 'legacy'
const states: State[] = ['archive', 'trash', 'legacy']
const state = ref<State>(allowed.value.some(type => type.template) ? 'archive' : 'trash')
const tabs = computed(() => [
  { value: 'archive', label: 'Архив шаблонов', disabled: !allowed.value.some(type => type.template) },
  { value: 'trash', label: 'Корзина' },
  { value: 'legacy', label: 'Ранее архивированные' }
])
const available = computed(() => allowed.value.filter(type => state.value === 'trash' ||
  (state.value === 'archive') === Boolean(type.template)))
interface RecordRow { id: string; name: string; archivedAt: string | null; trashedAt: string | null; restoreUntil: string | null }
const data = ref<RecordRow[]>([])
const pending = ref(true)
const error = shallowRef<unknown>(null)
let generation = 0
async function refresh() {
  const request = ++generation
  const query = { kind: kind.value, state: state.value }
  pending.value = true
  data.value = []
  error.value = null
  try {
    const records = await crmFetch<RecordRow[]>('/api/lifecycle', { query })
    if (generation === request) data.value = records
  } catch (failure) {
    if (generation === request) error.value = failure
  } finally {
    if (generation === request) pending.value = false
  }
}
function selectKind(value: string) {
  if (available.value.some(type => type.value === value)) kind.value = value
}
function selectState(value: string) {
  if (value !== 'archive' && value !== 'trash' && value !== 'legacy') return
  state.value = value
  if (!available.value.some(type => type.value === kind.value)) kind.value = available.value[0]?.value ?? ''

}
const search = ref('')
const columns = [{ key: 'name', label: 'Объект', required: true }, { key: 'date', label: 'Дата' }, { key: 'actions', label: 'Действия' }]
const preferences = useRegistryPreferences('lifecycle', { columns, mode: registryBinding(state as Ref<string>, 'state', value => states.includes(value as State)),
  filters: { kind: registryBinding(kind, 'kind', value => allowed.value.some(type => type.value === value)) } })
const { pageSize, sort, visibleColumns } = preferences
watch([kind, state, preferences.ready], () => {
  if (!preferences.ready.value && !preferences.error.value) return
  const match = allowed.value.find(type => type.value === kind.value)
  if (state.value === 'archive' && match && !match.template && route.query.kind === kind.value && route.query.state === 'archive') {
    state.value = 'legacy'
    return
  }
  if (!available.value.some(type => type.value === kind.value)) {
    const next = available.value[0]?.value
    if (!next) { state.value = 'trash'; return }
    kind.value = next
    return
  }
  void refresh()
  if (route.query.kind !== kind.value || route.query.state !== state.value) {
    void router.replace({ query: { ...route.query, kind: kind.value, state: state.value } })
  }
})
watch(preferences.error, () => { if (!preferences.ready.value) void refresh() })
const rows = computed(() => (data.value ?? []).filter(row => row.name.toLowerCase().includes(search.value.trim().toLowerCase())))
const { paged, page, pages, start } = useRegistryRows(rows, pageSize, sort, (record, key) =>
  key === 'date' ? record.trashedAt ?? record.archivedAt : record.name)
const running = ref('')
const canRestore = (record: RecordRow) => !record.restoreUntil || new Date(record.restoreUntil).getTime() > Date.now()

async function change(record: RecordRow, operation: 'restore' | 'purge') {
  if (running.value || pending.value) return
  const recordKind = kind.value
  if (operation === 'purge' && !await confirm({ title: 'Удалить объект окончательно?',
    text: 'Окончательно удалённый объект нельзя восстановить.', ok: 'Удалить окончательно', toast: false })) return
  running.value = record.id
  try {
    await crmFetch(`/api/lifecycle/${encodeURIComponent(record.id)}`, { method: 'POST',
      body: { kind: recordKind, operation, ...(operation === 'purge' && { confirmation: 'DELETE' }) } })
    await refresh()
    notify(operation === 'restore' ? 'Объект восстановлен' : 'Объект удалён', 'success')
  } catch (exception) { notify(apiErrorMessage(exception), 'error') }
  finally { running.value = '' }
}
</script>

<template>
  <PageRegistry title="Архив и корзина">
    <template #focus><UiSegmented :model-value="state" @update:model-value="selectState" :options="tabs" aria-label="Состояние объектов" /></template>
    <div class="space-y-4">
      <div class="flex flex-wrap items-end gap-2">
        <UiField label="Тип объектов"><USelect :model-value="kind" @update:model-value="selectKind" aria-label="Тип объектов" :options="available" class="max-w-xs" /></UiField>
        <UInput v-model="search" type="search" aria-label="Поиск по архиву" placeholder="Поиск по названию" />
        <USelect :model-value="sort?.key ?? 'date'" :options="[{ value: 'date', label: 'По дате' }, { value: 'name', label: 'По названию' }]"
          aria-label="Сортировка архива" @update:model-value="preferences.changeSort" />
        <UButton color="white" size="xs" aria-label="Изменить направление сортировки" @click="preferences.changeSort(sort?.key ?? 'date')">{{ sort?.direction === 'asc' ? '↑' : '↓' }}</UButton>
        <UButton v-if="search" color="white" size="xs" @click="search = ''">Сбросить поиск</UButton>
        <UiRegistryOptions :preferences="preferences" filter-presets />
      </div>
      <p v-if="state === 'trash'" class="text-sm text-zinc-600">В течение 30 дней объект можно восстановить.</p>
      <p v-if="pending" role="status" class="text-sm text-zinc-500">Загрузка…</p>
      <p v-else-if="error" role="alert" class="text-sm text-red-700">{{ apiErrorMessage(error) }} <UButton variant="link" @click="refresh()">Повторить</UButton></p>
      <p v-else-if="!rows.length" class="text-sm text-zinc-500">{{ data?.length ? 'Объекты по этому запросу не найдены.' : 'Здесь пока нет объектов этого типа.' }}</p>
      <ul v-else class="divide-y divide-zinc-100 rounded-2xl bg-white shadow-card">
        <li v-for="record in paged" :key="record.id" class="flex flex-wrap items-center gap-3 p-4">
          <template v-for="key in visibleColumns" :key="key">
            <h2 v-if="key === 'name'" class="font-medium break-words">{{ record.name }}</h2>
            <p v-else-if="key === 'date' && record.restoreUntil" class="text-xs text-zinc-500">{{ canRestore(record) ? 'Восстановить до ' + fmtDate(record.restoreUntil) : 'Срок восстановления истёк' }}</p>
            <p v-else-if="key === 'date' && record.archivedAt" class="text-xs text-zinc-500">Архивирован {{ fmtDate(record.archivedAt) }}</p>
            <div v-else-if="key === 'actions'" class="flex flex-wrap gap-2 sm:ml-auto">
              <UButton v-if="canRestore(record)" color="white" :disabled="Boolean(running)" @click="change(record, 'restore')">Восстановить</UButton>
              <UButton v-if="state === 'trash' && role === 'owner'" color="red" variant="ghost" :disabled="Boolean(running)" @click="change(record, 'purge')">Удалить окончательно</UButton>
            </div>
          </template>
        </li>
      </ul>
      <UiRegistryPager v-if="rows.length" v-model:page="page" v-model:size="pageSize" :count="paged.length" :total="rows.length" :start="start" :pages="pages" />
    </div>
  </PageRegistry>
</template>
