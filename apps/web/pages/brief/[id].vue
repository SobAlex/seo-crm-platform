<script setup lang="ts">
// Страница просмотра ответов клиента на бриф в режиме Read-Only.
definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist', 'client'] })
useHead({ title: 'Ответы на бриф — SEO Control' })

type BriefFieldType = 'TEXT' | 'CHECKBOX' | 'RADIO'

interface BriefQuestionAnswer {
  id: string
  question: string
  description: string
  fieldType: BriefFieldType
  options: string[]
  isRequired: boolean
  textAnswer: string
  selectedOptions: string[]
}

interface BriefDetailPayload {
  id: string
  publicToken: string | null
  status: 'DRAFT' | 'SENT' | 'COMPLETED' | 'CLOSED'
  revision: number
  revisions: { id: string; revision: number; status: string; createdAt: string; completedAt: string | null }[]
  deliveries: { id: string; status: string; recipient: string; queuedAt: string; failureCode: string | null }[]
  createdAt: string
  completedAt: string | null
  title: string
  companyName: string
  client: {
    id: string
    name: string
    contactPerson: string
    email: string
    projects: { id: string; name: string; site: string }[]
  }
  questions: BriefQuestionAnswer[]
}

const route = useRoute()
const { role, can } = useRole()
const notify = useNotify()

const brief = ref<BriefDetailPayload | null>(null)
const loading = ref(true)

async function loadBrief() {
  loading.value = true
  try {
    brief.value = await crmFetch<BriefDetailPayload>(`/api/briefs/${encodeURIComponent(String(route.params.id || ''))}`, {
      credentials: 'include'
    })
  } catch (error) {
    brief.value = null
    notify(apiErrorMessage(error), 'error')
  } finally {
    loading.value = false
  }
}

onMounted(loadBrief)
watch(() => route.params.id, loadBrief)
const labels: Record<string, string> = { DRAFT: 'Черновик', SENT: 'Выдан', COMPLETED: 'Заполнен', CLOSED: 'Закрыт',
  QUEUED: 'В очереди', SENDING: 'Отправляется', ACCEPTED: 'Принято SMTP', FAILED: 'Ошибка', DELIVERED: 'Доставлено' }

const back = computed(() => {
  if (role.value === 'client') return { to: '/portal', label: 'Мой проект' }
  if (brief.value?.client?.id) return { to: `/clients/${brief.value.client.id}`, label: brief.value.client.name }
  return { to: '/clients', label: 'Клиенты' }
})

const completedLabel = computed(() => {
  if (!brief.value?.completedAt) return 'Не заполнен'
  return new Date(brief.value.completedAt).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
})

const CHECK = 'M5 13l4 4L19 7'

function print() {
  window.print()
}
</script>

<template>
  <PageForm title="Ответы на бриф" :back="back">
    <template #actions>
      <SharedLifecycleActions v-if="brief && can('client.manage')" kind="brief" :record-id="brief.id" :trash="brief.status === 'DRAFT'" @changed="navigateTo(back.to)" />
      <UButton color="white" class="rounded-full text-zinc-700" @click="print">Печать / Экспорт PDF</UButton>
    </template>

    <div v-if="loading" class="bg-white rounded-2xl shadow-card p-6 text-sm text-zinc-500">
      Загрузка ответов на бриф…
    </div>

    <div v-else-if="!brief" class="bg-white rounded-2xl shadow-card p-6 text-sm text-zinc-500">
      Бриф не найден.
    </div>

    <template v-else>
      <div class="bg-white rounded-2xl shadow-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <p class="text-zinc-600 min-w-0">
          <span class="text-zinc-900 font-medium">Клиент:</span> {{ brief.client.name }}
          <template v-if="brief.client.contactPerson">
            <span class="text-zinc-300 mx-1.5">·</span>
            <span class="text-zinc-900 font-medium">Контакт:</span> {{ brief.client.contactPerson }}
            <template v-if="brief.client.email"> ({{ brief.client.email }})</template>
          </template>
        </p>
        <div class="flex items-center gap-2 shrink-0">
          <SharedStatusBadge
            :label="brief.status === 'COMPLETED' ? `Заполнен ${completedLabel}` : labels[brief.status]"
            :tone="brief.status === 'COMPLETED' ? 'emerald' : 'amber'"
          />
        </div>
      </div>

      <section class="bg-white rounded-2xl shadow-card p-4 sm:p-5 space-y-2">
        <h2 class="text-sm font-semibold">Редакции анкеты</h2>
        <ul class="space-y-1 text-sm">
          <li v-for="row in brief.revisions" :key="row.id">
            <NuxtLink :to="`/brief/${row.id}`" class="text-blue-700 underline">Редакция {{ row.revision }} · {{ fmtDate(row.createdAt) }}</NuxtLink>
            <span> · {{ labels[row.status] }}</span>
          </li>
        </ul>
        <h2 v-if="brief.deliveries.length" class="text-sm font-semibold">Доставка текущей редакции</h2>
        <ul v-if="brief.deliveries.length" class="space-y-1 text-sm">
          <li v-for="row in brief.deliveries" :key="row.id" class="break-words">
            {{ fmtDate(row.queuedAt) }} · {{ row.recipient }} · {{ labels[row.status] }}<template v-if="row.failureCode"> · {{ row.failureCode }}</template>
          </li>
        </ul>
      </section>

      <section v-for="(q, index) in brief.questions" :key="q.id" class="bg-white rounded-2xl shadow-card p-5 sm:p-6 space-y-3">
        <div>
          <h2 class="text-sm font-semibold tracking-tight text-ink">
            {{ index + 1 }}. {{ q.question }}
          </h2>
          <p v-if="q.description" class="text-xs text-zinc-500 mt-1">{{ q.description }}</p>
        </div>

        <template v-if="q.fieldType === 'TEXT'">
          <div v-if="q.textAnswer" class="p-4 rounded-xl bg-zinc-50 border border-zinc-100 text-sm text-zinc-800 leading-relaxed whitespace-pre-line">
            {{ q.textAnswer }}
          </div>
          <p v-else class="text-sm text-zinc-400">Ответ не заполнен</p>
        </template>

        <template v-else>
          <div v-if="q.selectedOptions.length" class="flex flex-wrap gap-2">
            <span
              v-for="opt in q.selectedOptions"
              :key="opt"
              class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 text-sm font-medium"
            >
              <svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" :d="CHECK" />
              </svg>
              {{ opt }}
            </span>
          </div>
          <p v-else class="text-sm text-zinc-400">Вариант не выбран</p>
        </template>
      </section>
    </template>
  </PageForm>
</template>
