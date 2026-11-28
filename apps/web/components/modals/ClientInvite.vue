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

const { can } = useRole()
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

const form = ref({
  client: '',
  role: 'client' as const,
  email: '',
  contact: '',
  all: false,
  projects: [] as string[]
})

const selectedClient = computed(() => clients.value.find(c => c.id === form.value.client))
const clientOptions = computed(() => clients.value.map(c => ({ value: c.id, label: c.name })))
const projectList = computed(() => selectedClient.value?.projects ?? [])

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
    const rows = await $fetch<ApiClientRow[]>('/api/clients', { credentials: 'include' })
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
  form.value = { client: '', role: 'client', email: props.prefillEmail || '', contact: props.prefillContact || '', all: false, projects: [] }
  void loadClients()
})

watch(() => form.value.client, (id, prev) => {
  if (!prev || !open.value || !id) return
  applyClientSelection(clients.value.find(c => c.id === id), false)
})

watch(() => form.value.all, (all) => {
  if (all) form.value.projects = projectList.value.map(p => p.id)
})

async function submit() {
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
    await $fetch('/api/invites', {
      method: 'POST',
      credentials: 'include',
      body: {
        email,
        role: 'client',
        firstName,
        lastName
      }
    })
    emit('invited', {
      client: selectedClient.value?.name ?? '',
      email,
      contact: form.value.contact.trim(),
      projects: form.value.projects
    })
    open.value = false
    notify('Приглашение отправлено', 'success')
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
    subtitle="Клиент получит ссылку для входа и доступ к просмотру результатов, дорожной карты и согласования задач"
    :submit="pending ? 'Отправка…' : 'Отправить приглашение'"
    :submit-allowed="can('users.invite') && !pending"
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
    <UiField v-if="projectList.length" label="Проекты" hint="Клиент увидит только выбранные проекты — в режиме просмотра">
      <div class="rounded-2xl border border-zinc-200 p-4 space-y-3">
        <label class="flex items-start gap-2.5 text-sm cursor-pointer">
          <input v-model="form.all" type="checkbox" name="all_projects" class="mt-0.5 w-4 h-4 rounded border-zinc-300 accent-accent">
          <span>Все проекты клиента</span>
        </label>
        <div class="border-t border-zinc-100 pt-3 space-y-2">
          <label v-for="p in projectList" :key="p.id" class="flex items-start gap-2.5 text-sm cursor-pointer" :class="form.all && 'opacity-50'">
            <input v-model="form.projects" type="checkbox" name="projects" :value="p.id" :disabled="form.all" class="mt-0.5 w-4 h-4 rounded border-zinc-300 accent-accent">
            <span>{{ p.name }}</span>
          </label>
        </div>
      </div>
    </UiField>
    <div class="rounded-2xl bg-zinc-50 px-4 py-3 text-xs text-zinc-600 leading-relaxed">
      Роль при приглашении: <strong>Клиент</strong> (<code class="text-zinc-700">client</code>) — результаты, дорожная карта, принятые отчёты и задачи на согласовании. Внутренние часы и ставки скрыты.
    </div>
  </UiSheet>
</template>
