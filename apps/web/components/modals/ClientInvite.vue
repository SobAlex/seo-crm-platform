<script setup lang="ts">
const props = defineProps<{
  modelValue: boolean
  clientId: string
  clientName: string
  prefillEmail?: string
  prefillContact?: string
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  invited: []
}>()

const { can, canGrant } = useRole()
const notify = useNotify()
const open = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value)
})
const form = reactive({ email: '', contact: '' })
const pending = ref(false)
let requestId: string | undefined

watch(open, (visible) => {
  if (!visible) return
  requestId = undefined
  form.email = props.prefillEmail ?? ''
  form.contact = props.prefillContact ?? ''
}, { immediate: true })
watch(form, () => { requestId = undefined })

async function submit() {
  if (pending.value || !props.clientId) return
  const email = form.email.trim()
  if (!email) {
    notify('Укажите email контакта', 'error')
    return
  }
  const [firstName, ...rest] = form.contact.trim().split(/\s+/).filter(Boolean)

  pending.value = true
  try {
    const result = await crmFetch<{ delivery: string; message: string }>('/api/invites', {
      method: 'POST',
      credentials: 'include',
      body: {
        email,
        role: 'client',
        clientId: props.clientId,
        firstName,
        lastName: rest.join(' ') || undefined,
        requestId: requestId ??= crypto.randomUUID()
      }
    })
    if (result.delivery === 'unavailable') {
      notify(result.message, 'error')
      return
    }
    emit('invited')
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
    :submit="pending ? 'Отправка…' : 'Отправить приглашение'"
    :submit-allowed="can('users.invite') && canGrant('client') && !pending"
    :submit-tip="TIP_SYSTEM"
    manual
    @submit="submit"
  >
    <dl>
      <dt class="text-sm text-zinc-600">Клиент</dt>
      <dd class="mt-1 break-words text-sm font-medium text-ink">{{ clientName }}</dd>
    </dl>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <UiField label="Email контакта" for="client-invite-email" req>
        <UInput id="client-invite-email" v-model="form.email" type="email" required placeholder="name@company.ru" />
      </UiField>
      <UiField label="Имя контакта" for="client-invite-contact">
        <UInput id="client-invite-contact" v-model="form.contact" placeholder="Сергей Волков" />
      </UiField>
    </div>
  </UiSheet>
</template>
