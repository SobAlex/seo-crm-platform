<script setup lang="ts">
import TaskDraftActivity from '~/components/task/DraftActivity.vue'
import { effectiveTaskStatus, globalTaskOptions, taskStatusLabel } from '~/types/tasks'
import { fmtH, mapApiCommentRow, renderSafeMessageHtml, type ApiCommentPayload, type CommentDraft } from '~/types/task'

definePageMeta({ roles: ['contractor'] })
useHead({ title: 'Назначенные задачи — SEO Control' })

interface AssignedTask {
  id: string
  title: string
  lifecycleStatus: string
  deadline: string | null
  reviewComment: string | null
}

interface TaskDetail extends AssignedTask {
  description: string | null
  descriptionFiles: { name: string; url: string }[]
  reviewComment: string | null
  canChangeStatus: boolean
  comments: (ApiCommentPayload & { remark: boolean; removed: boolean; requestId: string | null })[]
  timeLogs: { id: string; hours: number; loggedAt: string; createdAt: string; comment: string | null; requestId: string | null; commentId: string | null }[]
}

const { data: tasks, pending, error, refresh } = useAsyncData('assigned-tasks', () =>
  crmFetch<AssignedTask[]>('/api/tasks/assigned'), { server: false })
const selected = ref<string | null>(null)
const detail = ref<TaskDetail | null>(null)
const detailError = ref('')
const detailPending = ref(false)
const saving = ref(false)
const notify = useNotify()
const route = useRoute()
const draftActivity = ref<InstanceType<typeof TaskDraftActivity> | null>(null)
const composer = ref<{ clearDraft: () => void } | null>(null)
const discussion = ref<HTMLUListElement | null>(null)
const entries = computed(() => {
  const task = detail.value
  if (!task) return []
  const linked = new Set<string>()
  const comments = task.comments.map(row => {
    const time = task.timeLogs.filter(record => record.commentId === row.id ||
      (!record.commentId && row.requestId && record.requestId === row.requestId))
    time.forEach(record => linked.add(record.id))
    return { kind: 'comment' as const, row, time }
  })
  return [
    ...comments,
    ...task.timeLogs.filter(row => !linked.has(row.id)).map(row => ({ kind: 'time' as const, row }))
  ].sort((a, b) => a.row.createdAt.localeCompare(b.row.createdAt))
})
let requestId: string | undefined
let detailRequest = 0

watch(() => route.query.task, value => {
  if (typeof value === 'string' && value) void openTask(value)
}, { immediate: true })

async function openTask(id: string, showLatest = false) {
  const request = ++detailRequest
  selected.value = id
  const changedTask = detail.value?.id !== id
  if (changedTask) { detail.value = null; requestId = undefined }
  detailError.value = ''
  detailPending.value = true
  try {
    const task = await crmFetch<TaskDetail>('/api/tasks/assigned/' + encodeURIComponent(id))
    if (request === detailRequest) {
      detail.value = task
      await nextTick()
      if (showLatest && discussion.value) discussion.value.scrollTop = discussion.value.scrollHeight
      else if (route.hash.startsWith('#comment-')) document.getElementById(route.hash.slice(1))?.scrollIntoView({ block: 'center' })
    }
  } catch (error) {
    if (request === detailRequest) detailError.value = apiErrorMessage(error)
  } finally {
    if (request === detailRequest) detailPending.value = false
  }
}

async function transition(status: string) {
  const id = selected.value
  if (!id || saving.value) return
  saving.value = true
  try {
    await crmFetch('/api/tasks/' + encodeURIComponent(id) + '/status', { method: 'PATCH', body: { status } })
    await refresh()
    if (selected.value === id) await openTask(id)
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    saving.value = false
  }
}

async function discuss(draft: CommentDraft) {
  const id = selected.value
  if (!id || saving.value) return
  saving.value = true
  try {
    requestId ||= crypto.randomUUID()
    await crmFetch('/api/tasks/' + encodeURIComponent(id) + '/comments', {
      method: 'POST',
      body: {
        text: draft.html, attachments: draft.files, audience: 'participants', requestId, ...draftActivity.value?.payload()
      }
    })
    requestId = undefined
    composer.value?.clearDraft()
    draftActivity.value?.clear()
    if (selected.value === id) await openTask(id, true)
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    saving.value = false
  }
}

const statusOptions = computed(() => [
  ...(detail.value?.lifecycleStatus === 'WAITING_CLIENT' ? [{ value: 'WAITING_CLIENT', label: 'Ждёт клиента', disabled: true }] : []),
  ...globalTaskOptions.filter(option => option.value !== 'DONE')
])
</script>

<template>
  <PageRegistry title="Назначенные задачи">
    <details class="mb-4 rounded-2xl bg-white p-4 shadow-card">
      <summary class="cursor-pointer font-semibold">Мой рабочий обзор</summary>
      <WorkDashboard class="mt-4" external />
    </details>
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
        <p class="text-sm text-zinc-500">{{ taskStatusLabel(effectiveTaskStatus(task.lifecycleStatus, task.reviewComment)) }}</p>
      </li>
    </ul>
    <p v-if="detailPending && !detail" role="status" class="text-sm text-zinc-500">Загружаем задачу…</p>
    <p v-else-if="detailError" role="alert" class="text-sm text-red-700">{{ detailError }}</p>
    <section v-else-if="detail && !error" class="rounded-2xl bg-white shadow-card p-5 space-y-3">
      <h2 class="font-semibold">{{ detail.title }}</h2>
      <USelect v-if="detail.canChangeStatus" :model-value="effectiveTaskStatus(detail.lifecycleStatus, detail.reviewComment)" :options="statusOptions"
        :disabled="saving" aria-label="Общий статус задачи" @update:model-value="transition" />
      <p v-else class="text-sm text-zinc-600">{{ taskStatusLabel(effectiveTaskStatus(detail.lifecycleStatus, detail.reviewComment)) }}</p>
      <p v-if="detail.deadline" class="text-sm text-zinc-600">Срок {{ fmtDate(detail.deadline) }}</p>
      <p v-if="detail.description" class="whitespace-pre-wrap break-words text-sm">{{ detail.description }}</p>
      <div v-if="detail.descriptionFiles.length" class="flex flex-wrap gap-2"><CommonFileChip v-for="file in detail.descriptionFiles" :key="file.url" :file="file" /></div>
      <p v-if="detail.reviewComment" class="rounded-xl bg-amber-50 p-3 text-sm"><span v-html="renderSafeMessageHtml(detail.reviewComment)" /></p>
      <h3 class="font-medium">Обсуждение и ход работ</h3>
      <ul v-if="entries.length" ref="discussion" aria-label="История обсуждения" class="max-h-96 overflow-y-auto overscroll-contain space-y-2 text-sm">
        <template v-for="entry in entries" :key="entry.kind + entry.row.id">
          <CommonFeedMessage v-if="entry.kind === 'comment'" :c="{ ...mapApiCommentRow(entry.row), remark: entry.row.remark }" discussion>
            <template #actions>
              <UDropdown v-if="!entry.row.removed" :items="[[{ label: 'Добавить время к комментарию', click: () => draftActivity?.openTime(undefined, false, entry.row.id) }]]">
                <UButton size="xs" color="gray" variant="ghost" icon="i-heroicons-ellipsis-horizontal" aria-label="Действия комментария" />
              </UDropdown>
            </template>
            <template #details>
              <div v-for="record in entry.time" :key="record.id" class="mt-2 rounded-lg bg-zinc-50 px-3 py-2">
                <span class="font-medium">Время · {{ fmtH(record.hours) }}</span>
                <span class="ml-2 text-zinc-600">{{ fmtDate(record.loggedAt) }}</span>
                <p v-if="record.comment" class="whitespace-pre-wrap break-words">{{ record.comment }}</p>
              </div>
            </template>
          </CommonFeedMessage>
          <li v-else class="py-2">
            <span class="font-medium">Время · {{ fmtH(entry.row.hours) }}</span>
            <span class="ml-2 text-zinc-600">{{ fmtDate(entry.row.loggedAt) }}</span>
            <p v-if="entry.row.comment" class="mt-1 whitespace-pre-wrap break-words">{{ entry.row.comment }}</p>
          </li>
        </template>
      </ul>
      <CommonRichComposer ref="composer" :can-write="!saving" retain-draft @send="discuss">
        <template #actions><UButton color="white" size="xs" icon="i-heroicons-clock" @click="draftActivity?.addTime()">Время</UButton></template>
      </CommonRichComposer>
      <TaskDraftActivity ref="draftActivity" :task-id="detail.id" :busy="saving" @changed="openTask(detail.id)" @cancel="composer?.clearDraft(); requestId = undefined" />
    </section>
  </PageRegistry>
</template>
