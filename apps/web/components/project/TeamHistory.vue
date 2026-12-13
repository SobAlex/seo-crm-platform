<script setup lang="ts">
const props = defineProps<{ projectId: string; revision: number }>()
interface TeamEntry {
  id: string
  action: string
  createdAt: string
  actor: string | null
  member: string | null
  previousMember: string | null
  role: string | null
  previousRole: string | null
}
const actions: Record<string, string> = {
  'project.team.primary': 'Назначен ответственный',
  'project.team.added': 'Добавлено назначение',
  'project.team.changed': 'Изменена роль',
  'project.team.removed': 'Снято назначение'
}
const roles: Record<string, string> = { PM: 'Менеджер проекта', SEO_LEAD: 'Ответственный SEO', EXECUTOR: 'Исполнитель', GUEST: 'Гость' }
const open = ref(false)
const loading = ref(false)
const error = ref('')
const rows = ref<TeamEntry[]>([])
const before = ref<string | null>(null)
let generation = 0

async function load(older = false) {
  const current = ++generation
  loading.value = true
  error.value = ''
  try {
    const page = await crmFetch<{ items: TeamEntry[]; before: string | null }>(
      `/api/projects/${encodeURIComponent(props.projectId)}/members/history`,
      { query: { before: older ? before.value : undefined } }
    )
    if (current !== generation) return
    rows.value = older ? [...rows.value, ...page.items] : page.items
    before.value = page.before
  } catch (failure) { if (current === generation) error.value = apiErrorMessage(failure) }
  finally { if (current === generation) loading.value = false }
}
watch([open, () => props.projectId, () => props.revision], () => { if (open.value) void load() })
</script>

<template>
  <details class="mt-4 border-t border-zinc-100 pt-3" @toggle="open = ($event.target as HTMLDetailsElement).open">
    <summary class="cursor-pointer text-sm font-medium">История команды</summary>
    <p v-if="error" role="alert" class="mt-2 text-sm text-red-700">{{ error }} <UButton variant="link" size="xs" @click="load()">Повторить</UButton></p>
    <p v-else-if="loading && !rows.length" role="status" class="mt-2 text-sm text-zinc-600">Загружаем историю…</p>
    <p v-else-if="!rows.length" class="mt-2 text-sm text-zinc-600">Изменения пока не записаны.</p>
    <ul v-else class="mt-2 divide-y divide-zinc-100 text-sm">
      <li v-for="row in rows" :key="row.id" class="space-y-1 py-2">
        <p class="font-medium">{{ actions[row.action] }}</p>
        <p class="break-words">{{ [row.member, row.role && roles[row.role]].filter(Boolean).join(' · ') }}</p>
        <p v-if="row.previousMember || row.previousRole" class="break-words text-xs text-zinc-600">
          Ранее {{ [row.previousMember, row.previousRole && roles[row.previousRole]].filter(Boolean).join(' · ') }}
        </p>
        <p class="break-words text-xs text-zinc-600">{{ [fmtDate(row.createdAt), row.actor].filter(Boolean).join(' · ') }}</p>
      </li>
    </ul>
    <UButton v-if="before" color="white" size="xs" :loading="loading" @click="load(true)">Предыдущие записи</UButton>
  </details>
</template>
