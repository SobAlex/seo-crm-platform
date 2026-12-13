<script setup lang="ts">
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
const newDraft = () => ({ title: '', description: '', until: '', files: [] })

async function load() {
  try {
    const response = await crmFetch<{ rows: Approval[]; canSend: boolean }>(base.value, { query: { taskId: props.taskId } })
    rows.value = response.rows
    canSend.value = response.canSend
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
onMounted(load)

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
    <p v-if="!rows.length && !form" class="text-sm text-zinc-500">Согласований пока нет.</p>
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
    <article v-for="row in rows" :key="row.id" class="border-t border-zinc-100 pt-3 space-y-2">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="text-sm font-medium break-words">{{ row.title }}</h3>
        <SharedStatusBadge :label="statuses[row.status]" />
      </div>
      <p class="text-xs text-zinc-500">Версия {{ row.version }}<template v-if="row.dueDate"> · срок {{ fmtDate(row.dueDate) }}</template></p>
      <p v-if="row.description" class="whitespace-pre-wrap text-sm break-words">{{ row.description }}</p>
      <p v-if="row.clientComment" class="text-sm whitespace-pre-wrap break-words">{{ row.clientComment }}</p>
      <ul v-if="row.materials.length" class="space-y-1">
        <li v-for="file in row.materials" :key="file.url"><a :href="file.url" class="text-sm text-blue-700 underline break-all">{{ file.name }}</a></li>
      </ul>
      <div class="flex flex-wrap gap-2">
        <UButton v-if="row.status === 'DRAFT' && (canSend || taskId)" color="white" size="xs"
          @click="form = { ...newDraft(), id: row.id, title: row.title, description: row.description ?? '', until: row.dueDate?.slice(0, 10) ?? '' }">Изменить</UButton>
        <UButton v-if="row.status === 'DRAFT' && taskId && taskStatus === 'ON_REVIEW' && reporterId === auth.user.value?.id && !row.readyAt"
          color="white" size="xs" :disabled="pending" @click="act(row, 'ready')">Подтвердить готовность</UButton>
        <UButton v-if="row.status === 'DRAFT' && canSend && (!row.taskId || row.readyAt)" size="xs" :disabled="pending" @click="act(row, 'send')">Отправить клиенту</UButton>
        <UButton v-if="row.status === 'PENDING' && canSend" color="white" size="xs" :disabled="pending" @click="act(row, 'revoke')">Отозвать</UButton>
        <UButton v-if="['APPROVED', 'REJECTED', 'REVOKED'].includes(row.status) && can('project.view') && (canSend || taskId)"
          color="white" size="xs" @click="form = { ...newDraft(), priorApprovalId: row.id, taskId: row.taskId ?? undefined, title: row.title }">Подготовить новую версию</UButton>
      </div>
    </article>
  </section>
</template>
