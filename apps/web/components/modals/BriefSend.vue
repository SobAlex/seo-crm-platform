<script setup lang="ts">
// Окно «Отправить бриф»: реальная публичная ссылка /brief-form/[publicToken] из БД.
import type { BriefSent, ClientBriefSummary } from '~/types/clients'

const props = defineProps<{
  modelValue: boolean
  /** Клиент выбран заранее. */
  prefillClient?: string
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  sent: [detail: BriefSent]
}>()

const { can } = useRole()
const notify = useNotify()
const origin = useRequestURL().origin

const open = computed({
  get: () => props.modelValue,
  set: v => emit('update:modelValue', v)
})

interface ApiClientBriefOption {
  id: string
  slug: string
  name: string
  brief: ClientBriefSummary
}

const clients = ref<ApiClientBriefOption[]>([])
const loading = ref(false)
const creating = ref(false)
const selectedClientId = ref('')
const activeBrief = ref<ClientBriefSummary | null>(null)

const clientOptions = computed(() => clients.value.map(c => ({ value: c.id, label: c.name })))
const selectedClient = computed(() => clients.value.find(c => c.id === selectedClientId.value))

const path = computed(() => activeBrief.value?.publicToken ? `/brief-form/${activeBrief.value.publicToken}` : '')
const link = computed(() => (path.value ? origin + path.value : ''))

async function loadClients() {
  loading.value = true
  try {
    const rows = await crmFetch<ApiClientBriefOption[]>('/api/clients', { credentials: 'include' })
    clients.value = rows
    const match = props.prefillClient
      ? rows.find(c => c.id === props.prefillClient || c.slug === props.prefillClient)
      : rows[0]
    selectedClientId.value = match?.id ?? rows[0]?.id ?? ''
    activeBrief.value = match?.brief ?? rows[0]?.brief ?? null
    if (selectedClientId.value && !activeBrief.value?.publicToken) {
      await ensureBriefForSelected()
    }
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    loading.value = false
  }
}

async function ensureBriefForSelected() {
  if (!selectedClientId.value || !can('client.manage')) return
  creating.value = true
  try {
    const created = await crmFetch<{ id: string; status: 'DRAFT' | 'SENT' | 'COMPLETED'; publicToken: string }>(`/api/briefs/client/${selectedClientId.value}`, {
      method: 'POST',
      credentials: 'include'
    })
    activeBrief.value = {
      id: created.id,
      status: created.status,
      state: created.status === 'COMPLETED' ? 'filled' : 'sent',
      publicToken: created.publicToken
    }
    const item = clients.value.find(c => c.id === selectedClientId.value)
    if (item) item.brief = activeBrief.value
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    creating.value = false
  }
}

watch(open, (v) => {
  if (v) void loadClients()
})

watch(selectedClientId, (id) => {
  if (!open.value || !id) return
  const found = clients.value.find(c => c.id === id)
  activeBrief.value = found?.brief ?? null
  if (!activeBrief.value?.publicToken) {
    void ensureBriefForSelected()
  }
})

async function copy() {
  if (!link.value) return
  try { await navigator.clipboard?.writeText(link.value) } catch { /* ignore */ }
  if (activeBrief.value?.id && activeBrief.value.status === 'DRAFT') {
    try {
      await crmFetch(`/api/briefs/${activeBrief.value.id}/send`, { method: 'POST', credentials: 'include' })
      activeBrief.value.status = 'SENT'
      activeBrief.value.state = 'sent'
    } catch { /* ignore */ }
  }
  notify('Ссылка на бриф скопирована', 'success')
}

async function submit() {
  if (activeBrief.value?.id && activeBrief.value.status === 'DRAFT') {
    try {
      await crmFetch(`/api/briefs/${activeBrief.value.id}/send`, { method: 'POST', credentials: 'include' })
    } catch { /* ignore */ }
  }
  emit('sent', {
    client: selectedClient.value?.slug || selectedClient.value?.id || '',
    label: selectedClient.value?.name ?? '',
    mode: 'link'
  })
}
</script>

<template>
  <UiSheet
    v-model="open"
    title="Отправить бриф"
    subtitle="Персональная публичная ссылка на анкету клиента"
    submit="Готово"
    :submit-allowed="can('client.manage') && Boolean(link)"
    submit-tip="Управление клиентами доступно менеджерам и руководству"
    @submit="submit"
  >
    <UiField label="Клиент" req>
      <USelect v-model="selectedClientId" :options="clientOptions" :disabled="loading" required />
    </UiField>
    <UiField v-if="link" label="Ссылка на бриф" hint="Клиент заполнит бриф без входа в CRM. Ответы автоматически сохранятся в карточке клиента.">
      <div class="flex gap-2">
        <UInput :model-value="link" name="link" readonly class="flex-1 min-w-0" input-class="bg-zinc-50 text-zinc-600 font-mono text-xs" />
        <UButton color="black" class="rounded-full px-4 text-sm shrink-0" @click="copy">Скопировать ссылку</UButton>
      </div>
    </UiField>
    <div v-else-if="loading || creating" class="text-xs text-zinc-500 py-2">Подготовка ссылки на анкету…</div>
    <div v-else class="rounded-xl bg-zinc-50 border border-zinc-200 px-3.5 py-2.5 text-xs text-zinc-500">
      Не удалось создать бриф: проверьте, добавлены ли вопросы в разделе «Шаблоны → Бриф».
    </div>
    <div v-if="path" class="pt-1">
      <UButton :to="path" target="_blank" rel="noopener" color="white" block class="rounded-full text-sm">Открыть форму брифа ↗</UButton>
    </div>
  </UiSheet>
</template>
