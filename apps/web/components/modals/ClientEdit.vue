<script setup lang="ts">
// Окно «Редактировать клиента» (registerModal('client-edit') в assets/modals.js). reset: false — правки сохраняются между открытиями.
import type { ClientForm, ClientUpdated } from '~/types/clients'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  updated: [client: ClientUpdated]
}>()

const { can } = useRole()
const notify = useNotify()

const blank = (): ClientForm => ({
  name: '', inn: '', city: '', contact: '', post: '', email: '', phone: '', logo: ''
})
const form = ref<ClientForm>(blank())
const status = ref('ACTIVE')
const fields = ref<{ check: () => boolean } | null>(null)

const open = computed({
  get: () => props.modelValue,
  set: v => emit('update:modelValue', v)
})
watch(open, v => { if (v) void load() })

const route = useRoute()
const pending = ref(false)

async function load() {
  try {
    const row = await crmFetch<{
      name: string
      inn: string | null
      city: string | null
      contactPerson: string
      contactPosition: string
      email: string
      phone: string
      status: string
      contacts?: Array<{ id: string; name: string; position: string | null; email: string | null; phone: string | null; isPrimary: boolean }>
    }>(`/api/clients/${route.params.id}`, { credentials: 'include' })
    const primary = row.contacts?.find(c => c.isPrimary) ?? row.contacts?.[0]
    status.value = row.status || 'ACTIVE'
    form.value = {
      name: row.name,
      inn: row.inn || '',
      city: row.city || '',
      contact: primary?.name ?? row.contactPerson ?? '',
      post: primary?.position ?? row.contactPosition ?? '',
      email: primary?.email ?? row.email ?? '',
      phone: primary?.phone ?? row.phone ?? '',
      logo: ''
    }
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

async function submit() {
  if (fields.value && !fields.value.check()) return
  const f = form.value
  pending.value = true
  try {
    await crmFetch(`/api/clients/${route.params.id}`, {
      method: 'PUT',
      credentials: 'include',
      body: {
        name: String(f.name ?? '').trim(),
        contactPerson: String(f.contact ?? '').trim(),
        email: String(f.email ?? '').trim(),
        phone: String(f.phone ?? '').trim(),
        inn: String(f.inn ?? '').trim(),
        city: String(f.city ?? '').trim(),
        contactPosition: String(f.post ?? '').trim(),
        status: status.value
      }
    })
    emit('updated', { ...f })
    open.value = false
    notify('Карточка клиента сохранена', 'success')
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
    title="Редактировать клиента"
    :subtitle="form.name || 'Карточка клиента'"
    size="lg"
    :submit="pending ? 'Сохранение…' : 'Сохранить'"
    :submit-allowed="can('client.manage') && !pending"
    submit-tip="Управление клиентами доступно менеджерам и руководству"
    manual
    @submit="submit"
  >
    <ClientsFields ref="fields" v-model="form" :logo-id="String(route.params.id || '')" />
    <UiField label="Статус клиента">
      <USelect v-model="status" :options="[{ value: 'ACTIVE', label: 'Активный' }, { value: 'LEAD', label: 'Лид' }, { value: 'PAUSED', label: 'На паузе' }]" />
    </UiField>
  </UiSheet>
</template>
