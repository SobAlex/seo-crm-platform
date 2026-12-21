<script setup lang="ts">
// Окно «Пригласить клиента в портал»: автоподстановка email контакта и реальная отправка инвайта с ролью client.
const props = defineProps<{
  modelValue: boolean
  prefillClient?: string
  prefillEmail?: string
  prefillContact?: string
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  invited: [detail: { client: string; email: string; contact: string; projects: string[] }]
}>()

const { can, canGrant } = useRole()
const notify = useNotify()

const open = computed({
  get: () => props.modelValue,
  set: v => emit('update:modelValue', v)
})

interface ApiClientRow {
  id: string
  slug: string
  name: string
  contactPerson: string
  email: string
  contacts: { id: string; name: string; email: string | null; isPrimary: boolean }[]
  projects: { id: string; name: string }[]
}

const clients = ref<ApiClientRow[]>([])
const loading = ref(false)
const pending = ref(false)
let requestId: string | undefined

const form = ref({
  client: '',
  role: 'client' as const,
  email: '',
  contact: '',
  all: false,
  projects: [] as string[]
})
watch(() => [form.value.client, form.value.email, form.value.contact], () => { requestId = undefined })

const selectedClient = computed(() => clients.value.find(c => c.id === form.value.client))
const clientOptions = computed(() => clients.value.map(c => ({ value: c.id, label: c.name })))

function applyClientSelection(c: ApiClientRow | undefined, useExplicitPrefill = false) {
  if (!c) return
  const primary = c.contacts?.find(item => item.isPrimary) || c.contacts?.[0]
  const resolvedEmail = (useExplicitPrefill && props.prefillEmail?.trim()) || primary?.email?.trim() || c.email || ''
  const resolvedContact = (useExplicitPrefill && props.prefillContact?.trim()) || primary?.name?.trim() || c.contactPerson || ''
  form.value.email = resolvedEmail
  form.value.contact = resolvedContact
  form.value.projects = (c.projects || []).map(p => p.id)
  form.value.all = form.value.projects.length > 0
}

async function loadClients() {
  loading.value = true
  try {
    const rows = await crmFetch<ApiClientRow[]>('/api/clients', { credentials: 'include' })
    clients.value = rows
    const match = props.prefillClient
      ? rows.find(c => c.id === props.prefillClient || c.slug === props.prefillClient)
      : rows[0]
    const picked = match ?? rows[0]
    form.value.client = picked?.id ?? ''
    applyClientSelection(picked, Boolean(match))
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    loading.value = false
  }
}

watch(open, (v) => {
  if (!v) return
  requestId = undefined
  form.value = { client: '', role: 'client', email: props.prefillEmail || '', contact: props.prefillContact || '', all: false, projects: [] }
  void loadClients()
})

watch(() => form.value.client, (id, prev) => {
  if (!prev || !open.value || !id) return
  applyClientSelection(clients.value.find(c => c.id === id), false)
})

async function submit() {
  if (pending.value || !form.value.client) return
  const email = form.value.email.trim()
  if (!email) {
    notify('Укажите email контакта', 'error')
    return
  }
  const parts = form.value.contact.trim().split(/\s+/).filter(Boolean)
  const firstName = parts[0] || undefined
  const lastName = parts.slice(1).join(' ') || undefined

  pending.value = true
  try {
    const result = await crmFetch<{ delivery: string; message: string }>('/api/invites', {
      method: 'POST',
      credentials: 'include',
      body: {
        email,
        role: 'client',
        clientId: form.value.client,
        firstName,
        lastName,
        requestId: requestId ??= crypto.randomUUID()
      }
    })
    if (result.delivery === 'unavailable') {
      notify(result.message, 'error')
      return
    }
    emit('invited', {
      client: selectedClient.value?.name ?? '',
      email,
      contact: form.value.contact.trim(),
      projects: form.value.projects
    })
    open.value = false
    notify(result.message, 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <UiSheet
    v-model="open"
    title="Пригласить клиента в портал"
    subtitle="Приглашение связывает аккаунт с выбранной карточкой клиента."
    :submit="pending ? 'Отправка…' : 'Отправить приглашение'"
    :submit-allowed="can('users.invite') && canGrant('client') && !pending"
    :submit-tip="TIP_SYSTEM"
    manual
    @submit="submit"
  >
    <UiField label="Клиент" req>
      <USelect v-model="form.client" :options="clientOptions" :disabled="loading || Boolean(prefillClient)" required />
    </UiField>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <UiField label="Email контакта" req>
        <UInput v-model="form.email" type="email" required placeholder="name@company.ru" />
      </UiField>
      <UiField label="Имя контакта">
        <UInput v-model="form.contact" placeholder="Сергей Волков" />
      </UiField>
    </div>
  </UiSheet>
</template>
