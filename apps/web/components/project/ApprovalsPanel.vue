<script setup lang="ts">
import { registryBinding, useRegistryPreferences, useRegistryRows } from '~/composables/useRegistryPreferences'
const props = defineProps<{ projectId: string; taskId?: string; reporterId?: string; taskStatus?: string }>()
const emit = defineEmits<{ changed: [] }>()
const auth = useAuth()
const notify = useNotify()
const { confirm } = useConfirm()
const { can } = useRole()
const base = computed(() => `/api/projects/${encodeURIComponent(props.projectId)}/approvals`)
interface Approval {
  id: string
  taskId: string | null
  title: string
  description: string | null
  version: number
  status: 'DRAFT' | 'PENDING' | 'REVOKED' | 'APPROVED' | 'REJECTED'
  dueDate: string | null
  readyAt: string | null
  respondedAt: string | null
  clientComment: string | null
  materials: { name: string; url: string }[]
}
const rows = ref<Approval[]>([])
const canSend = ref(false)
const pending = ref(false)
const form = ref<{ id?: string; priorApprovalId?: string; taskId?: string; title: string; description: string; until: string; files: File[] } | null>(null)
const statuses = { DRAFT: 'Черновик', PENDING: 'Ожидает ответа', REVOKED: 'Отозвано', APPROVED: 'Принято', REJECTED: 'Отклонено' }
const status = ref('')
const search = ref('')
const loading = ref(false)
const loadError = ref('')
const columns = [{ key: 'name', label: 'Название', required: true }, { key: 'status', label: 'Статус' },
  { key: 'date', label: 'Срок' }, { key: 'description', label: 'Описание' },
  { key: 'materials', label: 'Материалы' }, { key: 'actions', label: 'Действия' }]
const preferences = useRegistryPreferences('approvals', { columns, filters: {
  status: registryBinding(status, 'approvalStatus', value => !value || Object.hasOwn(statuses, value))
} })
const { visibleColumns, sort, pageSize } = preferences
const filtered = computed(() => rows.value.filter(row => (!status.value || row.status === status.value)
  && row.title.toLowerCase().includes(search.value.trim().toLowerCase())))
const { paged, page, pages, start } = useRegistryRows(filtered, pageSize, sort,
  (row, key) => key === 'date' ? row.dueDate : key === 'status' ? statuses[row.status] : row.title)
const newDraft = () => ({ title: '', description: '', until: '', files: [] })

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const response = await crmFetch<{ rows: Approval[]; canSend: boolean }>(base.value, { query: { taskId: props.taskId } })
    rows.value = response.rows
    canSend.value = response.canSend
  } catch (error) {
    loadError.value = apiErrorMessage(error)
  } finally { loading.value = false }
}
onMounted(load)
watch([base, () => props.taskId], load)

async function save() {
  if (!form.value || pending.value) return
  pending.value = true
  try {
    const values = form.value
    const attachments: string[] = []
    for (const file of values.files) {
      const multipart = new FormData()
      multipart.append('file', file)
      const result = await crmFetch<{ url: string }>('/api/files/upload', { method: 'POST', body: multipart })
      attachments.push(result.url)
    }
    await crmFetch(base.value + (values.id ? '/' + values.id : ''), {
      method: values.id ? 'PATCH' : 'POST',
      body: { title: values.title, description: values.description, taskId: props.taskId || values.taskId,
        priorApprovalId: values.priorApprovalId, dueDate: values.until ? values.until + 'T23:59:59.999Z' : undefined, attachments }
    })
    form.value = null
    await load()
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    pending.value = false
  }
}

async function act(row: Approval, action: 'ready' | 'send' | 'revoke') {
  if (pending.value) return
  if (action === 'revoke' && !await confirm({ title: 'Отозвать согласование?', ok: 'Отозвать' })) return
  pending.value = true
  try {
    await crmFetch(`${base.value}/${row.id}/${action}`, { method: 'POST' })
    await load()
    emit('changed')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <section class="bg-white rounded-2xl shadow-card p-4 space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-sm font-semibold">Согласования</h2>
      <UButton v-if="canSend || taskId" color="white" size="xs" @click="form = newDraft()">Подготовить материалы</UButton>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <UInput v-model="search" type="search" aria-label="Поиск согласований" placeholder="Поиск согласований" />
      <USelect v-model="status" :options="[{ value: '', label: 'Все статусы' }, ...Object.entries(statuses).map(([value, label]) => ({ value, label }))]" aria-label="Статус согласования" />
      <USelect :model-value="sort?.key ?? 'date'" :options="[{ value: 'date', label: 'По сроку' }, { value: 'name', label: 'По названию' }, { value: 'status', label: 'По статусу' }]"
        aria-label="Сортировка согласований" @update:model-value="preferences.changeSort" />
      <UButton color="white" size="xs" aria-label="Изменить направление сортировки" @click="preferences.changeSort(sort?.key ?? 'date')">{{ sort?.direction === 'asc' ? '↑' : '↓' }}</UButton>
      <UButton v-if="search || status" color="white" size="xs" @click="search = ''; status = ''">Сбросить фильтры</UButton>
      <UiRegistryOptions :preferences="preferences" filter-presets />
    </div>
    <p v-if="loading" role="status" class="text-sm text-zinc-500">Загружаем согласования…</p>
    <p v-else-if="loadError" role="alert" class="text-sm text-red-700">{{ loadError }} <UButton variant="link" @click="load">Повторить</UButton></p>
    <p v-else-if="!filtered.length && !form" class="text-sm text-zinc-500">{{ rows.length ? 'Согласования по этим фильтрам не найдены.' : 'Согласований пока нет.' }}</p>
    <form v-if="form" class="space-y-3" @submit.prevent="save">
      <UiField label="Название согласования" req><UInput v-model="form.title" required maxlength="300" /></UiField>
      <UiField label="Описание для клиента"><UTextarea v-model="form.description" :rows="3" maxlength="10000" /></UiField>
      <UiField label="Ответ до конца дня по UTC"><UInput v-model="form.until" type="date" /></UiField>
      <UiField label="Материалы">
        <input type="file" multiple class="w-full text-xs" @change="event => { if (form) form.files = Array.from((event.target as HTMLInputElement).files ?? []) }">
      </UiField>
      <div class="flex flex-wrap gap-2">
        <UButton type="submit" :loading="pending">Сохранить черновик</UButton>
        <UButton color="white" :disabled="pending" @click="form = null">Отмена</UButton>
      </div>
    </form>
    <article v-for="row in paged" :key="row.id" class="border-t border-zinc-100 pt-3 space-y-2">
      <template v-for="key in visibleColumns" :key="key">
        <h3 v-if="key === 'name'" class="text-sm font-medium break-words">{{ row.title }} · версия {{ row.version }}</h3>
        <SharedStatusBadge v-else-if="key === 'status'" :label="statuses[row.status]" />
        <p v-else-if="key === 'date' && row.dueDate" class="text-xs text-zinc-500">Срок {{ fmtDate(row.dueDate) }}</p>
        <div v-else-if="key === 'description'" class="space-y-1">
          <p v-if="row.description" class="whitespace-pre-wrap text-sm break-words">{{ row.description }}</p>
          <p v-if="row.clientComment" class="text-sm whitespace-pre-wrap break-words">{{ row.clientComment }}</p>
        </div>
        <ul v-else-if="key === 'materials' && row.materials.length" class="space-y-1">
          <li v-for="file in row.materials" :key="file.url"><a :href="file.url" class="text-sm text-blue-700 underline break-all">{{ file.name }}</a></li>
        </ul>
        <div v-else-if="key === 'actions'" class="flex flex-wrap gap-2">
        <UButton v-if="row.status === 'DRAFT' && (canSend || taskId)" color="white" size="xs"
          @click="form = { ...newDraft(), id: row.id, title: row.title, description: row.description ?? '', until: row.dueDate?.slice(0, 10) ?? '' }">Изменить</UButton>
        <UButton v-if="row.status === 'DRAFT' && taskId && taskStatus === 'ON_REVIEW' && reporterId === auth.user.value?.id && !row.readyAt"
          color="white" size="xs" :disabled="pending" @click="act(row, 'ready')">Подтвердить готовность</UButton>
        <UButton v-if="row.status === 'DRAFT' && canSend && (!row.taskId || row.readyAt)" size="xs" :disabled="pending" @click="act(row, 'send')">Отправить клиенту</UButton>
        <UButton v-if="row.status === 'PENDING' && canSend" color="white" size="xs" :disabled="pending" @click="act(row, 'revoke')">Отозвать</UButton>
        <UButton v-if="['APPROVED', 'REJECTED', 'REVOKED'].includes(row.status) && can('project.view') && (canSend || taskId)"
          color="white" size="xs" @click="form = { ...newDraft(), priorApprovalId: row.id, taskId: row.taskId ?? undefined, title: row.title }">Подготовить новую версию</UButton>
        </div>
      </template>
    </article>
    <UiRegistryPager v-model:page="page" v-model:size="pageSize" :count="paged.length" :total="filtered.length" :start="start" :pages="pages" />
  </section>
</template>
