<script setup lang="ts">
import type { ExpenseEntry } from '~/components/task/ExpenseEditor.vue'
import type { TimeEntry } from '~/components/task/TimeLedger.vue'
import { fmtCommentTime, fmtH, mapApiCommentRow, renderSafeMessageHtml, type ApiCommentPayload, type CommentDraft } from '~/types/task'
import { API_TO_STATUS, wasReturned, effectiveTaskStatus, globalTaskOptions, taskStatusLabel, expenseCategories, expenseSources, type TaskSubtaskSummary } from '~/types/tasks'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist'], key: route => route.path })
useHead({ title: 'Задача — SEO Control' })

interface Person { id: string; name: string; role: string }
interface Stage { id: string; title: string; items?: { id: string; title: string }[] }
interface TaskComment extends ApiCommentPayload {
  authorId: string | null
  requestId: string | null
  canEdit: boolean
  audience: 'internal' | 'participants'
  clientVisible: boolean
  remark: boolean
  removed: boolean
}
interface AuditEntry { id: string; entity: string; entityId: string | null; summary: string; createdAt: string }
interface HistoryEntry { id: string; newStatus: string; reason: string | null; commentId: string | null; createdAt: string; changedByName: string | null }
interface TaskDetail {
  id: string; title: string; description: string | null; descriptionFiles: { name: string; url: string }[]; projectId: string; projectName: string
  reporterId: string; reporterName: string; assigneeId: string | null; assigneeName: string
  collaboratorIds: string[]; watcherIds: string[]; participants: { userId: string; name: string; role: string }[]
  reporterNeedsReplacement: boolean; assigneeNeedsReplacement: boolean
  categoryId: string | null; categoryName: string | null; workflowStatusId: string | null; workflowStatusName: string | null
  deadline: string | null; roadmapStageId: string | null; roadmapItemId: string | null; planMonth: string | null; monthlyPlanId: string | null
  plannedHours: number; actualHours: number; lifecycleStatus: string; reviewComment: string | null; blockingApprovalId: string | null
  creatorId: string | null; parent: { id: string; title: string } | null
  changes: AuditEntry[]; subtasks: TaskSubtaskSummary[]; comments: TaskComment[]; statusHistory: HistoryEntry[]; reports: { id: string; month: string }[]
  capabilities: { edit: boolean; changeStatus: boolean; comment: boolean; duplicate: boolean; trash: boolean; manageParticipants: boolean; changeDeadline: boolean; attachPlan: boolean; workStep: boolean; review: boolean; accept: boolean; complete: boolean; submit: boolean; logTime: boolean }
}
interface BudgetFeed {
  canWrite: boolean; canCorrect: boolean; currency: string; taskEntries: ExpenseEntry[]
  taskExpenses: { ownOnly: boolean; total: Record<string, string> } | null
}

type FeedEntry = { kind: 'comment'; row: TaskComment } | { kind: 'time'; row: TimeEntry } |
  { kind: 'expense'; row: ExpenseEntry } | { kind: 'event'; row: HistoryEntry } | { kind: 'approval'; row: AuditEntry }

const route = useRoute()
const { can, user } = useRole()
const notify = useNotify()
const { confirm } = useConfirm()
const { highlightedCommentId, focusHashComment } = useCommentHighlight()
const id = String(route.params.id)
const api = '/api/tasks/' + encodeURIComponent(id)
const task = ref<TaskDetail | null>(null)
const loadError = ref('')
const discussionError = ref('')
const pending = ref(false)
const people = ref<Person[]>([])
const stages = ref<Stage[]>([])
const workflows = ref<{ id: string; name: string; statusItems?: { id: string; name: string }[] }[]>([])
const time = ref<TimeEntry[]>([])
const expenses = ref<BudgetFeed | null>(null)
const composer = ref<{ readDraft: (requireText?: boolean) => CommentDraft | null; clearDraft: () => void; focusEditor: () => void } | null>(null)
const timeEditor = ref<{ open: (entry?: TimeEntry, voided?: boolean, commentId?: string) => void } | null>(null)
const expenseEditor = ref<{ open: (entry?: ExpenseEntry, voided?: boolean, commentId?: string) => void } | null>(null)
const share = ref(false)
const editingComment = ref<TaskComment | null>(null)
let commentRequestId: string | undefined
const historyOpen = ref(false)
const attaching = ref(false)
let initialFields = ''
const fields = ref<{ attachments: { name: string; url: string }[]; title: string; description: string; estimate: string; deadline: string; categoryId: string; stage: string; item: string; planMonth: string } | null>(null)
const participants = ref<{ reporterId: string; assigneeId: string; collaboratorIds: string[]; watcherIds: string[] } | null>(null)
const currentStatus = computed(() => effectiveTaskStatus(task.value?.lifecycleStatus ?? 'PLANNED', task.value?.reviewComment))
const statusOptions = computed(() => [
  ...(currentStatus.value === 'WAITING_CLIENT' ? [{ value: 'WAITING_CLIENT', label: 'Ждёт клиента', disabled: true }] : []),
  ...globalTaskOptions.map(option => ({ ...option, disabled: option.value === 'DONE' && Boolean(task.value?.blockingApprovalId) }))
])
const latestRemark = computed(() => task.value?.statusHistory.find(row => row.commentId)?.commentId)
const cap = computed(() => task.value?.capabilities)
const reportAccess = computed(() => can('report.draft') && Boolean(cap.value?.comment))
const participantOptions = computed(() => people.value.filter(person => person.role !== 'client').map(person => ({ value: person.id, label: person.name })))
const staffOptions = computed(() => people.value.filter(person => !['client', 'contractor'].includes(person.role)).map(person => ({ value: person.id, label: person.name })))
const workSteps = computed(() => workflows.value.find(workflow => workflow.id === task.value?.categoryId)?.statusItems ?? [])
const roadmapStage = computed(() => stages.value.find(stage => stage.id === task.value?.roadmapStageId))
const roadmapItems = computed(() => stages.value.find(stage => stage.id === fields.value?.stage)?.items ?? [])
const editDescription = computed(() => renderSafeMessageHtml(task.value?.description ?? ''))
const completedSubtasks = computed(() => task.value?.subtasks.filter(sub => sub.status === 'DONE').length ?? 0)
const expenseTotal = computed(() => expenses.value?.taskExpenses && Object.values(expenses.value.taskExpenses.total).reduce((sum, amount) => sum + Number(amount), 0))
const money = (value: string | number) => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: expenses.value?.currency ?? 'RUB' }).format(Number(value))
const statusText = taskStatusLabel
const displayName = (userId: string) => people.value.find(person => person.id === userId)?.name ?? 'Сотрудник'
const selectedPeople = (ids: string[]) => ids.map(id => task.value?.participants.find(person => person.userId === id)?.name || displayName(id)).join(', ')
const chips = (role: string) => task.value?.participants.filter(person => person.role === role).map(person => person.name).join(', ') || '—'
const activityByComment = computed(() => {
  const comments = task.value?.comments ?? []
  return new Map(comments.map(comment => [comment.id, {
    time: time.value.filter(entry => entry.commentId === comment.id || (!entry.commentId && comment.requestId &&
      entry.requestId === comment.requestId && entry.userId === comment.authorId)),
    expenses: (expenses.value?.taskEntries ?? []).filter(entry => entry.commentId === comment.id)
  }]))
})
const discussion = ref<HTMLElement | null>(null)
async function scrollDiscussion() {
  await nextTick()
  if (discussion.value) discussion.value.scrollTop = discussion.value.scrollHeight
}
const feed = computed(() => {
  const comments = task.value?.comments ?? []
  const linkedTime = new Set([...activityByComment.value.values()].flatMap(group => group.time.map(entry => entry.id)))
  const linkedExpenses = new Set([...activityByComment.value.values()].flatMap(group => group.expenses.map(entry => entry.id)))
  const result: FeedEntry[] = [
    ...comments.map(row => ({ kind: 'comment' as const, row })),
    ...time.value.filter(row => !linkedTime.has(row.id)).map(row => ({ kind: 'time' as const, row })),
    ...(expenses.value?.taskEntries ?? []).filter(row => !linkedExpenses.has(row.id)).map(row => ({ kind: 'expense' as const, row })),
    ...(task.value?.statusHistory ?? []).filter(row => !row.commentId).map(row => ({ kind: 'event' as const, row })),
    ...(task.value?.changes ?? []).filter(row => row.entity === 'ClientApproval').map(row => ({ kind: 'approval' as const, row }))
  ]
  return result.sort((a, b) => a.row.createdAt.localeCompare(b.row.createdAt) || a.row.id.localeCompare(b.row.id))
})
const taskMenu = computed(() => {
  const t = task.value
  if (!t) return []
  const actions = []
  if (t.capabilities.duplicate) actions.push({ label: 'Дублировать', icon: 'i-heroicons-document-duplicate', click: duplicate })
  if (t.capabilities.trash) {
    actions.push({ label: 'В корзину', icon: 'i-heroicons-trash', click: trash })
  }
  return actions.length ? [actions] : []
})

async function loadTask() { task.value = await crmFetch<TaskDetail>(api) }

async function loadDiscussion() {
  const t = task.value
  if (!t) return
  discussionError.value = ''
  const results = await Promise.allSettled([
    can('time.view') ? crmFetch<TimeEntry[]>(`${api}/time`).then(rows => { time.value = rows }) : Promise.resolve(),
    can('finance.hours.view') ? crmFetch<BudgetFeed>(`/api/projects/${t.projectId}/budget`, { query: { taskId: t.id } }).then(result => { expenses.value = result }) : Promise.resolve()
  ])
  const failure = results.find(result => result.status === 'rejected')
  if (failure?.status === 'rejected') discussionError.value = apiErrorMessage(failure.reason)
}

onMounted(async () => {
  try {
    await loadTask()
    const projectId = task.value!.projectId
    await Promise.allSettled([
      crmFetch<Person[]>('/api/members').then(rows => { people.value = rows }),
      crmFetch<{ roadmapStages: Stage[] }>(`/api/projects/${projectId}`).then(project => { stages.value = project.roadmapStages ?? [] }),
      crmFetch<typeof workflows.value>('/api/templates/workflows').then(rows => { workflows.value = rows }),
      loadDiscussion()
    ])
    if (route.hash.startsWith('#comment-')) await focusHashComment()
    else await scrollDiscussion()
  } catch (error) { loadError.value = apiErrorMessage(error) }
  if (route.query.edit === '1') openFields()
  if (route.hash.startsWith('#approval-')) document.getElementById(route.hash.slice(1))?.scrollIntoView({ block: 'center' })
})
watch(() => route.hash, async hash => {
  if (!hash.startsWith('#comment-') || !task.value || task.value.comments.some(comment => `#comment-${comment.id}` === hash)) return
  try {
    await loadTask()
    await focusHashComment(hash)
  } catch (error) { notify(apiErrorMessage(error), 'error') }
})
watch(() => route.query.edit, value => { if (value === '1') openFields() })

async function perform(action: () => Promise<void>) {
  if (pending.value) return
  pending.value = true
  try { await action() } catch (error) { notify(apiErrorMessage(error), 'error') } finally { pending.value = false }
}

async function duplicate() {
  await perform(async () => {
    const copy = await crmFetch<{ id: string }>(`${api}/duplicate`, { method: 'POST', body: { requestId: crypto.randomUUID() } })
    await navigateTo(`/tasks/${copy.id}`)
  })
}
async function trash() {
  if (!await confirm({ title: 'Переместить задачу в корзину?', ok: 'В корзину' })) return
  await perform(async () => {
    await crmFetch(api, { method: 'DELETE' })
    await navigateTo('/tasks')
  })
}
function openFields() {
  const t = task.value
  if (!t?.capabilities.edit) return
  fields.value = { attachments: [...t.descriptionFiles], title: t.title, description: t.description ?? '', estimate: String(t.plannedHours), deadline: t.deadline?.slice(0, 10) ?? '',
    categoryId: t.categoryId ?? '', stage: t.roadmapStageId ?? '', item: t.roadmapItemId ?? '', planMonth: t.planMonth ?? '' }
  initialFields = JSON.stringify(fields.value)
}
async function saveFields() {
  if (!fields.value || !task.value || attaching.value) return
  const { title, description, attachments, estimate, deadline, categoryId, stage, item, planMonth } = fields.value
  const t = task.value
  await perform(async () => {
    await crmFetch(api, { method: 'PATCH', body: { title: title.trim(), description, descriptionFiles: attachments.map(file => file.url), estimatedHours: Number(estimate),
      ...(t.capabilities.changeDeadline && { deadline: deadline || null }),
      ...(t.capabilities.attachPlan && planMonth && { attachPlanMonth: planMonth }),
      ...(t.capabilities.manageParticipants && { categoryId }),
      ...((stage !== (t.roadmapStageId ?? '') || item !== (t.roadmapItemId ?? '')) && { roadmapStageId: stage || null, roadmapItemId: item || null })
    } })
    fields.value = null
    await loadTask()
  })
}
onBeforeRouteLeave(() => {
  if (fields.value && (pending.value || attaching.value)) return false
  if (fields.value && JSON.stringify(fields.value) !== initialFields) {
    return confirm({ title: 'Выйти без сохранения задачи?', ok: 'Выйти', toast: false })
  }
  return true
})

function openParticipants() {
  const t = task.value!
  participants.value = { reporterId: t.reporterId, assigneeId: t.assigneeId ?? '', collaboratorIds: [...t.collaboratorIds], watcherIds: [...t.watcherIds] }
}
async function saveParticipants() {
  if (!participants.value) return
  const { assigneeId, collaboratorIds, ...values } = participants.value
  await perform(async () => {
    await crmFetch(`${api}/participants`, { method: 'PATCH', body: { ...values, assigneeId: assigneeId || null, collaboratorIds: collaboratorIds.filter(person => person !== assigneeId) } })
    participants.value = null
    await loadTask()
  })
}
async function changeWorkStep(workflowStatusId: string) {
  await perform(async () => {
    await crmFetch(api, { method: 'PATCH', body: { workflowStatusId } })
    await loadTask()
  })
}

async function postComment(draft: CommentDraft) {
  await perform(async () => {
    commentRequestId ||= crypto.randomUUID()
    await crmFetch(`${api}/comments`, { method: 'POST', body: { text: draft.html, attachments: draft.files,
      requestId: commentRequestId, isInReport: draft.report, audience: share.value ? 'participants' : 'internal' } })
    commentRequestId = undefined
    composer.value?.clearDraft()
    await loadTask()
    await scrollDiscussion()
  })
}
async function move(status: string) {
  await perform(async () => {
    await crmFetch(`${api}/status`, { method: 'PATCH', body: { status } })
    await loadTask()
  })
}
async function editComment(draft: CommentDraft) {
  if (!editingComment.value) return
  const row = editingComment.value
  await perform(async () => {
    await crmFetch(`${api}/comments/${row.id}`, { method: 'PATCH', body: { text: draft.html, attachments: draft.files } })
    editingComment.value = null
    await loadTask()
  })
}
async function removeComment(row: TaskComment) {
  if (!await confirm({ title: 'Удалить комментарий?', ok: 'Удалить' })) return
  await perform(async () => { await crmFetch(`${api}/comments/${row.id}`, { method: 'DELETE' }); await loadTask() })
}
async function mark(row: TaskComment, isInReport: boolean, clientVisible?: boolean) {
  if (clientVisible && !await confirm({ title: 'Разрешить показать текст клиенту в отчёте?', ok: 'Разрешить' })) return
  await perform(async () => {
    await crmFetch(`${api}/comments/${row.id}/report`, { method: 'PATCH', body: { isInReport, clientVisible } })
    await loadTask()
  })
}
function commentActions(row: TaskComment) {
  const actions = []
  if (row.canEdit) actions.push({ label: 'Редактировать', click: () => { editingComment.value = row } }, { label: 'Удалить', click: () => removeComment(row) })
  if (reportAccess.value && row.isInReport && row.audience === 'participants' && !row.remark && can('comment.client.write')) {
    actions.push({ label: row.clientVisible ? 'Скрыть текст от клиента' : 'Разрешить текст для клиента', click: () => mark(row, true, !row.clientVisible) })
  }
  if (!row.removed && cap.value?.logTime) actions.push({ label: 'Добавить время к комментарию', click: () => timeEditor.value?.open(undefined, false, row.id) })
  if (!row.removed && expenses.value?.canWrite) actions.push({ label: 'Добавить расход к комментарию', click: () => expenseEditor.value?.open(undefined, false, row.id) })
  return actions.length ? [actions] : []
}
function timeActions(row: TimeEntry) {
  return [[{ label: 'Редактировать', click: () => timeEditor.value?.open(row) }, { label: 'Аннулировать', click: () => timeEditor.value?.open(row, true) }]]
}
function expenseActions(row: ExpenseEntry) {
  return [[{ label: 'Редактировать', click: () => expenseEditor.value?.open(row) }, { label: 'Аннулировать', click: () => expenseEditor.value?.open(row, true) }]]
}
async function refreshFinance() { await perform(async () => { await loadTask(); await loadDiscussion() }) }
</script>

<template>
  <PageSplit v-if="task" :back="{ to: '/tasks', label: 'Задачи' }" :crumbs="[{ label: task.projectName, to: `/projects/${task.projectId}` }]" class="pb-20">
    <template #title><span class="text-sm font-medium truncate">{{ task.title }}</span></template>
    <template #actions>
      <UButton v-if="cap?.edit" size="xs" color="white" icon="i-heroicons-pencil-square" @click="openFields">Редактировать</UButton>
      <UDropdown v-if="taskMenu.length" :items="taskMenu"><UButton color="white" size="xs" icon="i-heroicons-ellipsis-horizontal" aria-label="Действия задачи" /></UDropdown>
    </template>
    <template #top>
      <div class="space-y-2">
        <NuxtLink :to="`/projects/${task.projectId}`" class="text-xs text-accent hover:underline">{{ task.projectName }}</NuxtLink>
        <h1 class="text-2xl lg:text-3xl font-semibold tracking-tight break-words">{{ task.title }}</h1>
        <p v-if="task.deadline" class="text-sm text-zinc-600">Срок {{ fmtDate(task.deadline) }}</p>
      </div>
    </template>

    <section class="rounded-2xl bg-white shadow-card p-5 sm:p-6 space-y-4">
      <h2 class="text-sm font-semibold">Описание задачи</h2>
      <div v-if="editDescription" class="text-sm text-zinc-800 break-words" :class="RICH" v-html="editDescription" />
      <p v-else class="text-sm text-zinc-500">Описание пока не добавлено.</p>
      <div v-if="task.descriptionFiles.length" class="flex flex-wrap gap-2"><CommonFileChip v-for="file in task.descriptionFiles" :key="file.url" :file="file" /></div>
      <dl class="border-t border-zinc-100 pt-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
        <div v-if="task.parent"><dt class="text-xs text-zinc-500">Родительская задача</dt><dd><NuxtLink :to="`/tasks/${task.parent.id}`" class="text-accent hover:underline">{{ task.parent.title }}</NuxtLink></dd></div>
        <div><dt class="text-xs text-zinc-500">Месячный план</dt><dd>{{ task.planMonth || '—' }}</dd></div>
        <div><dt class="text-xs text-zinc-500">Дорожная карта</dt><dd>{{ roadmapStage?.title || '—' }}<template v-if="task.roadmapItemId"> · {{ roadmapStage?.items?.find(item => item.id === task?.roadmapItemId)?.title }}</template></dd></div>
        <div><dt class="text-xs text-zinc-500">Бизнес-процесс</dt><dd>{{ task.categoryName || '—' }}</dd></div>
        <div v-if="can('time.view')"><dt class="text-xs text-zinc-500">План / факт времени</dt><dd>{{ fmtH(task.plannedHours) }} / {{ fmtH(task.actualHours) }}</dd></div>
        <div v-if="expenseTotal != null"><dt class="text-xs text-zinc-500">{{ expenses?.taskExpenses?.ownOnly ? 'Мои расходы' : 'Расходы' }}</dt><dd>{{ money(expenseTotal) }}</dd></div>
      </dl>
    </section>

    <section v-if="!task.parent" class="rounded-2xl bg-white shadow-card p-5 sm:p-6 space-y-3">
      <header class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-sm font-semibold">Подзадачи <span v-if="task.subtasks.length" class="text-zinc-500 font-normal">{{ completedSubtasks }}/{{ task.subtasks.length }} завершены</span></h2>
        <UButton v-if="cap?.duplicate" size="xs" color="white" icon="i-heroicons-plus" :to="{ path: '/tasks/new', query: { project: task.projectId, parentId: task.id } }">Добавить</UButton>
      </header>
      <ul v-if="task.subtasks.length" class="divide-y divide-zinc-100">
        <li v-for="sub in task.subtasks" :key="sub.id" class="py-2.5 flex flex-wrap items-center justify-between gap-2">
          <NuxtLink :to="`/tasks/${sub.id}`" class="text-sm font-medium hover:underline break-words">{{ sub.title }}</NuxtLink>
          <span class="flex flex-wrap items-center gap-2 text-xs text-zinc-600">
            <TasksStatusChip :status="API_TO_STATUS[sub.status] ?? 'planned'" :returned="wasReturned(sub.status, sub.reviewComment)" />
            {{ sub.assignee?.name || 'Не назначен' }} <span v-if="sub.deadline">· {{ fmtDate(sub.deadline) }}</span>
            <span v-if="can('time.view')">· {{ fmtH(sub.plannedHours ?? 0) }} / {{ fmtH(sub.actualHours) }}</span>
          </span>
        </li>
      </ul>
      <p v-else class="text-sm text-zinc-500">Подзадач пока нет.</p>
    </section>

    <section id="comments" class="rounded-2xl bg-white shadow-card">
      <header class="p-4 sm:px-6 flex flex-wrap justify-between items-center gap-3">
        <h2 class="text-sm font-semibold">Обсуждение и ход работ</h2>
        <div class="flex flex-wrap items-center gap-2">
          <NuxtLink v-for="report in task.reports" :key="report.id" :to="`/reports/${report.id}`" class="text-xs text-accent hover:underline">Отчёт {{ report.month }}</NuxtLink>
          <UButton size="xs" color="white" @click="historyOpen = true">История</UButton>
        </div>
      </header>
      <p v-if="discussionError" role="alert" class="px-4 py-2 text-sm text-red-700">{{ discussionError }} <UButton size="xs" variant="link" @click="loadDiscussion">Повторить</UButton></p>
      <ul ref="discussion" aria-label="История обсуждения" class="max-h-[24rem] overflow-y-auto divide-y divide-zinc-200 border-y border-zinc-100 overscroll-contain">
        <template v-for="entry in feed" :key="entry.kind + entry.row.id">
          <CommonFeedMessage v-if="entry.kind === 'comment'" :c="{ ...mapApiCommentRow(entry.row, user.name), remark: entry.row.remark }"
            :highlighted="highlightedCommentId === entry.row.id" :can-report="reportAccess && (!entry.row.remark || entry.row.canEdit)" @flip="mark(entry.row, !entry.row.isInReport)">
            <template #actions>
              <span v-if="entry.row.clientVisible" class="text-[11px] text-emerald-700">Текст разрешён клиенту</span>
              <UDropdown v-if="commentActions(entry.row).length" :items="commentActions(entry.row)"><UButton size="xs" color="gray" variant="ghost" icon="i-heroicons-ellipsis-horizontal" aria-label="Действия комментария" /></UDropdown>
            </template>
            <template #details>
              <div v-if="activityByComment.get(entry.row.id)?.time.length || activityByComment.get(entry.row.id)?.expenses.length"
                class="mt-3 divide-y divide-zinc-200 rounded-xl bg-zinc-50 px-3 text-xs">
                <div v-for="record in activityByComment.get(entry.row.id)?.time" :key="record.id" class="py-2 flex flex-wrap items-center justify-between gap-2">
                  <span>Затраченное время · <strong>{{ fmtH(record.hours) }}</strong> · {{ fmtDate(record.loggedAt) }}</span>
                  <UDropdown v-if="record.canCorrect" :items="timeActions(record)"><UButton size="xs" color="gray" variant="ghost" icon="i-heroicons-ellipsis-horizontal" aria-label="Действия записи времени" /></UDropdown>
                </div>
                <div v-for="record in activityByComment.get(entry.row.id)?.expenses" :key="record.id" class="py-2 space-y-1">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <span>Расход · <strong :class="record.voidedAt && 'line-through'">{{ money(record.amount) }}</strong><span v-if="record.voidedAt"> · Аннулирован</span></span>
                    <UDropdown v-if="expenses?.canCorrect && !record.voidedAt" :items="expenseActions(record)"><UButton size="xs" color="gray" variant="ghost" icon="i-heroicons-ellipsis-horizontal" aria-label="Действия расхода" /></UDropdown>
                  </div>
                  <p class="text-zinc-600 break-words">{{ record.description }} · {{ expenseCategories[record.category] }} · {{ expenseSources[record.source] }}</p>
                  <a v-if="record.attachment" :href="record.attachment.url" class="text-accent hover:underline">{{ record.attachment.name }}</a>
                </div>
              </div>
            </template>
          </CommonFeedMessage>
          <li v-else-if="entry.kind === 'time'" class="px-4 sm:px-6 py-3 text-sm">
            <div class="flex flex-wrap justify-between gap-2 items-center">
              <span><strong>Время · {{ fmtH(entry.row.hours) }}</strong> · {{ entry.row.user ? `${entry.row.user.firstName} ${entry.row.user.lastName}` : 'Автор неизвестен' }} · {{ fmtDate(entry.row.loggedAt) }}</span>
              <UDropdown v-if="entry.row.canCorrect" :items="timeActions(entry.row)"><UButton size="xs" color="gray" variant="ghost" icon="i-heroicons-ellipsis-horizontal" aria-label="Действия записи времени" /></UDropdown>
            </div>
            <p v-if="entry.row.comment" class="text-zinc-600 break-words">{{ entry.row.comment }}</p>
          </li>
          <li v-else-if="entry.kind === 'expense'" class="px-4 sm:px-6 py-3 text-sm">
            <div class="flex flex-wrap justify-between gap-2 items-center">
              <span><strong :class="entry.row.voidedAt && 'line-through'">Расход · {{ money(entry.row.amount) }}</strong> · {{ displayName(entry.row.authorId) }} · {{ fmtDate(entry.row.incurredOn) }}<template v-if="entry.row.voidedAt"> · Аннулирован</template></span>
              <UDropdown v-if="expenses?.canCorrect && !entry.row.voidedAt" :items="expenseActions(entry.row)"><UButton size="xs" color="gray" variant="ghost" icon="i-heroicons-ellipsis-horizontal" aria-label="Действия расхода" /></UDropdown>
            </div>
            <p class="text-zinc-600 break-words">{{ entry.row.description }} · {{ expenseCategories[entry.row.category] }} · {{ expenseSources[entry.row.source] }}</p>
            <a v-if="entry.row.attachment" :href="entry.row.attachment.url" class="text-xs text-accent hover:underline">{{ entry.row.attachment.name }}</a>
          </li>
          <li v-else-if="entry.kind === 'approval'" class="px-4 sm:px-6 py-2 text-xs text-zinc-500">{{ fmtCommentTime(entry.row.createdAt) }} · <a :href="`#approval-${entry.row.entityId}`" class="text-accent hover:underline">{{ entry.row.summary }}</a></li>
          <li v-else class="px-4 sm:px-6 py-2 text-xs text-zinc-500">{{ fmtCommentTime(entry.row.createdAt) }} · {{ entry.row.changedByName || 'Сотрудник' }} · {{ statusText(entry.row.newStatus) }}</li>
        </template>
      </ul>
      <div v-if="cap?.comment" class="p-4 sm:px-6">
        <label class="mb-2 flex items-center gap-2 text-xs text-zinc-600"><UToggle v-model="share" aria-label="Показать всем участникам" />Показать всем участникам, включая подрядчика</label>
        <CommonRichComposer ref="composer" :can-write="!pending" :can-report="reportAccess" :show-report-toggle="reportAccess" retain-draft @send="postComment">
          <template #actions>
            <UButton v-if="cap.logTime" color="white" size="xs" icon="i-heroicons-clock" @click="timeEditor?.open()">Время</UButton>
            <UButton v-if="expenses?.canWrite" color="white" size="xs" icon="i-heroicons-receipt-percent" @click="expenseEditor?.open()">Расход</UButton>
          </template>
        </CommonRichComposer>
      </div>
    </section>

    <template #aside>
      <section class="rounded-2xl bg-white shadow-card p-5 space-y-3">
        <header class="flex justify-between items-center gap-2"><h2 class="text-sm font-semibold">Участники</h2><UButton v-if="cap?.manageParticipants" size="xs" color="white" @click="openParticipants">Изменить</UButton></header>
        <dl class="grid grid-cols-2 gap-3 text-sm break-words">
          <div><dt class="text-xs text-zinc-500">Постановщик</dt><dd>{{ task.reporterName }}</dd></div>
          <div><dt class="text-xs text-zinc-500">Основной исполнитель</dt><dd>{{ task.assigneeName || 'Не назначен' }}</dd></div>
          <div><dt class="text-xs text-zinc-500">Соисполнители</dt><dd>{{ chips('COLLABORATOR') }}</dd></div>
          <div><dt class="text-xs text-zinc-500">Наблюдатели</dt><dd>{{ chips('WATCHER') }}</dd></div>
        </dl>
        <p v-if="task.reporterNeedsReplacement || task.assigneeNeedsReplacement" role="status" class="text-xs text-amber-800">
          {{ task.reporterNeedsReplacement ? 'Замените постановщика с отключённым доступом. ' : '' }}{{ task.assigneeNeedsReplacement ? 'Замените исполнителя с отключённым доступом.' : '' }}
        </p>
      </section>
      <section class="rounded-2xl bg-white shadow-card p-5 space-y-3">
        <h2 class="text-sm font-semibold">Глобальный статус</h2>
        <USelect v-if="cap?.changeStatus" :model-value="currentStatus" :disabled="pending" aria-label="Общий статус задачи"
          :options="statusOptions" @update:model-value="move" />
        <p v-else class="text-sm">{{ statusText(currentStatus) }}</p>
        <a v-if="task.blockingApprovalId" :href="`#approval-${task.blockingApprovalId}`" class="block text-xs text-accent hover:underline">До завершения задачи закройте согласование</a>
        <a v-if="latestRemark" :href="`#comment-${latestRemark}`" class="block text-xs text-accent hover:underline">Замечания к приёмке</a>
        <p v-else-if="task.reviewComment" class="text-xs text-amber-800 break-words" v-html="renderSafeMessageHtml(task.reviewComment)" />
      </section>
      <section v-if="task.categoryId" class="rounded-2xl bg-white shadow-card p-5 space-y-3">
        <h2 class="text-sm font-semibold">Ход работ</h2>
        <p class="text-xs text-zinc-600">{{ task.categoryName }}</p>
        <USelect v-if="cap?.workStep && workSteps.length" :model-value="task.workflowStatusId ?? ''" :disabled="pending"
          :options="[{ value: '', label: 'Этап не задан', disabled: true }, ...workSteps.map(step => ({ value: step.id, label: step.name }))]"
          aria-label="Этап хода работ" @update:model-value="changeWorkStep" />
        <p v-else class="text-sm">{{ task.workflowStatusName || 'Этап не задан' }}</p>
      </section>
      <ProjectApprovalsPanel :project-id="task.projectId" :task-id="task.id" @changed="loadTask" />
    </template>

    <UiSheet :model-value="Boolean(fields)" title="Редактирование задачи" :pending="pending || attaching" :dirty="Boolean(fields && JSON.stringify(fields) !== initialFields)" manual @submit="saveFields" @update:model-value="open => { if (!open) fields = null }">
      <div v-if="fields" class="space-y-3">
        <UiField label="Название задачи" req><UInput v-model="fields.title" required /></UiField>
        <UiField label="Описание"><CommonRichDescriptionEditor v-model="fields.description" /></UiField>
        <UiField label="Вложения"><TaskDescriptionFiles v-model="fields.attachments" v-model:uploading="attaching" /></UiField>
        <div class="grid sm:grid-cols-2 gap-3">
          <UiField label="Срок"><UInput v-model="fields.deadline" type="date" :disabled="!cap?.changeDeadline" /></UiField>
          <UiField label="Плановые часы"><UInput v-model="fields.estimate" type="number" min="0" step="0.01" /></UiField>
          <UiField label="Проект"><UInput :model-value="task.projectName" disabled /></UiField>
          <UiField label="Месячный план">
            <UPopover v-if="cap?.attachPlan" :popper="{ placement: 'bottom-end' }">
              <UButton color="white" icon="i-heroicons-calendar-days">{{ fields.planMonth || 'Выбрать месяц' }}</UButton>
              <template #panel><div class="p-3 w-72"><UiSingleMonthPicker v-model="fields.planMonth" :required="false" label="Месяц плана" /></div></template>
            </UPopover>
            <UInput v-else :model-value="task.planMonth || 'Свободная задача'" disabled />
          </UiField>
          <UiField label="Этап дорожной карты"><USelect v-model="fields.stage" :options="[{ value: '', label: 'Без этапа' }, ...stages.map(stage => ({ value: stage.id, label: stage.title }))]" @change="fields.item = ''" /></UiField>
          <UiField v-if="roadmapItems.length" label="Работа дорожной карты"><USelect v-model="fields.item" :options="[{ value: '', label: 'Без работы' }, ...roadmapItems.map(item => ({ value: item.id, label: item.title }))]" /></UiField>
          <UiField label="Бизнес-процесс"><USelect v-model="fields.categoryId" :disabled="!cap?.manageParticipants" :options="[{ value: '', label: 'Без процесса' }, ...workflows.map(flow => ({ value: flow.id, label: flow.name }))]" /></UiField>
        </div>
      </div>
    </UiSheet>
    <UiSheet :model-value="Boolean(participants)" title="Участники задачи" :pending="pending" manual @submit="saveParticipants" @update:model-value="open => { if (!open) participants = null }">
      <div v-if="participants" class="space-y-3">
        <UiField label="Постановщик"><USelect v-model="participants.reporterId" :options="staffOptions" /></UiField>
        <UiField label="Основной исполнитель"><USelect v-model="participants.assigneeId" :options="[{ value: '', label: 'Не назначен', disabled: currentStatus !== 'planned' }, ...participantOptions]" /></UiField>
        <UiField label="Соисполнители"><USelectMenu v-model="participants.collaboratorIds" :options="participantOptions.filter(person => person.value !== participants?.assigneeId)" multiple value-attribute="value" option-attribute="label"><template #label>{{ selectedPeople(participants.collaboratorIds) || 'Не назначены' }}</template></USelectMenu></UiField>
        <UiField label="Наблюдатели"><USelectMenu v-model="participants.watcherIds" :options="staffOptions" multiple value-attribute="value" option-attribute="label"><template #label>{{ selectedPeople(participants.watcherIds) || 'Не назначены' }}</template></USelectMenu></UiField>
      </div>
    </UiSheet>
    <UiSheet :model-value="Boolean(editingComment)" title="Редактирование комментария" :submit="false" :pending="pending" @update:model-value="open => { if (!open) editingComment = null }">
      <CommonRichComposer v-if="editingComment" :key="editingComment.id" retain-draft :can-write="!pending" submit-label="Сохранить"
        :initial-draft="{ html: renderSafeMessageHtml(editingComment.text), files: mapApiCommentRow(editingComment).files ?? [], hours: 0, report: false }" @send="editComment" />
    </UiSheet>
    <UiSheet v-model="historyOpen" title="История задачи" :submit="false" cancel="Закрыть">
      <ul class="space-y-2 text-sm">
        <li v-for="event in task.statusHistory" :key="event.id">{{ fmtCommentTime(event.createdAt) }} · {{ event.changedByName || 'Сотрудник' }} · {{ statusText(event.newStatus) }}
          <a v-if="event.commentId" :href="`#comment-${event.commentId}`" class="text-accent underline" @click="historyOpen = false">Замечания</a>
          <span v-else-if="event.reason"> · {{ event.reason }}</span>
        </li>
        <li v-for="change in task.changes" :key="change.id">{{ fmtCommentTime(change.createdAt) }} · {{ change.summary }}</li>
      </ul>
    </UiSheet>
    <TaskTimeLedger v-if="can('time.view')" ref="timeEditor" :task-id="task.id" @changed="refreshFinance" />
    <TaskExpenseEditor v-if="expenses" ref="expenseEditor" :task-id="task.id" :project-id="task.projectId" @changed="refreshFinance" />
  </PageSplit>
  <main v-else class="p-6"><p v-if="loadError" role="alert" class="text-sm text-red-700">{{ loadError }}</p><p v-else role="status" class="text-sm text-zinc-500">Загружаем задачу…</p></main>
</template>
