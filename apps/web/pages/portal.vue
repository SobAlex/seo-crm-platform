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
  briefs: { id: string; status: 'SENT' | 'COMPLETED'; publicToken: string | null; createdAt: string; revision: number }[]
  documents: { id: string; title: string; url: string; createdAt: string }[]
}

const { data: portal, pending, error, refresh, clear } = useAsyncData('client-portal', () =>
  crmFetch<Portal>('/api/portal'))
type Metric = { plan: number | null; fact: number | null }
interface PublishedReport {
  id: string; projectId: string; title: string; monthLabel: string; version: number; summaryText: string | null; pdfAvailable: boolean
  clientResponse: 'APPROVED' | 'REJECTED' | null
  clientResponseComment: string | null
  project: { name: string }
  snapshot: { metrics: Partial<Record<'traffic' | 'leads' | 'top10', Metric>>; tasks: { title: string; reportNote: string | null }[] }
}
interface Approval {
  id: string; title: string; version: number; status: string; description: string | null
  dueDate: string | null; respondedAt: string | null; clientComment: string | null
  materials: { url: string; name: string }[]
}
const { data: publications, error: publicationsError, refresh: refreshPublications } = useAsyncData('portal-publications', () =>
  crmFetch<PublishedReport[]>('/api/portal/publications'))
const { data: approvals, error: approvalsError, refresh: refreshApprovals } = useAsyncData('portal-approvals', () =>
  crmFetch<Approval[]>('/api/portal/approvals'))
const comments = reactive<Record<string, string>>({})
const responding = ref('')
const notify = useNotify()
const profileUrl = useAuth().centralUrl('/profile')
const metricNames = { traffic: 'Трафик', leads: 'Лиды', top10: 'Запросы в топ-10, %' }
const projectProgress = computed(() => {
  const result = new Map<string, { month: string; works: number }>()
  for (const publication of publications.value ?? []) {
    if (result.has(publication.projectId)) continue
    result.set(publication.projectId, { month: publication.monthLabel, works: publication.snapshot.tasks.length })
  }
  return result
})
const approvalLabels: Record<string, string> = { PENDING: 'Ожидает ответа', APPROVED: 'Принято', REJECTED: 'Отклонено', REVOKED: 'Отозвано' }
function expired(dueDate: string | null) { return Boolean(dueDate && new Date(dueDate).getTime() <= Date.now()) }
function printMetric(value: number | null) { return value?.toLocaleString('ru-RU') ?? '—' }
async function respond(id: string, status: 'APPROVED' | 'REJECTED', kind: 'approvals' | 'publications' = 'approvals') {
  if (responding.value) return
  responding.value = id
  const reload = kind === 'publications' ? refreshPublications : refreshApprovals
  try {
    await crmFetch(`/api/portal/${kind}/${id}/respond`, { method: 'POST', body: { status, comment: comments[id] || undefined } })
    delete comments[id]
    await reload()
    notify('Ответ сохранён', 'success')
  } catch (error) {
    await reload()
    notify(apiErrorMessage(error), 'error')
  } finally {
    responding.value = ''
  }
}
const projectStatus: Record<Portal['projects'][number]['status'], string> = {
  ACTIVE: 'В работе',
  ON_HOLD: 'На паузе'
}

function refreshPortal() {
  clear()
  return Promise.all([refresh(), refreshApprovals(), refreshPublications()])
}
</script>

<template>
  <PageRegistry title="Портал клиента">
    <template #actions><UButton color="white" :to="profileUrl" external>Мой профиль</UButton></template>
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
              <div v-if="projectProgress.has(project.id)" class="flex flex-wrap gap-x-2">
                <dt class="text-zinc-500">Работ в последнем отчёте</dt>
                <dd>{{ projectProgress.get(project.id)?.works }} · {{ projectProgress.get(project.id)?.month }}</dd>
              </div>
              <div v-if="project.startDate" class="flex flex-wrap gap-x-2">
                <dt class="text-zinc-500">Начало работ</dt><dd>{{ fmtDate(project.startDate) }}</dd>
              </div>
            </dl>
          </li>
        </ul>
      </section>
      <section v-if="approvals?.length || approvalsError" class="space-y-3">
        <h2 class="font-semibold">Согласования</h2>
        <p v-if="approvalsError" role="alert" class="text-sm text-red-700">Не удалось загрузить согласования.</p>
        <article v-for="approval in approvals" :key="approval.id" class="rounded-2xl bg-white shadow-card p-5 space-y-3">
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="font-medium">{{ approval.title }}</h3>
            <SharedStatusBadge :label="approval.status === 'PENDING' && expired(approval.dueDate) ? 'Срок истёк' : approvalLabels[approval.status]" />
          </div>
          <p class="text-xs text-zinc-500">Версия {{ approval.version }}<template v-if="approval.dueDate"> · срок {{ fmtDate(approval.dueDate) }}</template></p>
          <p v-if="approval.description" class="text-sm whitespace-pre-wrap break-words">{{ approval.description }}</p>
          <ul v-if="approval.materials.length" class="space-y-1">
            <li v-for="file in approval.materials" :key="file.url"><a :href="file.url" class="text-sm text-blue-700 underline break-all">{{ file.name }}</a></li>
          </ul>
          <div v-if="approval.status === 'PENDING' && !expired(approval.dueDate)" class="space-y-2">
            <UiField label="Комментарий"><UTextarea v-model="comments[approval.id]" :rows="2" maxlength="4000" /></UiField>
            <div class="flex flex-wrap gap-2">
              <UButton :disabled="!!responding" @click="respond(approval.id, 'APPROVED')">Принять</UButton>
              <UButton color="white" :disabled="!!responding" @click="respond(approval.id, 'REJECTED')">Отклонить</UButton>
            </div>
          </div>
          <p v-else-if="approval.respondedAt" class="text-sm text-zinc-600">Ответ от {{ fmtDate(approval.respondedAt) }}<template v-if="approval.clientComment"> · {{ approval.clientComment }}</template></p>
        </article>
      </section>
      <section v-if="publications?.length || publicationsError" class="space-y-3">
        <h2 class="font-semibold">Опубликованные отчёты</h2>
        <p v-if="publicationsError" role="alert" class="text-sm text-red-700">Не удалось загрузить отчёты.</p>
        <details v-for="publication in publications" :key="publication.id" class="rounded-2xl bg-white shadow-card p-5 space-y-3">
          <summary class="cursor-pointer font-medium">{{ publication.title }} · {{ publication.project.name }} · версия {{ publication.version }}</summary>
          <p v-if="publication.summaryText" class="text-sm whitespace-pre-wrap break-words">{{ publication.summaryText }}</p>
          <dl class="grid gap-2 sm:grid-cols-3 text-sm">
            <template v-for="(name, key) in metricNames" :key="key">
              <div v-if="publication.snapshot.metrics[key]">
                <dt>{{ name }}</dt>
                <dd class="text-zinc-600">Факт {{ printMetric(publication.snapshot.metrics[key]!.fact) }} · план {{ printMetric(publication.snapshot.metrics[key]!.plan) }}</dd>
              </div>
            </template>
          </dl>
          <UButton v-if="publication.pdfAvailable" color="white" :to="`/api/portal/publications/${publication.id}/pdf`" external>Скачать PDF</UButton>
          <div v-if="publication.clientResponse" class="space-y-1 text-sm">
            <p class="font-medium">{{ approvalLabels[publication.clientResponse] }}</p>
            <p v-if="publication.clientResponseComment" class="whitespace-pre-wrap break-words">{{ publication.clientResponseComment }}</p>
          </div>
          <div v-else class="space-y-2">
            <UiField label="Комментарий к отчёту"><UTextarea v-model="comments[publication.id]" maxlength="4000" /></UiField>
            <div class="flex flex-wrap gap-2">
              <UButton :disabled="Boolean(responding)" @click="respond(publication.id, 'APPROVED', 'publications')">Согласовать отчёт</UButton>
              <UButton color="white" :disabled="Boolean(responding) || !comments[publication.id]?.trim()"
                @click="respond(publication.id, 'REJECTED', 'publications')">Отклонить отчёт</UButton>
            </div>
          </div>
        </details>
      </section>
      <section v-if="portal.briefs.length" class="space-y-3">
        <h2 class="font-semibold">Брифы</h2>
        <ul class="divide-y divide-zinc-100 rounded-2xl bg-white shadow-card px-5">
          <li v-for="brief in portal.briefs" :key="brief.id" class="py-4 flex flex-wrap justify-between items-center gap-3">
            <div>
              <p class="font-medium">{{ brief.status === 'COMPLETED' ? 'Заполненная анкета' : 'Анкета для заполнения' }}</p>
              <p class="text-sm text-zinc-500">Редакция {{ brief.revision }} · {{ fmtDate(brief.createdAt) }}</p>
            </div>
            <UButton v-if="brief.publicToken" color="white" :to="{ path: `/brief-form/${brief.publicToken}`, query: { from: 'portal' } }">Открыть</UButton>
            <span v-else class="text-xs text-zinc-500">Ссылка недоступна</span>
          </li>
        </ul>
      </section>
      <section v-if="portal.documents.length" class="space-y-3">
        <h2 class="font-semibold">Документы</h2>
        <ul class="divide-y divide-zinc-100 rounded-2xl bg-white shadow-card px-5">
          <li v-for="doc in portal.documents" :key="doc.id" class="py-4">
            <a :href="doc.url" class="text-sm text-blue-700 underline break-words">{{ doc.title }}</a>
          </li>
        </ul>
      </section>
    </template>
  </PageRegistry>
</template>
