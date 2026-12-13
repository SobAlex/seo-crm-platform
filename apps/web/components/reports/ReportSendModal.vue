<script setup lang="ts">
const props = defineProps<{
  modelValue: boolean
  report: { id: string; title: string; clientEmail: string } | null
  publication: { id: string; version: number } | null
  contacts: { id: string; name: string; email: string | null; isPrimary: boolean }[]
}>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; queued: [] }>()
const notify = useNotify()
const pending = ref(false)
const email = ref('')
const contactId = ref('')
const channel = ref<'LINK' | 'PDF'>('LINK')
const requestId = ref('')
const contactsWithEmail = computed(() => props.contacts.filter(contact => contact.email))
const emailOptions = computed(() => [
  ...contactsWithEmail.value.map(contact => ({ value: contact.id, label: `${contact.name} · ${contact.email}` })),
  { value: '', label: 'Указать email вручную' }
])
const open = computed({ get: () => props.modelValue, set: value => emit('update:modelValue', value) })

watch(open, (shown) => {
  if (!shown) return
  contactId.value = contactsWithEmail.value.find(contact => contact.isPrimary)?.id ?? ''
  email.value = contactId.value ? '' : props.report?.clientEmail ?? ''
  channel.value = 'LINK'
  requestId.value = ''
})
watch([contactId, email, channel], () => { requestId.value = '' })

async function submit() {
  if (!props.report || !props.publication || pending.value) return
  pending.value = true
  requestId.value ||= crypto.randomUUID()
  try {
    await crmFetch(`/api/reports/${props.report.id}/send`, {
      method: 'POST',
      body: { publicationId: props.publication.id, requestId: requestId.value, channel: channel.value,
        ...(contactId.value ? { contactId: contactId.value } : { email: email.value.trim() }) }
    })
    open.value = false
    emit('queued')
    notify('Письмо добавлено в очередь', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <UiSheet v-model="open" title="Отправить отчёт" submit="Отправить" :submit-allowed="!pending" manual :submit-toast="false" @submit="submit">
    <p v-if="report && publication" class="text-sm text-zinc-700">{{ report.title }} · версия {{ publication.version }}</p>
    <UiField label="Способ отправки">
      <USelect v-model="channel" :options="[{ value: 'LINK', label: 'Ссылка на отчёт' }, { value: 'PDF', label: 'Вложение PDF' }]" />
    </UiField>
    <UiField v-if="contactsWithEmail.length" label="Получатель">
      <USelect v-model="contactId" :options="emailOptions" />
    </UiField>
    <UiField v-if="!contactId" label="Email получателя">
      <UInput v-model="email" type="email" required placeholder="client@company.ru" />
    </UiField>
  </UiSheet>
</template>
