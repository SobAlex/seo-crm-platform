<script setup lang="ts">
import type { BriefSent, ClientBriefSummary } from '~/types/clients'

const props = defineProps<{ prefillClient?: string }>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ sent: [detail: BriefSent] }>()
const { can } = useRole()
const { centralUrl } = useAuth()
const notify = useNotify()

interface ClientOption { id: string; slug: string; name: string; brief: ClientBriefSummary }
interface BriefResult {
  id: string
  status: NonNullable<ClientBriefSummary['status']>
  revision: number
  publicToken: string | null
}
const states = { DRAFT: 'draft', SENT: 'sent', COMPLETED: 'filled', CLOSED: 'closed' } as const
const clients = ref<ClientOption[]>([])
const selectedClientId = ref('')
const loading = ref(false)
const pending = ref(false)
const error = ref('')
const clientOptions = computed(() => clients.value.map(client => ({ value: client.id, label: client.name })))
const selected = computed(() => clients.value.find(client => client.id === selectedClientId.value))
const closed = computed(() => selected.value?.brief.status === 'CLOSED' || selected.value?.brief.status === 'COMPLETED')
const link = computed(() => selected.value?.brief.publicToken ? centralUrl('/brief-form/' + selected.value.brief.publicToken) : '')

async function loadClients() {
  loading.value = true
  error.value = ''
  clients.value = []
  selectedClientId.value = ''
  try {
    clients.value = await crmFetch<ClientOption[]>('/api/clients')
    const match = clients.value.find(row => row.id === props.prefillClient || row.slug === props.prefillClient)
    selectedClientId.value = match?.id ?? clients.value[0]?.id ?? ''
  } catch (failure) { error.value = apiErrorMessage(failure) }
  finally { loading.value = false }
}
watch(open, shown => { if (shown) void loadClients() })
watch(selectedClientId, () => { error.value = '' })

async function issue() {
  const client = selected.value
  if (!client || closed.value || pending.value || !can('client.manage')) return
  pending.value = true
  error.value = ''
  try {
    if (!client.brief.id) {
      const draft = await crmFetch<BriefResult>(`/api/briefs/client/${client.id}`, { method: 'POST' })
      client.brief = { ...draft, state: states[draft.status] }
    }
    const result = await crmFetch<BriefResult>(`/api/briefs/${client.brief.id}/send`, { method: 'POST' })
    if (!result.publicToken) throw new Error('Сервер не вернул действующую ссылку')
    client.brief = { ...result, state: states[result.status] }
    emit('sent', { client: client.slug || client.id, label: client.name, mode: 'link' })
    notify('Ссылка на бриф выдана', 'success')
  } catch (failure) { error.value = apiErrorMessage(failure) }
  finally { pending.value = false }
}

async function copy() {
  try {
    await navigator.clipboard.writeText(link.value)
    notify('Ссылка на бриф скопирована', 'success')
  } catch { notify('Выделите и скопируйте ссылку вручную', 'warning') }
}
</script>

<template>
  <UiSheet v-model="open" title="Ссылка на бриф" cancel="Закрыть" manual :pending="pending"
    :submit="link || closed ? false : 'Выдать ссылку'" :submit-allowed="can('client.manage') && Boolean(selected) && !loading"
    @submit="issue">
    <UiField label="Клиент" for="brief-link-client" req>
      <USelect id="brief-link-client" v-model="selectedClientId" :options="clientOptions" :disabled="loading || pending" required />
    </UiField>
    <p v-if="loading" role="status" class="text-sm text-zinc-600">Загружаем клиентов…</p>
    <p v-if="error" role="alert" class="text-sm text-red-700">{{ error }}
      <UButton v-if="!selected" color="white" size="xs" @click="loadClients">Повторить</UButton>
    </p>
    <template v-if="link">
      <UiField label="Действующая ссылка" for="brief-link-url">
        <UInput id="brief-link-url" :model-value="link" readonly />
      </UiField>
      <div class="flex flex-wrap gap-2">
        <UButton color="white" @click="copy">Скопировать ссылку</UButton>
        <UButton :to="link" target="_blank" rel="noopener" external color="white">Открыть форму брифа</UButton>
      </div>
    </template>
    <UButton v-else-if="closed && selected" :to="`/clients/${selected.id}`" color="white">Открыть карточку клиента</UButton>
  </UiSheet>
</template>
