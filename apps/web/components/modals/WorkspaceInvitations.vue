<script setup lang="ts">
const open = defineModel<boolean>({ required: true })
const props = defineProps<{ version: number }>()
const { confirm } = useConfirm()
const notify = useNotify()
interface Invitation { id: string; email: string; role: string; status: 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED' }
const rows = ref<Invitation[]>([])
const loading = ref(false)
const saving = ref('')
const error = ref('')
const states = { PENDING: 'Ожидает принятия', ACCEPTED: 'Принято', EXPIRED: 'Истекло', REVOKED: 'Отозвано' }

async function load() {
  if (!open.value || loading.value) return
  loading.value = true
  error.value = ''
  try { rows.value = await crmFetch<Invitation[]>('/api/invites') } catch (err) {
    error.value = apiErrorMessage(err)
  } finally { loading.value = false }
}

watch([open, () => props.version], load)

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
          </div>
          <UButton v-if="row.status === 'PENDING'" color="white" size="xs" :loading="saving === row.id" :disabled="!!saving" @click="revoke(row)">Отозвать</UButton>
        </li>
      </ul>
      <UButton color="white" @click="open = false">Закрыть</UButton>
    </div>
  </UModal>
</template>
