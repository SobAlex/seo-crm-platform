<script setup lang="ts">
const open = defineModel<boolean>({ required: true })
const props = defineProps<{ version: number; clientId?: string }>()
const { confirm } = useConfirm()
const notify = useNotify()
interface Invitation {
  id: string
  email: string
  role: string
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED'
  deliveryStatus: 'QUEUED' | 'SENDING' | 'ACCEPTED' | 'DELIVERED' | 'FAILED' | null
  deliveryFailure: string | null
}
const rows = ref<Invitation[]>([])
const loading = ref(false)
const saving = ref('')
const error = ref('')
const states = { PENDING: 'Ожидает принятия', ACCEPTED: 'Принято', EXPIRED: 'Истекло', REVOKED: 'Отозвано' }
const delivery = {
  QUEUED: 'Письмо в очереди', SENDING: 'Отправляется',
  ACCEPTED: 'Принято SMTP', DELIVERED: 'Доставлено', FAILED: 'Ошибка отправки'
}
const retryIds = new Map<string, string>()
let poll: ReturnType<typeof setInterval> | undefined
let fetching = false

async function load(quiet = false) {
  if (!open.value || fetching) return
  fetching = true
  loading.value = !quiet
  error.value = ''
  try {
    rows.value = await crmFetch<Invitation[]>('/api/invites', {
      query: props.clientId ? { clientId: props.clientId } : { scope: 'staff' }
    })
  } catch (err) {
    error.value = apiErrorMessage(err)
  } finally {
    loading.value = false
    fetching = false
  }
}

watch([open, () => props.version, () => props.clientId], () => {
  clearInterval(poll)
  if (!open.value) return
  void load()
  poll = setInterval(() => {
    if (!saving.value && rows.value.some(row => row.deliveryStatus === 'QUEUED' || row.deliveryStatus === 'SENDING')) {
      void load(true)
    }
  }, 3_000)
})
onBeforeUnmount(() => clearInterval(poll))

async function retry(row: Invitation) {
  if (saving.value) return
  if ((row.deliveryStatus === 'ACCEPTED' || row.deliveryFailure === 'SMTP_RESULT_UNKNOWN') && !await confirm({
    title: 'Отправить приглашение повторно?',
    text: 'Почтовый сервер мог принять предыдущую попытку. При повторе адресат может получить второе письмо с той же ссылкой.'
  })) return
  saving.value = row.id
  const requestId = retryIds.get(row.id) ?? crypto.randomUUID()
  retryIds.set(row.id, requestId)
  try {
    await crmFetch('/api/invites/' + row.id + '/retry', { method: 'POST', body: { requestId } })
    retryIds.delete(row.id)
    await load()
    notify('Письмо поставлено в очередь', 'success')
  } catch (err) {
    notify(apiErrorMessage(err), 'error')
  } finally {
    saving.value = ''
  }
}

async function revoke(row: Invitation) {
  if (saving.value || !await confirm({ title: 'Отозвать приглашение?', text: row.email })) return
  saving.value = row.id
  try {
    await crmFetch('/api/invites/' + row.id, { method: 'DELETE' })
    await load()
    notify('Приглашение отозвано', 'success')
  } catch (err) { notify(apiErrorMessage(err), 'error') } finally { saving.value = '' }
}
</script>

<template>
  <UModal v-model="open">
    <div class="p-6 space-y-4">
      <h2 class="text-lg font-semibold">Приглашения</h2>
      <p v-if="loading" role="status" class="text-sm text-zinc-500">Загрузка…</p>
      <p v-else-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
      <p v-else-if="!rows.length" class="text-sm text-zinc-500">Приглашений пока нет.</p>
      <ul v-else class="divide-y divide-zinc-100">
        <li v-for="row in rows" :key="row.id" class="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <div>
            <p class="font-medium break-all">{{ row.email }}</p>
            <p class="text-zinc-500">{{ dbRoleLabel(row.role) }} · {{ states[row.status] }}</p>
            <p v-if="row.deliveryStatus" :class="row.deliveryStatus === 'FAILED' ? 'text-red-700' : 'text-zinc-500'">
              {{ row.deliveryFailure === 'SMTP_RESULT_UNKNOWN' ? 'Результат отправки неизвестен' : delivery[row.deliveryStatus] }}
            </p>
          </div>
          <div v-if="row.status === 'PENDING'" class="flex flex-wrap gap-2">
            <UButton v-if="row.deliveryStatus === 'FAILED' || row.deliveryStatus === 'ACCEPTED'" color="white" size="xs" :disabled="!!saving" @click="retry(row)">Отправить повторно</UButton>
            <UButton color="white" size="xs" :disabled="!!saving" @click="revoke(row)">Отозвать</UButton>
          </div>
        </li>
      </ul>
      <UButton color="white" @click="open = false">Закрыть</UButton>
    </div>
  </UModal>
</template>
