<script setup lang="ts">
import { ROLE_INFO } from '@crm/access'

const open = defineModel<boolean>({ required: true })
defineProps<{ candidates: { value: string; label: string }[] }>()
const notify = useNotify()
const auth = useAuth()
const form = reactive({ userId: '', previousOwnerRole: '', currentPassword: '' })
const pending = ref(false)
const error = ref('')
const roles = (['seo_head', 'mgr_head', 'seo_specialist', 'account_manager'] as const)
  .map(role => ({ value: role, label: ROLE_INFO[role].name }))

watch(open, () => {
  if (!open.value) Object.assign(form, { userId: '', previousOwnerRole: '', currentPassword: '' })
  error.value = ''
})

async function submit() {
  if (pending.value || !form.userId || !form.previousOwnerRole) return
  pending.value = true
  error.value = ''
  try {
    await crmFetch('/api/members/transfer-ownership', { method: 'POST', body: form })
    open.value = false
    notify('Полномочия владельца переданы', 'success')
    await navigateTo(auth.centralUrl('/workspaces'), { external: true })
  } catch (err) { error.value = apiErrorMessage(err) } finally { pending.value = false }
}
</script>

<template>
  <UModal v-model="open">
    <form class="p-6 space-y-4" @submit.prevent="submit">
      <h2 class="text-lg font-semibold">Передать полномочия владельца</h2>
      <UiField label="Новый владелец" for="owner-next"><USelect id="owner-next" v-model="form.userId" :options="candidates" placeholder="Выберите сотрудника" required /></UiField>
      <UiField label="Ваша роль после передачи" for="owner-role"><USelect id="owner-role" v-model="form.previousOwnerRole" :options="roles" placeholder="Выберите роль" required /></UiField>
      <UiField label="Ваш текущий пароль" for="owner-password"><UInput id="owner-password" v-model="form.currentPassword" type="password" autocomplete="current-password" required /></UiField>
      <p v-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
      <UButton type="submit" :loading="pending" :disabled="pending">Передать полномочия</UButton>
    </form>
  </UModal>
</template>
