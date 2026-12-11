<script setup lang="ts">
definePageMeta({ roles: ['contractor'] })
useHead({ title: 'Назначенные задачи — SEO Control' })
const { data: tasks, pending, error, refresh } = useAsyncData('assigned-tasks', () =>
  crmFetch<{ id: string; title: string; lifecycleStatus: string; deadline: string | null }[]>('/api/tasks/assigned'), { server: false })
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
        <p class="font-medium">{{ task.title }}</p>
        <p class="text-sm text-zinc-500">{{ labels[task.lifecycleStatus] }}</p>
      </li>
    </ul>
  </PageRegistry>
</template>
