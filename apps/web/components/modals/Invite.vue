<script setup lang="ts">
import { ROLE_INFO, type Role } from '@crm/access'

const props = defineProps<{ modelValue: boolean; prefillRole?: Role }>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  invited: [user: { email: string; name: string; role: Role }]
}>()
const { can, canGrant, roles } = useRole()
const notify = useNotify()
const open = computed({ get: () => props.modelValue, set: (value: boolean) => emit('update:modelValue', value) })
const roleOptions = computed(() => roles.filter(role => role !== 'client' && canGrant(role))
  .map(role => ({ value: role, label: ROLE_INFO[role].name })))
const form = reactive({ role: '' as Role | '', email: '', firstName: '', lastName: '' })
const pending = ref(false)
const error = ref('')
let requestId: string | undefined

watch(form, () => { requestId = undefined })

watch(open, (visible) => {
  if (!visible) return
  Object.assign(form, {
    role: roleOptions.value.find(option => option.value === props.prefillRole)?.value ?? roleOptions.value[0]?.value ?? '',
    email: '', firstName: '', lastName: ''
  })
  requestId = undefined
  error.value = ''
})

async function submit() {
  if (pending.value || !form.role) return
  pending.value = true
  error.value = ''
  try {
    const role = form.role
    const email = form.email.trim()
    const result = await crmFetch<{ delivery: string; message: string }>('/api/invites', {
      method: 'POST',
      body: { email, role, firstName: form.firstName, lastName: form.lastName, requestId: requestId ??= crypto.randomUUID() }
    })
    emit('invited', { email, role, name: [form.firstName, form.lastName].filter(Boolean).join(' ') })
    if (result.delivery !== 'unavailable') {
      notify(result.message, 'success')
      open.value = false
    } else error.value = result.message
  } catch (err) { error.value = apiErrorMessage(err) } finally { pending.value = false }
}
</script>

<template>
  <UiSheet v-model="open" title="Пригласить пользователя" submit="Отправить приглашение" :submit-allowed="can('users.invite') && !pending" manual @submit="submit">
    <UiField label="Роль" req><USelect v-model="form.role" :options="roleOptions" required /></UiField>
    <UiField label="Email" req><UInput v-model="form.email" type="email" required /></UiField>
    <div class="grid sm:grid-cols-2 gap-4">
      <UiField label="Имя"><UInput v-model="form.firstName" autocomplete="given-name" /></UiField>
      <UiField label="Фамилия"><UInput v-model="form.lastName" autocomplete="family-name" /></UiField>
    </div>
    <p v-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
  </UiSheet>
</template>
