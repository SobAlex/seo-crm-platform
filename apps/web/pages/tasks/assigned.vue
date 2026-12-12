<script setup lang="ts">
definePageMeta({ roles: ['contractor'] })
useHead({ title: 'Назначенные задачи — SEO Control' })

interface AssignedTask {
  id: string
  title: string
  lifecycleStatus: string
  deadline: string | null
}

interface TaskDetail extends AssignedTask {
  description: string | null
  timeLogs: { id: string; hours: number; loggedAt: string; comment: string | null }[]
}

const { data: tasks, pending, error, refresh } = useAsyncData('assigned-tasks', () =>
  crmFetch<AssignedTask[]>('/api/tasks/assigned'), { server: false })
const selected = ref<string | null>(null)
const detail = ref<TaskDetail | null>(null)
const detailError = ref('')
const detailPending = ref(false)
let detailRequest = 0

async function openTask(id: string) {
  const request = ++detailRequest
  selected.value = id
  detail.value = null
  detailError.value = ''
  detailPending.value = true
  try {
    const task = await crmFetch<TaskDetail>('/api/tasks/assigned/' + encodeURIComponent(id))
    if (request === detailRequest) detail.value = task
  } catch (error) {
    if (request === detailRequest) detailError.value = apiErrorMessage(error)
  } finally {
    if (request === detailRequest) detailPending.value = false
  }
}

const labels: Record<string, string> = {
  PLANNED: 'Запланирована', IN_PROGRESS: 'В работе', ON_REVIEW: 'На проверке',
  WAITING_CLIENT: 'Ожидает клиента', DONE: 'Готова'
}
</script>

<template>
  <PageRegistry title="Назначенные задачи">
    <p v-if="pending" role="status" class="text-sm text-zinc-500">Загружаем задачи…</p>
    <div v-else-if="error" class="space-y-2">
      <p role="alert" class="text-sm text-red-700">Не удалось загрузить задачи.</p>
      <UButton color="white" @click="refresh()">Повторить</UButton>
    </div>
    <p v-else-if="!tasks?.length" class="text-sm text-zinc-500">Вам пока не назначены задачи.</p>
    <ul v-else class="divide-y divide-zinc-100 rounded-2xl bg-white shadow-card px-5">
      <li v-for="task in tasks" :key="task.id" class="py-4 flex flex-wrap justify-between gap-2">
        <UButton color="white" variant="link" :aria-pressed="selected === task.id" @click="openTask(task.id)">
          {{ task.title }}
        </UButton>
        <p class="text-sm text-zinc-500">{{ labels[task.lifecycleStatus] }}</p>
      </li>
    </ul>
    <p v-if="detailPending" role="status" class="text-sm text-zinc-500">Загружаем задачу…</p>
    <p v-else-if="detailError" role="alert" class="text-sm text-red-700">{{ detailError }}</p>
    <section v-else-if="detail && !error" class="rounded-2xl bg-white shadow-card p-5 space-y-3">
      <h2 class="font-semibold">{{ detail.title }}</h2>
      <p v-if="detail.deadline" class="text-sm text-zinc-600">Срок {{ fmtDate(detail.deadline) }}</p>
      <p v-if="detail.description" class="whitespace-pre-wrap break-words text-sm">{{ detail.description }}</p>
      <template v-if="detail.timeLogs.length">
        <h3 class="font-medium">Мои трудозатраты</h3>
        <ul class="divide-y divide-zinc-100 text-sm">
          <li v-for="entry in detail.timeLogs" :key="entry.id" class="py-2">
            <span class="font-medium">{{ entry.hours }} ч</span>
            <span class="ml-2 text-zinc-600">{{ fmtDate(entry.loggedAt) }}</span>
            <p v-if="entry.comment" class="mt-1 whitespace-pre-wrap break-words">{{ entry.comment }}</p>
          </li>
        </ul>
      </template>
    </section>
  </PageRegistry>
</template>
