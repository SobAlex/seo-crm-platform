<script setup lang="ts">
definePageMeta({ roles: ['client'] })
useHead({ title: 'Портал клиента — SEO Control' })

interface Portal {
  clientName: string
  projects: {
    id: string
    name: string
    domain: string | null
    status: 'ACTIVE' | 'ON_HOLD'
    startDate: string | null
    managerName: string | null
  }[]
  briefs: { id: string; status: 'SENT' | 'COMPLETED'; publicToken: string; createdAt: string }[]
}

const { data: portal, pending, error, refresh, clear } = useAsyncData('client-portal', () =>
  crmFetch<Portal>('/api/portal'))
const projectStatus: Record<Portal['projects'][number]['status'], string> = {
  ACTIVE: 'В работе',
  ON_HOLD: 'На паузе'
}

function refreshPortal() {
  clear()
  return refresh()
}
</script>

<template>
  <PageRegistry title="Портал клиента">
    <p v-if="pending" role="status" class="text-sm text-zinc-500">Загружаем проекты и анкеты…</p>
    <div v-else-if="error" class="space-y-3">
      <p role="alert" class="text-sm text-red-700">{{ apiErrorMessage(error) }}</p>
      <UButton color="white" @click="refreshPortal">Повторить</UButton>
    </div>
    <template v-else-if="portal">
      <p class="text-sm font-medium text-zinc-700">{{ portal.clientName }}</p>
      <section class="space-y-3">
        <h2 class="font-semibold">Проекты</h2>
        <p v-if="!portal.projects.length" class="text-sm text-zinc-500">У вас пока нет проектов.</p>
        <ul v-else class="grid gap-4 sm:grid-cols-2">
          <li v-for="project in portal.projects" :key="project.id" class="rounded-2xl bg-white shadow-card p-5 space-y-3">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <h3 class="font-medium break-words">{{ project.name }}</h3>
              <SharedStatusBadge :label="projectStatus[project.status]" />
            </div>
            <p v-if="project.domain" class="text-sm text-zinc-600 break-all">{{ project.domain }}</p>
            <dl class="text-sm space-y-1">
              <div v-if="project.managerName" class="flex flex-wrap gap-x-2">
                <dt class="text-zinc-500">Менеджер</dt><dd>{{ project.managerName }}</dd>
              </div>
              <div v-if="project.startDate" class="flex flex-wrap gap-x-2">
                <dt class="text-zinc-500">Начало работ</dt><dd>{{ fmtDate(project.startDate) }}</dd>
              </div>
            </dl>
          </li>
        </ul>
      </section>
      <section v-if="portal.briefs.length" class="space-y-3">
        <h2 class="font-semibold">Брифы</h2>
        <ul class="divide-y divide-zinc-100 rounded-2xl bg-white shadow-card px-5">
          <li v-for="brief in portal.briefs" :key="brief.id" class="py-4 flex flex-wrap justify-between items-center gap-3">
            <div>
              <p class="font-medium">{{ brief.status === 'COMPLETED' ? 'Заполненная анкета' : 'Анкета для заполнения' }}</p>
              <p class="text-sm text-zinc-500">{{ fmtDate(brief.createdAt) }}</p>
            </div>
            <UButton color="white" :to="`/brief-form/${brief.publicToken}`">Открыть</UButton>
          </li>
        </ul>
      </section>
    </template>
  </PageRegistry>
</template>
