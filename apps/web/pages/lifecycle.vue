<script setup lang="ts">
import type { Action } from '@crm/access'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'seo_specialist', 'account_manager'] })
useHead({ title: 'Архив и корзина — SEO Control' })
const { can, role } = useRole()
const { confirm } = useConfirm()
const notify = useNotify()
const types: { value: string; label: string; permission: Action }[] = [
  { value: 'project', label: 'Проекты', permission: 'project.archive' },
  { value: 'client', label: 'Клиенты', permission: 'client.manage' },
  { value: 'task', label: 'Задачи', permission: 'task.delete' },
  { value: 'roadmap', label: 'Дорожные карты', permission: 'project.update' },
  { value: 'stage', label: 'Этапы', permission: 'project.update' },
  { value: 'work', label: 'Работы', permission: 'project.update' },
  { value: 'plan', label: 'Месячные планы', permission: 'project.update' },
  { value: 'report', label: 'Отчёты', permission: 'report.draft' },
  { value: 'brief', label: 'Брифы', permission: 'client.manage' }
]
const allowed = computed(() => types.filter(type => can(type.permission)))
const kind = ref(allowed.value[0]?.value ?? 'task')
const state = ref<'archive' | 'trash'>('archive')
const tabs = [{ value: 'archive', label: 'Архив' }, { value: 'trash', label: 'Корзина' }]
interface RecordRow { id: string; name: string; archivedAt: string | null; trashedAt: string | null; restoreUntil: string | null }
const { data, pending, error, refresh } = useAsyncData('record-lifecycle', () =>
  crmFetch<RecordRow[]>('/api/lifecycle', { query: { kind: kind.value, state: state.value } }), { watch: [kind, state] })
const running = ref('')

async function change(record: RecordRow, operation: 'restore' | 'purge') {
  if (running.value) return
  if (operation === 'purge' && !await confirm({ title: 'Удалить объект окончательно?',
    text: 'Окончательно удалённый объект нельзя восстановить.', ok: 'Удалить окончательно', toast: false })) return
  running.value = record.id
  try {
    await crmFetch(`/api/lifecycle/${encodeURIComponent(record.id)}`, { method: 'POST',
      body: { kind: kind.value, operation, ...(operation === 'purge' && { confirmation: 'DELETE' }) } })
    await refresh()
    notify(operation === 'restore' ? 'Объект восстановлен' : 'Объект удалён', 'success')
  } catch (exception) { notify(apiErrorMessage(exception), 'error') }
  finally { running.value = '' }
}
</script>

<template>
  <PageRegistry title="Архив и корзина">
    <template #focus><UiSegmented v-model="state" :options="tabs" aria-label="Состояние объектов" /></template>
    <div class="space-y-4">
      <UiField label="Тип объектов"><USelect v-model="kind" :options="allowed" class="max-w-xs" /></UiField>
      <p v-if="state === 'trash'" class="text-sm text-zinc-600">Из корзины можно восстановить объект в течение 30 дней.</p>
      <p v-if="pending" role="status" class="text-sm text-zinc-500">Загрузка…</p>
      <p v-else-if="error" role="alert" class="text-sm text-red-700">{{ apiErrorMessage(error) }}</p>
      <p v-else-if="!data?.length" class="text-sm text-zinc-500">Здесь пока нет объектов этого типа.</p>
      <ul v-else class="divide-y divide-zinc-100 rounded-2xl bg-white shadow-card">
        <li v-for="record in data" :key="record.id" class="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h2 class="font-medium break-words">{{ record.name }}</h2>
            <p v-if="record.restoreUntil" class="text-xs text-zinc-500">Восстановить до {{ fmtDate(record.restoreUntil) }}</p>
            <p v-else-if="record.archivedAt" class="text-xs text-zinc-500">Архивирован {{ fmtDate(record.archivedAt) }}</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <UButton color="white" :disabled="Boolean(running)" @click="change(record, 'restore')">Восстановить</UButton>
            <UButton v-if="state === 'trash' && role === 'owner'" color="red" variant="ghost" :disabled="Boolean(running)" @click="change(record, 'purge')">Удалить окончательно</UButton>
          </div>
        </li>
      </ul>
    </div>
  </PageRegistry>
</template>
