<script setup lang="ts">
import { registryBinding, useRegistryContext, useRegistryPreferences, useRegistryRows } from '~/composables/useRegistryPreferences'
// clients.html → Сетка 1 (Registry): фокус «Сотрудничество», поиск, реестр клиентов с брифом и проектами.
import type { BriefSent, ClientBriefSummary, DirectoryClient } from '~/types/clients'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager'] })
useHead({ title: 'Клиенты — SEO Control' })

const { can } = useRole()
const notify = useNotify()

type Coop = 'active' | 'paused' | 'lead'
type ProjectStatus = 'active' | 'launch' | 'paused'
type Brief = ClientBriefSummary & { reminded?: string }
interface ClientRow {
  id: string
  name: string
  city: string
  status: Coop
  since: string
  contact: string
  phone: string
  email: string
  brief: Brief
  projects: { id: string; name: string; site: string; status: ProjectStatus }[]
  isNew?: boolean
}

const STATUS: Record<Coop, [string, string]> = {
  active: ['bg-emerald-50 text-emerald-700', 'Активный'],
  paused: ['bg-zinc-100 text-zinc-600', 'Приостановлен'],
  lead: ['bg-violet-50 text-violet-700', 'Лид']
}

const clients = ref<ClientRow[]>([])
const clientsLoaded = ref(false)
const listError = ref('')

// Тулбар: строка 1 — сотрудничество, строка 2 — поиск.
const coop = ref('all')
const coopOptions = [
  { value: 'all', label: 'Все' },
  { value: 'active', label: 'Активные' },
  { value: 'paused', label: 'Приостановлены' },
  { value: 'lead', label: 'Лиды' }
]
const cityFilter = ref('all')
const cityOptions = computed(() => {
  const unique = Array.from(new Set(clients.value.map(c => c.city.trim()).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, 'ru'))
  return [{ value: 'all', label: 'Все города' }, ...unique.map(city => ({ value: city, label: city }))]
})
const q = ref(typeof useRoute().query.search === 'string' ? String(useRoute().query.search) : '')
const columns = [{ key: 'name', label: 'Клиент', required: true }, { key: 'contact', label: 'Контакт' },
  { key: 'brief', label: 'Бриф' }, { key: 'projects', label: 'Проекты' }, { key: 'actions', label: 'Действия' }]
const preferences = useRegistryPreferences('clients', { columns, filters: {
  coop: registryBinding(coop, 'coop', value => coopOptions.some(option => option.value === value)),
  city: registryBinding(cityFilter, 'city')
} })
const { visibleColumns, widths, sort, pageSize } = preferences

const visible = computed(() => {
  const needle = q.value.trim().toLowerCase()
  return clients.value.filter(c =>
    (coop.value === 'all' || c.status === coop.value) &&
    (cityFilter.value === 'all' || c.city === cityFilter.value) &&
    (!needle || `${c.name} ${c.city} ${c.contact} ${c.email}`.toLowerCase().includes(needle))
  )
})

const { paged, page, pages, start } = useRegistryRows(visible, pageSize, sort, (client, key) =>
  key === 'projects' ? client.projects.length : key === 'brief' ? client.brief.status : client.name)

useRegistryContext('clients', q, page, pages, clientsLoaded)

const CREATE_TIP = 'Только владелец или руководитель могут добавлять клиентов'
const MANAGE_TIP = 'Управление клиентами доступно менеджерам и руководству'
const canCreateClient = computed(() => can('client.manage'))

interface ApiClient {
  id: string
  slug: string
  name: string
  city: string | null
  status: 'ACTIVE' | 'PAUSED' | 'LEAD'
  since: string
  contactPerson: string
  phone: string
  email: string
  brief: Brief
  projects: ClientRow['projects']
}
const STATUS_MAP: Record<ApiClient['status'], Coop> = { ACTIVE: 'active', PAUSED: 'paused', LEAD: 'lead' }

async function loadClientsList() {
  clientsLoaded.value = false
  listError.value = ''
  try {
    const rows = await crmFetch<ApiClient[]>('/api/clients', { credentials: 'include' })
    clients.value = rows.map(row => ({
      id: row.slug || row.id,
      name: row.name,
      city: row.city || '',
      status: STATUS_MAP[row.status] ?? 'active',
      since: row.since,
      contact: row.contactPerson,
      phone: row.phone,
      email: row.email,
      brief: row.brief?.state ? row.brief : { id: null, status: null, state: 'none', publicToken: null },
      projects: row.projects ?? []
    }))
  } catch (error) {
    listError.value = apiErrorMessage(error)
  } finally {
    clientsLoaded.value = true
  }
}

onMounted(loadClientsList)

const { confirm } = useConfirm()
async function removeClient(client: ClientRow) {
  if (!(await confirm({ title: 'Удалить клиента?', text: client.name, ok: 'Удалить', toast: false }))) return
  try {
    await crmFetch(`/api/clients/${client.id}`, { method: 'DELETE', credentials: 'include' })
    clients.value = clients.value.filter(row => row.id !== client.id)
    notify('Клиент удалён', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

// Окна: новый клиент и быстрые действия с брифом.
const createOpen = ref(false)
const briefOpen = ref(false)
const briefClient = ref<string | undefined>()
const origin = useRequestURL().origin

function openBrief(id: string) {
  briefClient.value = id
  briefOpen.value = true
}

async function copyBriefLink(c: ClientRow) {
  const token = c.brief.publicToken
  if (!token) {
    openBrief(c.id)
    return
  }
  const url = `${origin}/brief-form/${token}`
  try { await navigator.clipboard?.writeText(url) } catch { /* ignore */ }
  if (c.brief.id && c.brief.status === 'DRAFT') {
    try {
      await crmFetch(`/api/briefs/${c.brief.id}/send`, { method: 'POST', credentials: 'include' })
      c.brief.status = 'SENT'
      c.brief.state = 'sent'
    } catch { /* ignore */ }
  }
  notify('Ссылка на анкету скопирована', 'success')
}

async function createBriefLink(c: ClientRow) {
  if (!can('client.manage')) return
  try {
    const created = await crmFetch<{ id: string; status: 'DRAFT' | 'SENT' | 'COMPLETED'; publicToken: string }>(
      `/api/briefs/client/${c.id}`,
      { method: 'POST', credentials: 'include' }
    )
    c.brief = {
      id: created.id,
      status: created.status,
      state: created.status === 'COMPLETED' ? 'filled' : created.status === 'SENT' ? 'sent' : 'draft',
      publicToken: created.publicToken
    }
    const url = `${origin}/brief-form/${created.publicToken}`
    try { await navigator.clipboard?.writeText(url) } catch { /* ignore */ }
    notify('Ссылка на бриф создана и скопирована', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

function onCreated(c: DirectoryClient) {
  const briefObj: Brief = typeof c.brief === 'object' && c.brief
    ? c.brief
    : { id: null, status: null, state: 'none', publicToken: null }
  clients.value.unshift({ id: c.id, name: c.name, city: c.city || '', status: 'lead', since: 'добавлен сегодня', contact: c.contact, phone: c.phone || '', email: c.email, brief: briefObj, projects: [], isNew: true })
}

function onBriefSent(_e: BriefSent) {
  void loadClientsList()
}

const TD = 'md:px-3 md:py-3 lg:py-4 align-top min-w-0 before:block before:text-[11px] before:text-zinc-500 before:mb-0.5 before:content-[attr(data-label)] md:before:hidden'
const LINK = 'text-xs text-blue-600 hover:underline mt-0.5 whitespace-nowrap disabled:text-zinc-400 disabled:no-underline'
</script>

<template>
  <PageRegistry title="Клиенты">
    <template #actions>
      <AccessGate :allowed="canCreateClient" :tip="CREATE_TIP">
        <UButton :disabled="!canCreateClient" :data-deny-tip="CREATE_TIP" class="disabled:opacity-50 disabled:cursor-not-allowed" @click="createOpen = true">
          <span class="sm:hidden">+ Создать</span><span class="hidden sm:inline">+ Новый клиент</span>
        </UButton>
      </AccessGate>
    </template>

    <template #focus>
      <UiSegmented v-model="coop" :options="coopOptions" aria-label="Сотрудничество" />
    </template>

    <template #filters>
      <USelect
        v-if="cityOptions.length > 1"
        v-model="cityFilter"
        :options="cityOptions"
        size="xs"
        aria-label="Фильтр по городу"
        class="w-full sm:w-44 shrink-0"
      />
      <UInput
        v-model="q"
        type="search"
        size="xs"
        placeholder="Поиск"
        aria-label="Поиск клиентов"
        icon="i-heroicons-magnifying-glass-20-solid"
        class="w-full sm:w-64 shrink-0 sm:ml-auto"
      />
    </template>

    <section class="bg-white rounded-2xl shadow-card overflow-hidden">
      <div class="px-4 pt-3"><UiRegistryOptions :preferences="preferences" resize filter-presets /></div>
      <p v-if="listError" role="alert" class="px-4 py-3 text-sm text-red-700">{{ listError }} <UButton variant="link" @click="loadClientsList">Повторить</UButton></p>
      <p v-else-if="!clientsLoaded" role="status" class="px-4 py-3 text-sm text-zinc-600">Загружаем клиентов…</p>
      <div v-else class="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0 max-w-full">
        <table class="w-full block md:table">
          <UiRegistryHeader :columns="columns" :order="visibleColumns" :sortable="['name', 'brief', 'projects']"
            :widths="widths" :sort="sort" @sort="preferences.changeSort" />
          <tbody class="divide-y divide-zinc-100 block md:table-row-group">
            <tr v-if="clientsLoaded && !visible.length">
              <td :colspan="visibleColumns.length" class="block px-4 lg:px-6 py-10 text-sm text-zinc-500 md:table-cell">{{ clients.length ? 'Клиенты по этим фильтрам не найдены' : 'Клиенты ещё не добавлены' }}</td>
            </tr>
            <tr
              v-for="c in paged"
              :key="c.id"
              class="hover:bg-zinc-50/70 transition cursor-pointer grid grid-cols-2 gap-x-4 gap-y-3 p-4 md:p-0 md:table-row align-top"
              :class="c.isNew && 'bg-accent/5'"
              @click="navigateTo(`/clients/${c.id}`)"
            >
              <template v-for="key in visibleColumns" :key="key">
                <td v-if="key === 'name'" class="md:px-4 lg:px-6 md:py-3 lg:py-4 align-top col-span-2 md:col-span-1 text-left">
                  <div class="flex flex-wrap items-center gap-2">
                    <NuxtLink :to="`/clients/${c.id}`" class="text-sm font-semibold text-zinc-900 hover:underline" @click.stop>{{ c.name }}</NuxtLink>
                    <SharedStatusBadge :label="STATUS[c.status][1]" :badge-class="STATUS[c.status][0]" />
                  </div>
                  <div v-if="c.city" class="text-xs text-zinc-500 mt-1">{{ c.city }}</div>
                </td>
                <td v-else-if="key === 'contact'" data-label="Контакт" :class="[TD, 'md:w-56 text-left']">
                  <div class="text-sm font-medium text-zinc-800 truncate">{{ c.contact || '—' }}</div>
                  <div v-if="c.email" class="text-xs text-zinc-500 mt-0.5 truncate">{{ c.email }}</div>
                </td>
                <td v-else-if="key === 'brief'" data-label="Бриф" :class="[TD, 'md:w-44 text-left']">
                  <div v-if="c.brief.state === 'filled'" class="flex flex-col items-start">
                    <SharedStatusBadge label="Заполнен" tone="emerald" />
                  </div>
                  <div v-else-if="c.brief.state === 'sent'" class="flex flex-col items-start">
                    <SharedStatusBadge label="Отправлен" tone="amber" />
                    <AccessGate :allowed="can('client.manage')" :tip="MANAGE_TIP" @click.stop>
                      <button type="button" :disabled="!can('client.manage')" :data-deny-tip="MANAGE_TIP" :class="LINK" @click.stop="copyBriefLink(c)">Скопировать ссылку</button>
                    </AccessGate>
                  </div>
                  <div v-else-if="c.brief.state === 'draft'" class="flex flex-col items-start">
                    <SharedStatusBadge label="Черновик" tone="zinc" />
                    <AccessGate :allowed="can('client.manage')" :tip="MANAGE_TIP" @click.stop>
                      <button type="button" :disabled="!can('client.manage')" :data-deny-tip="MANAGE_TIP" :class="LINK" @click.stop="copyBriefLink(c)">Скопировать ссылку</button>
                    </AccessGate>
                  </div>
                  <div v-else class="flex flex-col items-start">
                    <SharedStatusBadge label="Не создан" tone="zinc" />
                    <AccessGate :allowed="can('client.manage')" :tip="MANAGE_TIP" @click.stop>
                      <button type="button" :disabled="!can('client.manage')" :data-deny-tip="MANAGE_TIP" :class="LINK" @click.stop="createBriefLink(c)">Создать ссылку</button>
                    </AccessGate>
                  </div>
                </td>
                <td v-else-if="key === 'projects'" data-label="Проекты" :class="[TD, 'md:w-28 text-left text-sm']">
                  <span v-if="c.projects.length" class="text-zinc-800 tabular-nums whitespace-nowrap">
                    {{ c.projects.length }} {{ plural(c.projects.length, ['сайт', 'сайта', 'сайтов']) }}
                  </span>
                  <span v-else class="text-zinc-400 tabular-nums">—</span>
                </td>
                <td v-else-if="key === 'actions'" class="w-12 px-2 lg:px-4 md:py-3 lg:py-4 text-right align-top col-span-2 md:col-span-1">
                  <div class="pt-0.5 inline-flex">
                    <AccessGate :allowed="can('client.manage')" :tip="MANAGE_TIP" @click.stop>
                      <button
                        type="button"
                        aria-label="Удалить клиента"
                        title="Удалить клиента"
                        :disabled="!can('client.manage')"
                        :data-deny-tip="MANAGE_TIP"
                        class="inline-flex items-center justify-center p-1 rounded-lg text-zinc-400 hover:text-red-600 hover:bg-red-50 transition disabled:opacity-40"
                        @click.stop="removeClient(c)"
                      >
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    </AccessGate>
                  </div>
                </td>
              </template>
            </tr>
          </tbody>
        </table>
      </div>

      <UiRegistryPager v-model:page="page" v-model:size="pageSize" :count="paged.length" :total="visible.length" :start="start" :pages="pages" />
    </section>

    <ModalsClientCreate v-model="createOpen" @created="onCreated" />
    <ModalsBriefSend v-model="briefOpen" :prefill-client="briefClient" @sent="onBriefSent" />
  </PageRegistry>
</template>
