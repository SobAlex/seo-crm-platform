<script setup lang="ts">
// task.html → Сетка 2 (Split): статус и этапы задачи, описание, подзадачи, лента комментариев с редактором;
// сайдбар — учёт времени, ожидание клиента, атрибуты, история.
import { shortName } from '~/constants/directory'
import { COMMENTS_KEY, commentDraftToText, esc, fmtCommentTime, fmtH, mapApiCommentRow, renderSafeMessageHtml, sortKey, stamp, type ApiCommentPayload, type CommentDraft, type CommentStore, type ReasonOptions, type TaskComment } from '~/types/task'
import { API_TO_STATUS, STATUS_NAME, STATUS_TO_API, displayPersonInitials, type TaskStatus, type TaskSubtaskSummary } from '~/types/tasks'
import { MONTHS } from '~/utils/proto'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist', 'contractor'] })
useHead({ title: 'Задача — SEO Control' })

const auth = useAuth()
const { can, hasRole, isLead, role, user, roleLabel } = useRole()
const notify = useNotify()
const route = useRoute()

function taskApiId(): string {
  return String(route.params.id || '')
}

interface ApiParentInfo {
  id: string
  title: string
  status?: string
  reviewComment?: string | null
  assignee?: { id: string; name: string } | null
}

interface ApiTaskDetail {
  reporterId: string
  reporterName: string
  collaboratorIds: string[]
  watcherIds: string[]
  reporterNeedsReplacement: boolean
  assigneeNeedsReplacement: boolean
  capabilities: { manageParticipants: boolean; changeDeadline: boolean; workStep: boolean; review: boolean; accept: boolean; complete: boolean; submit: boolean; logTime: boolean }
  id: string
  title: string
  description: string | null
  projectId: string
  projectName?: string
  assigneeId: string | null
  assigneeName?: string
  creatorId?: string | null
  creatorName?: string
  categoryId: string | null
  categoryName?: string | null
  categoryColor?: string | null
  workflowStatusId?: string | null
  workflowStatusName?: string | null
  roadmapStageId: string | null
  roadmapStages?: { id: string; title: string }[]
  planMonth?: string | null
  deadline: string | null
  plannedHours: number
  actualHours: number
  isInReport: boolean
  reportNote: string | null
  reports: { id: string; month: string }[]
  reviewComment: string | null
  lifecycleStatus: string
  parentId?: string | null
  parent?: ApiParentInfo | null
  subtasks?: TaskSubtaskSummary[]
  createdAt?: string
  statusHistory?: Array<{
    id: string
    oldStatus: string | null
    newStatus: string
    reason: string | null
    createdAt: string
    changedByName: string | null
  }>
  comments?: ApiCommentPayload[]
}

const taskMeta = reactive<{
  description: string
  projectId: string
  projectName: string
  categoryId: string
  categoryName: string
  categoryColor: string
  workflowStatusId: string
  workflowStatusName: string
  roadmapStageId: string
  planMonth: string
  assigneeId: string
  assigneeName: string
  creatorId: string
  creatorName: string
  deadline: string
  plannedHours: number
  actualHours: number
  isInReport: boolean
  lifecycleStatus: string
  reviewComment: string
  parent: ApiParentInfo | null
  subtasks: TaskSubtaskSummary[]
}>({
  description: '',
  projectId: '',
  projectName: '',
  categoryId: '',
  categoryName: '',
  categoryColor: '',
  workflowStatusId: '',
  workflowStatusName: '',
  roadmapStageId: '',
  planMonth: '',
  assigneeId: '',
  assigneeName: '',
  creatorId: '',
  creatorName: '',
  deadline: '',
  plannedHours: 0,
  actualHours: 0,
  isInReport: false,
  lifecycleStatus: 'PLANNED',
  reviewComment: '',
  parent: null,
  subtasks: []
})

const isEditing = ref(false)
const workflowMenuOpen = ref(false)
const assigneeMenuOpen = ref(false)
const deadlineMenuOpen = ref(false)
const inlineAttrSaving = ref(false)
const workflowPopoverRef = ref<HTMLElement | null>(null)
const assigneePopoverRef = ref<HTMLElement | null>(null)
const deadlinePopoverRef = ref<HTMLElement | null>(null)
const inlineDeadlineDraft = ref('')
const statusUpdating = ref(false)
const subtaskFormOpen = ref(false)
const subtaskSaving = ref(false)
const subtaskDraft = reactive({
  title: '',
  assigneeId: '',
  deadline: '',
  plannedHours: ''
})

const remoteTitle = ref('')
const remoteLoaded = ref(false)
const detailError = ref('')
const details = shallowRef<ApiTaskDetail | null>(null)
const peopleOptions = ref<{ value: string; label: string; role: string }[]>([])
const participants = reactive({ reporterId: '', collaboratorIds: [] as string[], watcherIds: [] as string[] })
const participantSaving = ref(false)
const candidateReporter = computed(() => peopleOptions.value.filter(person => !['client', 'contractor'].includes(person.role)))
const candidateCollaborators = computed(() => peopleOptions.value.filter(person => person.role !== 'client' && person.value !== taskMeta.assigneeId))
const candidateWatchers = candidateReporter

async function duplicateTask() {
  try {
    const result = await crmFetch<{ id: string }>('/api/tasks/' + encodeURIComponent(taskApiId()) + '/duplicate', {
      method: 'POST', body: { requestId: crypto.randomUUID() }
    })
    await navigateTo('/tasks/' + encodeURIComponent(result.id), { external: true })
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

async function saveParticipants() {
  if (participantSaving.value || !details.value?.capabilities.manageParticipants) return
  participantSaving.value = true
  try {
    await crmFetch('/api/tasks/' + encodeURIComponent(taskApiId()) + '/participants', { method: 'PATCH', body: participants })
    await reloadTask()
    notify('Участники сохранены', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    participantSaving.value = false
  }
}
const taskSaving = ref(false)
const taskAssignees = ref<{ value: string; label: string }[]>([])
const projectMembers = ref<{ value: string; label: string }[]>([])
const taskStages = ref<{ value: string; label: string }[]>([])
const workflowsList = ref<Array<{ id: string; name: string; statusItems?: { id: string; name: string; isInitial?: boolean }[] }>>([])
const taskCategories = ref<{ value: string; label: string }[]>([])
const taskEdit = reactive({
  title: '',
  description: '',
  assigneeId: '',
  categoryId: '',
  workflowStatusId: '',
  roadmapStageId: '',
  deadline: '',
  estimate: '',
  spent: '',
  report: false,
  reportNote: '',
  reviewComment: '',
  status: ''
})
const workflowStageOptions = computed(() => {
  if (!taskEdit.categoryId) return []
  const wf = workflowsList.value.find(w => w.id === taskEdit.categoryId)
  return (wf?.statusItems ?? []).map(s => ({ value: s.id, label: s.name }))
})
watch(() => taskEdit.categoryId, catId => {
  if (!catId) {
    taskEdit.workflowStatusId = ''
    return
  }
  const wf = workflowsList.value.find(w => w.id === catId)
  const items = wf?.statusItems ?? []
  if (items.length && !items.some(s => s.id === taskEdit.workflowStatusId)) {
    const initial = items.find(s => s.isInitial) ?? items[0]
    taskEdit.workflowStatusId = initial?.id ?? ''
  }
})
const STATUS_LABEL: Record<string, string> = {
  PLANNED: 'Запланирована',
  IN_PROGRESS: 'В работе',
  ON_REVIEW: 'На проверке',
  WAITING_CLIENT: 'Ждёт клиента',
  DONE: 'Принята'
}
const TITLE = computed(() => remoteTitle.value || 'Проверить индексацию в GSC')
const crumbs = computed(() => [
  { label: 'Главная', to: '/' },
  { label: 'Задачи', to: '/tasks' },
  { label: TITLE.value }
])
const ESTIMATE = 4

/* Лента: обсуждение, списанное время, возврат на доработку и сообщения «В отчёте» */
const SEED: TaskComment[] = [
  { id: 's1', author: 'А. Петров', initials: 'АП', dark: true, role: 'постановщик', time: '12.06, 10:05', hours: 0.3,
    html: 'Берём <b>40 приоритетных URL</b> — список во вложении. Выпавшие из индекса сразу отправляй на переобход.',
    files: [{ name: 'gsc-export.csv', size: 98304 }] },
  { id: 's2', author: 'М. Ким', initials: 'МК', role: 'исполнитель', time: '14.06, 12:20', hours: 1.2,
    html: 'Проверил отчёт «Индексирование»: основной массив в порядке, 3 URL выпали после релиза. Причины выясняю.' },
  { id: 's3', author: 'А. Петров', initials: 'АП', dark: true, role: 'постановщик', time: '14.06, 15:00', report: true,
    html: '<p>Проверили индексацию сайта: <b>92% страниц</b> находятся в поиске Google.</p><ul><li>Три страницы выпали после последнего обновления сайта — отправили их на повторную проверку.</li><li>Служебные страницы скрыты от поиска правильно.</li></ul>' },
  { id: 's4', author: 'М. Ким', initials: 'МК', role: 'исполнитель', time: '14.06, 16:40', hours: 1.0,
    html: 'Сверил проиндексированные страницы с sitemap, выпавшие URL отправил на переобход.' },
  { id: 's5', system: true, text: 'М. Ким передал задачу на проверку · <span class="tabular-nums">14.06, 17:05</span>' },
  { id: 's6', author: 'А. Петров', initials: 'АП', dark: true, role: 'постановщик', time: '15.06, 09:40', remark: true,
    html: 'Добавь таблицу выпавших URL с причинами — без неё не приму. И перепиши текст для отчёта проще, клиенту не нужно слово «canonical».' },
  { id: 's7', system: true, tone: 'amber', text: 'А. Петров вернул задачу на доработку · <span class="tabular-nums">15.06, 09:41</span>' },
  { id: 's8', author: 'М. Ким', initials: 'МК', role: 'исполнитель', time: '16.06, 18:10', hours: 0.5,
    html: 'Таблица выпавших URL с причинами во вложении, текст для отчёта упростил.',
    files: [{ name: 'vypavshie-url.xlsx', size: 22528 }] },
  { id: 's9', system: true, text: 'М. Ким повторно передал задачу на проверку · <span class="tabular-nums">16.06, 18:12</span>' }
]

const SUBTASKS = [
  { title: 'Выгрузить список URL из sitemap', note: '1,0 ч · в отчёт' },
  { title: 'Проверить статус в отчёте «Индексирование»', note: '0,5 ч · в отчёт' },
  { title: 'Сверить количество проиндексированных страниц', note: '0,5 ч' },
  { title: 'Проверить служебные страницы (закрыты от индексации)', note: '0,5 ч' },
  { title: 'Финальная сверка с техническим SEO-аудитом', note: 'принята' }
]
const DONE_WHEN = [
  'Проверены ключевые категории и карточки товаров',
  'Выпавшие из индекса URL переданы в переобход',
  'Результат для клиента написан простым языком и включён в отчёт'
]

/* ---------- Состояние задачи ---------- */
type Status = 'progress' | 'WAITING_CLIENT' | 'review' | 'rework' | 'done'
const task = reactive({
  status: 'review' as Status,
  dates: { planned: '10.06', progress: '12.06', review: '16.06', done: '', waiting: '' },
  returns: [{ date: '15.06', who: 'А. Петров', reason: 'Нет таблицы выпавших URL с причинами, текст для отчёта нужно упростить.' }]
})

const history = ref([
  { id: 'h5', time: '16.06 18:12', text: 'М. Ким повторно передал задачу на проверку', dot: 'bg-amber-500' },
  { id: 'h4', time: '15.06 09:41', text: 'А. Петров вернул задачу на доработку', dot: 'bg-amber-500' },
  { id: 'h3', time: '14.06 16:40', text: 'М. Ким списал 1,0 ч в комментарии', dot: 'bg-zinc-300' },
  { id: 'h2', time: '14.06 15:00', text: 'Комментарий А. Петрова включён в отчёт клиенту', dot: 'bg-zinc-300' },
  { id: 'h1', time: '10.06 09:12', text: 'Задача создана', dot: 'bg-zinc-300' }
])
let historySeq = 0
function addHistory(text: string, dot = 'bg-zinc-300') {
  history.value.unshift({ id: 'n' + (++historySeq), time: stamp(new Date()).replace(',', ''), text, dot })
}

/* ---------- Лента ---------- */
const store = ref<CommentStore>({ items: [], flags: {} })
const events = ref<TaskComment[]>([])
const remoteComments = ref<TaskComment[]>([])
const { highlightedCommentId, focusHashComment } = useCommentHighlight()

const renderedDescriptionHtml = computed(() => renderSafeMessageHtml(remoteLoaded.value ? taskMeta.description : taskEdit.description || ''))

const WORKFLOW_DOT_HEX: Record<string, string> = {
  sky: '#0ea5e9', indigo: '#6366f1', violet: '#8b5cf6', emerald: '#10b981',
  teal: '#14b8a6', amber: '#f59e0b', orange: '#f97316', pink: '#ec4899',
  rose: '#f43f5e', blue: '#3b82f6', cyan: '#06b6d4', slate: '#64748b', zinc: '#71717a'
}
function workflowDotColor(raw?: string | null): string {
  if (!raw) return '#3b82f6'
  return raw.startsWith('#') ? raw : (WORKFLOW_DOT_HEX[raw] ?? '#3b82f6')
}

function loadStore(): CommentStore {
  try { return Object.assign({ items: [], flags: {} }, JSON.parse(localStorage.getItem(COMMENTS_KEY) || 'null')) } catch { return { items: [], flags: {} } }
}
function saveStore(): boolean {
  try { localStorage.setItem(COMMENTS_KEY, JSON.stringify(store.value)); return true } catch { return false }
}

/* Единый поток: реальные комментарии БД (для реальных задач) или seed + локальное хранилище (для прототипа) */
const all = computed(() => {
  const base = remoteLoaded.value
    ? remoteComments.value
    : SEED.map(c => (c.id in store.value.flags ? { ...c, report: store.value.flags[c.id] } : c)).concat(store.value.items)
  return base.concat(events.value).sort((a, b) => sortKey(a) - sortKey(b) || String(a.id).localeCompare(String(b.id)))
})
const messages = computed(() => all.value.filter(c => !c.system))
const inReport = computed(() => messages.value.filter(c => c.report).length)

const feed = ref<HTMLElement | null>(null)
function scrollFeed() {
  const toBottom = () => { if (feed.value) feed.value.scrollTop = feed.value.scrollHeight }
  nextTick(() => {
    toBottom()
    requestAnimationFrame(toBottom)
  })
}

function pushEvent(entry: Omit<TaskComment, 'id'> & { id?: string }) {
  const ts = entry.ts ?? Date.now()
  events.value.push({ ...entry, id: entry.id ?? 'e' + ts, ts })
}

const canReport = computed(() => can('report.draft'))
const canWrite = computed(() => can('task.update'))
const draftHours = ref(0)
const shareWithParticipants = ref(false)
const timeLedger = ref<{ refresh: () => Promise<void> } | null>(null)

async function onSend(d: CommentDraft) {
  const text = (d.html || '').trim() || commentDraftToText(d, d.files.length ? 'Вложение' : d.hours ? 'Списано время' : 'Комментарий')
  const attachments = d.files
    .filter(f => f.url)
    .map(f => ({ name: f.name, url: f.url!, size: f.size, mimeType: f.mimeType }))
  const id = taskApiId()
  if (id && remoteLoaded.value) {
    try {
      const saved = await crmFetch<ApiCommentPayload>(`/api/tasks/${id}/comments`, {
        method: 'POST',
        credentials: 'include',
        body: {
          text, isInReport: !!d.report, hours: d.hours || undefined, attachments, requestId: crypto.randomUUID(),
          audience: shareWithParticipants.value ? 'participants' : 'internal'
        }
      })
      remoteComments.value.push(mapApiCommentRow(saved, user.value.name))
      if (d.hours > 0) {
        await reloadTask()
        await timeLedger.value?.refresh()
      }
      draftHours.value = 0
      scrollFeed()
      const extra = d.hours ? ` · списано ${fmtH(d.hours)}` : ''
      notify((d.report ? 'Комментарий добавлен и включён в отчёт клиенту' : 'Комментарий отправлен команде') + extra, 'success')
    } catch (error) {
      notify(apiErrorMessage(error), 'error')
    }
    return
  }

  const now = Date.now()
  store.value.items.push({
    id: 'u' + now, ts: now, author: user.value.name, initials: user.value.initials, dark: true, role: roleLabel.value, time: stamp(new Date()),
    html: d.html || `<span class="text-zinc-500">${d.files.length ? 'Вложение' : 'Списано время'}</span>`,
    files: d.files, report: d.report, hours: d.hours || undefined
  })
  if (id && text) {
    void crmFetch(`/api/tasks/${id}/comments`, {
      method: 'POST',
      credentials: 'include',
      body: { text, isInReport: !!d.report, hours: d.hours || undefined, attachments }
    }).catch((error) => notify(apiErrorMessage(error), 'error'))
  }
  if (!saveStore()) {
    store.value.items[store.value.items.length - 1]!.files?.forEach(f => { delete f.url })
    if (!saveStore()) notify('Не удалось сохранить комментарий в браузере — он останется до перезагрузки', 'warning')
    else notify('Изображения слишком большие для демо-хранилища — сохранены только названия файлов', 'warning')
  }
  draftHours.value = 0
  scrollFeed()
  const extra = d.hours ? ` · списано ${fmtH(d.hours)}` : ''
  notify((d.report ? 'Комментарий добавлен и включён в отчёт клиенту' : 'Комментарий отправлен команде') + extra, 'success')
}

async function flip(id: string) {
  if (remoteLoaded.value) {
    const comment = remoteComments.value.find(row => row.id === id)
    if (!comment || !canReport.value) return
    try {
      const saved = await crmFetch<{ isInReport: boolean }>(`/api/tasks/${taskApiId()}/comments/${id}/report`, {
        method: 'PATCH', body: { isInReport: !comment.report }
      })
      comment.report = saved.isInReport
      notify(saved.isInReport ? 'Комментарий помечен для отчёта' : 'Отметка для отчёта снята', 'success')
    } catch (error) {
      notify(apiErrorMessage(error), 'error')
    }
    return
  }
  const own = store.value.items.find(c => c.id === id) ?? events.value.find(c => c.id === id)
  let now: boolean
  if (own) {
    own.report = !own.report
    now = own.report
  } else {
    const seed = SEED.find(c => c.id === id)
    now = !(id in store.value.flags ? store.value.flags[id] : !!seed?.report)
    store.value.flags[id] = now
  }
  saveStore()
  notify(now ? 'Комментарий включён в отчёт клиенту' : 'Комментарий снят с отчёта', now ? 'success' : 'warning')
}

/* ---------- Жизненный цикл ---------- */
const STATUS: Record<Status, { label: string; badge: string; dot: string }> = {
  progress: { label: 'В работе', badge: 'bg-blue-50 text-blue-700', dot: 'bg-blue-600' },
  WAITING_CLIENT: { label: 'Ждёт клиента', badge: 'bg-sky-50 text-sky-700', dot: 'bg-sky-600' },
  review: { label: 'На проверке', badge: 'bg-amber-50 text-amber-700', dot: 'bg-amber-600' },
  rework: { label: 'На доработке', badge: 'bg-orange-50 text-orange-700', dot: 'bg-orange-500' },
  done: { label: 'Принята', badge: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-600' }
}

const DEMO_TO_STATUS: Record<Status, TaskStatus> = {
  progress: 'progress',
  WAITING_CLIENT: 'waiting',
  review: 'review',
  rework: 'progress',
  done: 'done'
}
const currentTaskStatus = computed<TaskStatus>(() => {
  if (remoteLoaded.value) return API_TO_STATUS[taskMeta.lifecycleStatus] ?? 'planned'
  return DEMO_TO_STATUS[task.status]
})
const isReturned = computed(() => {
  if (remoteLoaded.value) return taskMeta.lifecycleStatus === 'IN_PROGRESS' && Boolean(taskMeta.reviewComment)
  return task.status === 'rework'
})
const st = computed(() => STATUS[task.status])
const lastReturn = computed(() => task.returns[task.returns.length - 1])
const meId = computed(() => auth.user.value?.id || user.value.id)
const canChangeStatus = computed(() => Boolean(details.value?.capabilities.submit || details.value?.capabilities.review))
const canReviewTask = computed(() => details.value?.capabilities.review ?? false)
const setter = canReviewTask
const canEditTask = computed(() => remoteLoaded.value && can('task.update', { isMember: true }))
const canAssignTask = computed(() => details.value?.capabilities.manageParticipants ?? false)
const canChangeDeadline = computed(() => details.value?.capabilities.changeDeadline ?? false)
const roadmapStageTitle = computed(() => taskStages.value.find(s => s.value === taskMeta.roadmapStageId)?.label || '')
const assigneeInitials = computed(() => displayPersonInitials(taskMeta.assigneeId, taskMeta.assigneeName))

function formatPlanMonth(ym?: string | null): string {
  if (!ym) return '—'
  const m = ym.match(/^(\d{4})-(\d{2})$/)
  if (!m) return ym
  const monthName = MONTHS[Number(m[2]) - 1]
  return monthName ? `${monthName} ${m[1]}` : ym
}

const deadlineDisplay = computed(() => {
  if (!taskMeta.deadline) return { text: '—', tone: 'none' as const }
  const iso = String(taskMeta.deadline).slice(0, 10)
  const parts = iso.split('-')
  const text = parts.length === 3 ? `${parts[2]}.${parts[1]}.${parts[0]}` : iso
  if (currentTaskStatus.value === 'done' || currentTaskStatus.value === 'waiting') {
    return { text, tone: 'muted' as const }
  }
  const now = new Date()
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const targetUtc = Date.parse(iso + 'T00:00:00Z')
  if (Number.isNaN(targetUtc)) return { text, tone: 'normal' as const }
  const diffDays = Math.round((targetUtc - todayUtc) / 864e5)
  if (diffDays < 0) return { text, tone: 'over' as const }
  if (diffDays <= 3) return { text, tone: 'soon' as const }
  return { text, tone: 'normal' as const }
})

const canSubmitTask = computed(() => details.value?.capabilities.submit ?? false)
const canCompleteTask = computed(() => details.value?.capabilities.complete ?? false)
const canAcceptTask = computed(() => details.value?.capabilities.accept ?? false)
const reviewerName = computed(() => details.value?.reporterName || 'постановщик')
const workflowHint = computed(() => {
  if (currentTaskStatus.value === 'planned') return 'Задача запланирована — возьмите её в работу, чтобы начать выполнение.'
  if (currentTaskStatus.value === 'progress') {
    if (canCompleteTask.value) return 'Завершите задачу, когда работа выполнена.'
    return isReturned.value
      ? 'Задача на доработке — после исправлений отправьте её на проверку постановщику.'
      : 'Задача в работе — после выполнения отправьте её постановщику на проверку.'
  }
  if (currentTaskStatus.value === 'waiting') return 'Задача на паузе в ожидании ответа клиента.'
  if (currentTaskStatus.value === 'review') return `На проверке у постановщика: ${reviewerName.value}.`
  return 'Все этапы завершены, работа принята.'
})
const isHistoryExpanded = ref(false)
const visibleHistory = computed(() => (isHistoryExpanded.value ? history.value : history.value.slice(0, 5)))
const taskEstimate = computed(() => {
  if (remoteLoaded.value) return Number(isEditing.value ? (taskEdit.estimate || taskMeta.plannedHours || 0) : (taskMeta.plannedHours || 0))
  return ESTIMATE
})
const doneSubtasksCount = computed(() => taskMeta.subtasks.filter(s => s.status === 'DONE').length)

const actionOk = computed(() => ({
  progress: currentTaskStatus.value === 'planned' && canSubmitTask.value,
  submit: currentTaskStatus.value === 'progress' && canSubmitTask.value,
  complete: currentTaskStatus.value === 'progress' && canCompleteTask.value,
  accept: currentTaskStatus.value === 'review' && canAcceptTask.value,
  rework: currentTaskStatus.value === 'review' && setter.value
}))

const activeWorkflowSteps = computed(() => {
  if (!taskMeta.categoryId) return []
  const wf = workflowsList.value.find(w => w.id === taskMeta.categoryId)
  return (wf?.statusItems ?? []).map(s => ({ id: s.id, name: s.name, isInitial: Boolean(s.isInitial) }))
})

const projectAssigneeOptions = computed(() => {
  const base = projectMembers.value.length ? projectMembers.value : taskAssignees.value
  if (taskMeta.assigneeId && !base.some(p => p.value === taskMeta.assigneeId)) {
    return [{ value: taskMeta.assigneeId, label: taskMeta.assigneeName || 'Сотрудник' }, ...base]
  }
  return base
})

const reasonPop = ref<{ ask: (anchor: HTMLElement, opts?: ReasonOptions) => Promise<string | null> } | null>(null)

async function act(action: 'progress' | 'submit' | 'complete' | 'accept' | 'rework', e?: MouseEvent) {
  if (!actionOk.value[action]) return
  const who = shortName(auth.user.value ? `${auth.user.value.firstName} ${auth.user.value.lastName}`.trim() : user.value.name)
  const time = () => `<span class="tabular-nums">${stamp(new Date())}</span>`

  if (remoteLoaded.value) {
    if (action === 'progress') {
      await changeTaskStatus('progress')
      return
    }
    if (action === 'submit') {
      await changeTaskStatus('review')
      return
    }
    if (action === 'complete' || action === 'accept') {
      await changeTaskStatus('done')
      return
    }
    const anchor = (e?.currentTarget as HTMLElement | null) ?? document.body
    const reason = await reasonPop.value?.ask(anchor, {
      title: 'Вернуть на доработку',
      sub: `${TITLE.value} · ${taskMeta.assigneeName || 'Исполнитель'}`,
      placeholder: 'Обязательно опишите, что исправить — исполнитель увидит это в задаче',
      ok: 'Вернуть'
    })
    if (!reason || !reason.trim() || currentTaskStatus.value !== 'review') return
    await changeTaskStatus('progress', true, reason.trim())
    return
  }

  if (action === 'progress') {
    task.status = 'progress'
    task.dates.progress = task.dates.progress || '18.06'
    pushEvent({ system: true, text: `${esc(who)} вернул задачу в работу · ${time()}` })
    addHistory(`${who} перевёл задачу в работу`, 'bg-blue-500')
    scrollFeed()
    return notify('Задача снова в работе', 'success')
  }
  if (action === 'submit') {
    task.status = 'review'
    task.dates.review = '18.06'
    pushEvent({ system: true, text: `${esc(who)} передал задачу на проверку · ${time()}` })
    addHistory(`${who} отправил задачу на проверку`, 'bg-amber-500')
    scrollFeed()
    return notify('Задача на проверке', 'success')
  }
  if (action === 'accept') {
    task.status = 'done'
    task.dates.done = '18.06'
    pushEvent({ system: true, tone: 'green', text: `${esc(who)} принял задачу · ${time()}` })
    addHistory(`${who} принял задачу`, 'bg-emerald-500')
    scrollFeed()
    return notify('Задача принята · исполнитель уведомлён', 'success')
  }
  const anchor = (e?.currentTarget as HTMLElement | null) ?? document.body
  const reason = await reasonPop.value?.ask(anchor, {
    title: 'Вернуть на доработку',
    sub: `${TITLE.value} · М. Ким`,
    placeholder: 'Обязательно опишите, что исправить — исполнитель увидит это в задаче',
    ok: 'Вернуть'
  })
  if (!reason || !reason.trim() || task.status !== 'review') return
  task.status = 'rework'
  task.returns.push({ date: '18.06', who, reason: reason.trim() })
  const t0 = Date.now()
  pushEvent({ id: 'e' + t0, ts: t0, author: user.value.name, initials: user.value.initials, dark: true, role: 'принимает работу', time: stamp(new Date()), remark: true, html: esc(reason) })
  pushEvent({ id: 'e' + t0 + 'r', ts: t0 + 1, system: true, tone: 'amber', text: `${esc(who)} вернул задачу на доработку · ${time()}` })
  addHistory(`${who} вернул задачу на доработку`, 'bg-amber-500')
  scrollFeed()
  notify('Задача отправлена на доработку · исполнитель уведомлён', 'warning')
}

const canSubtask = computed(() => can('task.create') && !hasRole(['contractor']))
const SUBTASK_TIP = 'Подрядчик не может создавать задачи другим участникам'

function syncEditFormFromMeta() {
  taskEdit.title = remoteTitle.value
  taskEdit.description = taskMeta.description
  taskEdit.assigneeId = taskMeta.assigneeId
  taskEdit.categoryId = taskMeta.categoryId
  taskEdit.workflowStatusId = taskMeta.workflowStatusId
  taskEdit.roadmapStageId = taskMeta.roadmapStageId
  taskEdit.deadline = taskMeta.deadline ? String(taskMeta.deadline).slice(0, 10) : ''
  taskEdit.estimate = taskMeta.plannedHours ? String(taskMeta.plannedHours) : ''
  taskEdit.report = taskMeta.isInReport
}

function startEditing() {
  if (!canEditTask.value) return
  syncEditFormFromMeta()
  isEditing.value = true
}

const { confirm: confirmUnsavedTask } = useConfirm()
function hasUnsavedTaskEdit() {
  return isEditing.value && (taskEdit.title !== remoteTitle.value || taskEdit.description !== taskMeta.description ||
    taskEdit.categoryId !== taskMeta.categoryId || taskEdit.roadmapStageId !== taskMeta.roadmapStageId ||
    Number(taskEdit.estimate) !== Number(taskMeta.plannedHours))
}
async function cancelEditing() {
  if (hasUnsavedTaskEdit() && !await confirmUnsavedTask({ title: 'Отменить изменения задачи?', ok: 'Отменить изменения', toast: false })) return
  syncEditFormFromMeta()
  isEditing.value = false
}

onBeforeRouteLeave(() => {
  if (taskSaving.value) return false
  if (!hasUnsavedTaskEdit()) return true
  return confirmUnsavedTask({ title: 'Выйти без сохранения задачи?', ok: 'Выйти', toast: false })
})

async function saveTaskFields() {
  const id = taskApiId()
  if (taskSaving.value) return
  if (!id || !taskEdit.title.trim()) {
    notify('Заполните название задачи', 'error')
    return
  }
  taskSaving.value = true
  try {
    const sameCategory = taskEdit.categoryId === taskMeta.categoryId
    await crmFetch(`/api/tasks/${id}`, {
      method: 'PUT',
      credentials: 'include',
      body: {
        title: taskEdit.title.trim(),
        description: taskEdit.description.trim(),
        categoryId: taskEdit.categoryId,
        workflowStatusId: sameCategory && taskEdit.categoryId ? (taskMeta.workflowStatusId || undefined) : undefined,
        ...(taskEdit.roadmapStageId === taskMeta.roadmapStageId ? {} : {
          roadmapStageId: taskEdit.roadmapStageId,
          roadmapItemId: null
        }),
        estimatedHours: taskEdit.estimate ? Number(taskEdit.estimate) : 0
      }
    })
    await reloadTask()
    isEditing.value = false
    notify('Задача сохранена', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    taskSaving.value = false
  }
}

async function quickUpdateWorkflowStatus(stepId: string) {
  const id = taskApiId()
  workflowMenuOpen.value = false
  if (!id || !remoteLoaded.value || !taskMeta.categoryId || stepId === taskMeta.workflowStatusId) return
  if (!details.value?.capabilities.workStep) return
  inlineAttrSaving.value = true
  try {
    await crmFetch(`/api/tasks/${id}`, {
      method: 'PATCH',
      credentials: 'include',
      body: {
        categoryId: taskMeta.categoryId,
        workflowStatusId: stepId
      }
    })
    await reloadTask()
    notify('Этап процесса обновлён', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    inlineAttrSaving.value = false
  }
}

async function quickUpdateAssignee(nextAssigneeId: string) {
  const id = taskApiId()
  assigneeMenuOpen.value = false
  if (!id || !remoteLoaded.value || nextAssigneeId === taskMeta.assigneeId) return
  inlineAttrSaving.value = true
  try {
    await crmFetch(`/api/tasks/${id}`, {
      method: 'PATCH',
      credentials: 'include',
      body: { assigneeId: nextAssigneeId || '' }
    })
    await reloadTask()
    notify(nextAssigneeId ? 'Исполнитель обновлён' : 'Исполнитель снят', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    inlineAttrSaving.value = false
  }
}

function openDeadlinePicker() {
  if (!canChangeDeadline.value) return
  inlineDeadlineDraft.value = taskMeta.deadline ? String(taskMeta.deadline).slice(0, 10) : ''
  deadlineMenuOpen.value = !deadlineMenuOpen.value
  assigneeMenuOpen.value = false
  workflowMenuOpen.value = false
}

async function quickUpdateDeadline(nextDeadline: string) {
  const id = taskApiId()
  deadlineMenuOpen.value = false
  if (!id || !remoteLoaded.value) return
  const currentIso = taskMeta.deadline ? String(taskMeta.deadline).slice(0, 10) : ''
  if (nextDeadline === currentIso) return
  inlineAttrSaving.value = true
  try {
    await crmFetch(`/api/tasks/${id}`, {
      method: 'PATCH',
      credentials: 'include',
      body: { deadline: nextDeadline || null }
    })
    await reloadTask()
    notify(nextDeadline ? 'Срок обновлён' : 'Срок сброшен', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    inlineAttrSaving.value = false
  }
}

function onAttrOutsideClick(e: MouseEvent) {
  const target = e.target as Node
  if (workflowMenuOpen.value && workflowPopoverRef.value && !workflowPopoverRef.value.contains(target)) {
    workflowMenuOpen.value = false
  }
  if (assigneeMenuOpen.value && assigneePopoverRef.value && !assigneePopoverRef.value.contains(target)) {
    assigneeMenuOpen.value = false
  }
  if (deadlineMenuOpen.value && deadlinePopoverRef.value && !deadlinePopoverRef.value.contains(target)) {
    deadlineMenuOpen.value = false
  }
}

watch([workflowMenuOpen, assigneeMenuOpen, deadlineMenuOpen], ([w, a, d]) => {
  if (!import.meta.client) return
  if (w || a || d) document.addEventListener('mousedown', onAttrOutsideClick, true)
  else document.removeEventListener('mousedown', onAttrOutsideClick, true)
})

onBeforeUnmount(() => {
  if (!import.meta.client) return
  document.removeEventListener('mousedown', onAttrOutsideClick, true)
})

async function applyLoadedTask(row: ApiTaskDetail) {
  details.value = row
  participants.reporterId = row.reporterId
  participants.collaboratorIds = [...row.collaboratorIds]
  participants.watcherIds = [...row.watcherIds]

  taskStages.value = (row.roadmapStages ?? []).map(s => ({ value: s.id, label: s.title }))
  remoteTitle.value = row.title
  taskEdit.title = row.title
  taskEdit.description = row.description || ''
  taskEdit.assigneeId = row.assigneeId || ''
  taskEdit.categoryId = row.categoryId || ''
  taskEdit.workflowStatusId = row.workflowStatusId || ''
  taskEdit.roadmapStageId = row.roadmapStageId || ''
  taskEdit.deadline = row.deadline ? String(row.deadline).slice(0, 10) : ''
  taskEdit.estimate = row.plannedHours ? String(row.plannedHours) : ''
  taskEdit.spent = row.actualHours ? String(row.actualHours) : ''
  taskEdit.report = row.isInReport
  taskEdit.reportNote = row.reportNote || ''
  taskEdit.reviewComment = row.reviewComment || ''
  taskEdit.status = STATUS_LABEL[row.lifecycleStatus] || row.lifecycleStatus

  taskMeta.description = row.description || ''
  taskMeta.projectId = row.projectId
  taskMeta.projectName = row.projectName || 'Проект'
  taskMeta.categoryId = row.categoryId || ''
  taskMeta.categoryName = row.categoryName || '—'
  taskMeta.categoryColor = row.categoryColor || ''
  taskMeta.workflowStatusId = row.workflowStatusId || ''
  taskMeta.workflowStatusName = row.workflowStatusName || ''
  taskMeta.roadmapStageId = row.roadmapStageId || ''
  taskMeta.planMonth = row.planMonth || ''
  taskMeta.assigneeId = row.assigneeId || ''
  taskMeta.assigneeName = row.assigneeName || ''
  taskMeta.creatorId = row.creatorId || ''
  taskMeta.creatorName = row.creatorName || ''
  taskMeta.deadline = row.deadline || ''
  taskMeta.plannedHours = row.plannedHours ?? 0
  taskMeta.actualHours = row.actualHours ?? 0
  taskMeta.isInReport = row.isInReport
  taskMeta.lifecycleStatus = row.lifecycleStatus
  taskMeta.reviewComment = row.reviewComment || ''
  taskMeta.parent = row.parent ?? null
  taskMeta.subtasks = row.subtasks ?? []

  if (row.lifecycleStatus === 'DONE') task.status = 'done'
  else if (row.lifecycleStatus === 'ON_REVIEW') task.status = 'review'
  else if (row.lifecycleStatus === 'WAITING_CLIENT') task.status = 'WAITING_CLIENT'
  else if (row.lifecycleStatus === 'IN_PROGRESS' && row.reviewComment) task.status = 'rework'
  else task.status = 'progress'

  if (row.statusHistory?.length) {
    history.value = row.statusHistory.map(h => ({
      id: h.id,
      time: fmtCommentTime(h.createdAt).replace(',', ''),
      text: `${h.changedByName || 'Сотрудник'}: статус «${STATUS_LABEL[h.newStatus] || h.newStatus}»${h.reason ? ` (${h.reason})` : ''}`,
      dot: h.newStatus === 'DONE' ? 'bg-emerald-500' : h.newStatus === 'ON_REVIEW' ? 'bg-amber-500' : h.newStatus === 'WAITING_CLIENT' ? 'bg-sky-500' : 'bg-blue-500'
    }))
  } else {
    history.value = row.createdAt
      ? [{ id: 'created', time: fmtCommentTime(row.createdAt).replace(',', ''), text: 'Задача создана', dot: 'bg-zinc-300' }]
      : []
  }

  remoteComments.value = (row.comments ?? []).map(c => mapApiCommentRow(c, user.value.name))
  remoteLoaded.value = true
}

async function reloadTask() {
  const id = taskApiId()
  if (!id) return
  const row = await crmFetch<ApiTaskDetail>(`/api/tasks/${id}`, { credentials: 'include' })
  await applyLoadedTask(row)
}

async function changeTaskStatus(to: TaskStatus, rework = false, reason?: string) {
  const id = taskApiId()
  if (!id || !remoteLoaded.value) {
    const map: Record<TaskStatus, Status> = { planned: 'progress', progress: 'progress', review: 'review', waiting: 'WAITING_CLIENT', done: 'done' }
    task.status = rework || reason ? 'rework' : map[to]
    notify(rework || reason ? 'Задача отправлена на доработку' : `Статус обновлён: ${STATUS_NAME[to]}`, rework || reason ? 'warning' : 'success')
    return
  }
  statusUpdating.value = true
  const completing = to === 'done' && currentTaskStatus.value === 'progress'
  try {
    await crmFetch(`/api/tasks/${id}/status`, {
      method: 'PATCH',
      credentials: 'include',
      body: {
        status: rework ? 'REWORK' : STATUS_TO_API[to],
        ...(rework ? { rework: true } : {}),
        ...(reason ? { reason } : {})
      }
    })
    await reloadTask()
    window.dispatchEvent(new Event('notifications:refresh'))
    if (rework || reason) notify('Задача отправлена на доработку · исполнитель уведомлён', 'warning')
    else notify(to === 'done' ? (completing ? 'Задача завершена' : 'Задача принята') : `Статус обновлён: ${STATUS_NAME[to]}`, to === 'done' ? 'success' : undefined)
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    statusUpdating.value = false
  }
}

async function createSubtask() {
  const id = taskApiId()
  const title = subtaskDraft.title.trim()
  if (!title) {
    notify('Введите название подзадачи', 'error')
    return
  }
  if (!id || !taskMeta.projectId) return
  subtaskSaving.value = true
  try {
    await crmFetch('/api/tasks', {
      method: 'POST',
      credentials: 'include',
      body: {
        title,
        projectId: taskMeta.projectId,
        parentId: id,
        assigneeId: subtaskDraft.assigneeId || undefined,
        deadline: subtaskDraft.deadline || undefined,
        estimatedHours: subtaskDraft.plannedHours ? Number(subtaskDraft.plannedHours) : undefined
      }
    })
    subtaskDraft.title = ''
    subtaskDraft.assigneeId = ''
    subtaskDraft.deadline = ''
    subtaskDraft.plannedHours = ''
    subtaskFormOpen.value = false
    await reloadTask()
    notify('Подзадача создана', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    subtaskSaving.value = false
  }
}

onMounted(async () => {
  store.value = loadStore()
  const id = taskApiId()
  if (!id) { detailError.value = 'Задача не найдена'; return }
  try {
    const [row, people, wfRows] = await Promise.all([
      crmFetch<ApiTaskDetail>(`/api/tasks/${id}`, { credentials: 'include' }),
      crmFetch<Array<{ id: string; name: string; role: string }>>('/api/members', { credentials: 'include' }),
      crmFetch<Array<{ id: string; name: string; statusItems?: { id: string; name: string; isInitial?: boolean }[] }>>('/api/templates/workflows', { credentials: 'include' })
    ])
    workflowsList.value = wfRows
    peopleOptions.value = people.map(person => ({ value: person.id, label: person.name, role: person.role }))
    taskAssignees.value = peopleOptions.value.filter(person => person.role !== 'client')
    taskCategories.value = [{ value: '', label: '— Без процесса —' }, ...wfRows.map(w => ({ value: w.id, label: w.name }))]
    await applyLoadedTask(row)
    if (row.projectId) {
      void crmFetch<{ members?: Array<{ userId: string; name: string }> }>(`/api/projects/${row.projectId}`, { credentials: 'include' })
        .then(prj => {
          projectMembers.value = (prj.members ?? []).map(m => ({ value: m.userId, label: m.name }))
        })
        .catch(() => { projectMembers.value = [] })
    }
    if (route.hash.startsWith('#comment-')) void focusHashComment()
    else scrollFeed()
  } catch (error) { detailError.value = apiErrorMessage(error); details.value = null; remoteLoaded.value = false }
})
</script>

<template>
  <PageSplit v-if="remoteLoaded" :back="{ to: '/tasks', label: 'Задачи' }" :crumbs="crumbs" class="pb-24">
    <template #title>
      <h1 :title="TITLE" class="text-base font-semibold tracking-tight text-ink leading-none truncate max-w-[200px]">{{ TITLE }}</h1>
    </template>

    <template #actions>
      <SharedLifecycleActions v-if="can('task.delete') && (hasRole(['owner', 'seo_head', 'mgr_head']) || details?.reporterId === auth.user.value?.id || taskMeta.creatorId === auth.user.value?.id)"
        kind="task" :record-id="taskApiId()" @changed="navigateTo('/tasks')" />
    </template>

    <template #top>
      <div>
        <NuxtLink
          v-if="taskMeta.parent"
          :to="`/tasks/${taskMeta.parent.id}`"
          class="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 hover:underline mb-2"
        >
          <span aria-hidden="true">↑</span>
          <span>Родительская задача: {{ taskMeta.parent.title }}</span>
        </NuxtLink>
        <div class="flex flex-wrap items-center gap-2 mb-1.5 text-xs text-zinc-500">
          <NuxtLink v-if="remoteLoaded && taskMeta.projectId" :to="`/projects/${taskMeta.projectId}`" class="hover:text-zinc-900 hover:underline">{{ taskMeta.projectName }}</NuxtLink>
          <NuxtLink v-else to="/tasks?direction=audit" class="hover:text-zinc-900 hover:underline">Холод</NuxtLink>
        </div>
        <h1 class="text-2xl lg:text-3xl font-semibold tracking-tight">{{ TITLE }}</h1>
      </div>
    </template>

    <div v-if="isReturned" class="rounded-2xl bg-amber-50 border border-amber-200/80 p-4 flex items-center gap-3">
      <span class="w-9 h-9 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" /></svg>
      </span>
      <div class="min-w-0 flex-1">
        <div v-if="remoteLoaded" class="text-sm font-medium text-amber-900">
          <span class="font-semibold">Задача возвращена на доработку</span>
          · Ждём исправлений от {{ taskMeta.assigneeName || 'исполнителя' }}
          <template v-if="taskMeta.reviewComment"> · Причина: {{ taskMeta.reviewComment }}</template>
        </div>
        <div v-else class="text-sm font-semibold text-amber-900">
          Задача возвращена на доработку постановщиком: <span class="font-medium">{{ lastReturn?.reason }}</span>
        </div>
      </div>
    </div>
    <div v-else-if="!remoteLoaded && lastReturn && task.status !== 'done'">
      <div class="flex gap-3 rounded-2xl px-3.5 py-3 bg-white ring-1 ring-black/5">
        <span class="mt-0.5 shrink-0 inline-flex items-center px-1.5 py-0.5 h-fit rounded-md text-[10px] font-semibold bg-amber-500 text-white">REWORK</span>
        <div class="min-w-0 text-sm">
          <div class="text-zinc-700">Возвращалась на доработку · <span class="tabular-nums">{{ lastReturn.date }}</span> · {{ lastReturn.who }}</div>
          <div class="text-xs mt-0.5 text-zinc-500">Причина: {{ lastReturn.reason }}</div>
        </div>
      </div>
    </div>

    <section v-if="remoteLoaded" class="bg-white rounded-3xl p-6 shadow-card">
      <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h3 class="text-sm font-semibold tracking-tight">{{ isEditing ? 'Редактирование задачи' : 'Описание задачи' }}</h3>
        <button
          v-if="!isEditing && canEditTask"
          type="button"
          class="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 transition shrink-0"
          @click="startEditing"
        >
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
          </svg>
          <span>Редактировать</span>
        </button>
      </div>

      <template v-if="!isEditing">
        <div
          v-if="taskMeta.description"
          class="prose-sm text-sm text-zinc-800 leading-relaxed break-words [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-1.5 [&_li]:my-0.5 [&_p]:my-1 [&_b]:font-semibold [&_strong]:font-semibold [&_a]:text-accent [&_a:hover]:underline"
          v-html="renderedDescriptionHtml"
        />
        <p v-else class="text-sm text-zinc-400">Описание не добавлено</p>
      </template>

      <form v-else class="space-y-4" @submit.prevent="saveTaskFields">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <UiField label="Название задачи" for="edit-task-title" class="sm:col-span-2">
            <UInput id="edit-task-title" v-model="taskEdit.title" required />
          </UiField>
          <UiField label="Описание задачи" class="sm:col-span-2">
            <CommonRichDescriptionEditor v-model="taskEdit.description" />
          </UiField>
          <UiField label="Этап дорожной карты">
            <USelect
              v-if="taskStages.length"
              v-model="taskEdit.roadmapStageId"
              :options="[{ value: '', label: '— Без этапа —' }, ...taskStages]"
            />
            <UInput v-else model-value="У проекта нет этапов дорожной карты" disabled />
          </UiField>
          <UiField label="Бизнес-процесс">
            <USelect v-model="taskEdit.categoryId" :options="taskCategories" />
          </UiField>
          <UiField label="Плановые часы" class="sm:col-span-2">
            <UInput v-model="taskEdit.estimate" type="number" min="0" step="0.25" />
          </UiField>
        </div>
        <div class="flex items-center gap-2 pt-1">
          <button
            type="submit"
            :disabled="taskSaving"
            class="inline-flex items-center justify-center px-4 h-9 rounded-xl text-xs font-medium bg-[#0071e3] text-white hover:bg-[#0062c3] disabled:opacity-50 transition"
          >{{ taskSaving ? 'Сохранение…' : 'Сохранить' }}</button>
          <button
            type="button"
            :disabled="taskSaving"
            class="inline-flex items-center justify-center px-4 h-9 rounded-xl text-xs font-medium bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 transition"
            @click="cancelEditing"
          >Отмена</button>
        </div>
      </form>

      <TaskTimeWidget
        embedded
        :messages="messages"
        :estimate="taskEstimate"
        :draft-hours="draftHours"
        :logged-hours="remoteLoaded ? taskMeta.actualHours : undefined"
      />
    </section>
    <section v-else class="bg-white rounded-2xl shadow-card p-4 lg:p-6">
      <h3 class="text-sm font-semibold tracking-tight mb-3">Описание задачи</h3>
      <p class="text-sm text-zinc-700 leading-relaxed">Проверить индексацию ключевых категорий и карточек товаров после внедрения canonical. Убедиться, что служебные страницы закрыты от обхода.</p>
      <div class="mt-4 pt-4 border-t border-zinc-100">
        <div class="text-xs font-medium text-zinc-500 mb-2">Готово, когда</div>
        <ul class="space-y-1.5 text-sm text-zinc-700">
          <li v-for="d in DONE_WHEN" :key="d" class="flex gap-2"><svg class="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M5 13l4 4L19 7" /></svg>{{ d }}</li>
        </ul>
      </div>
    </section>

    <TaskTimeLedger
      v-if="can('time.view')"
      ref="timeLedger"
      :task-id="taskApiId()"
      :can-log="details?.capabilities.logTime ?? false"
      @changed="reloadTask"
    />

    <ProjectBudgetPanel
      v-if="taskMeta.projectId && can('finance.hours.view')"
      :project-id="taskMeta.projectId"
      :task-id="taskApiId()"
    />

    <section v-if="remoteLoaded && taskMeta.parent" class="bg-white rounded-2xl shadow-card overflow-hidden">
      <div class="px-4 lg:px-6 py-4 flex items-center justify-between gap-3 border-b border-zinc-100">
        <h3 class="text-sm font-semibold tracking-tight">Родительская задача</h3>
        <NuxtLink :to="`/tasks/${taskMeta.parent.id}`" class="text-xs font-medium text-accent hover:text-accent/80 transition">Открыть →</NuxtLink>
      </div>
      <div class="px-4 lg:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2.5 min-w-0 flex-1">
          <TasksStatusChip
            :status="API_TO_STATUS[taskMeta.parent.status || 'PLANNED'] ?? 'planned'"
            :returned="taskMeta.parent.status === 'IN_PROGRESS' && Boolean(taskMeta.parent.reviewComment)"
          />
          <NuxtLink :to="`/tasks/${taskMeta.parent.id}`" class="text-sm font-medium hover:underline min-w-0 truncate">{{ taskMeta.parent.title }}</NuxtLink>
        </div>
        <span class="text-xs text-zinc-500 shrink-0">{{ taskMeta.parent.assignee?.name || 'Не назначен' }}</span>
      </div>
    </section>

    <section v-else class="bg-white rounded-2xl shadow-card overflow-hidden">
      <div class="px-4 lg:px-6 py-4 flex items-center justify-between gap-3">
        <div class="flex items-center gap-2 min-w-0">
          <h3 class="text-sm font-semibold tracking-tight">Подзадачи</h3>
          <span v-if="remoteLoaded && taskMeta.subtasks.length" class="text-xs text-zinc-500 tabular-nums">
            · {{ doneSubtasksCount }} из {{ taskMeta.subtasks.length }} приняты
          </span>
        </div>
        <AccessGate :allowed="canSubtask" :tip="SUBTASK_TIP">
          <button
            v-if="remoteLoaded"
            type="button"
            :disabled="!canSubtask"
            class="text-xs font-medium text-accent hover:text-accent/80 disabled:opacity-50 disabled:cursor-not-allowed transition"
            @click="subtaskFormOpen = !subtaskFormOpen"
          >{{ subtaskFormOpen ? 'Скрыть' : '+ Подзадача' }}</button>
          <NuxtLink
            v-else
            to="/tasks/new"
            :aria-disabled="canSubtask ? undefined : 'true'"
            :tabindex="canSubtask ? undefined : -1"
            class="text-xs text-zinc-500 hover:text-zinc-900 transition"
            :class="!canSubtask && 'opacity-50'"
          >+ Подзадача</NuxtLink>
        </AccessGate>
      </div>

      <form v-if="remoteLoaded && subtaskFormOpen" class="px-4 lg:px-6 py-4 border-t border-zinc-100 bg-zinc-50/70 space-y-3" @submit.prevent="createSubtask">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <UiField label="Название подзадачи" class="sm:col-span-2">
            <UInput v-model="subtaskDraft.title" placeholder="Что нужно сделать в рамках этой задачи" required />
          </UiField>
          <UiField label="Исполнитель">
            <USelect v-model="subtaskDraft.assigneeId" :options="[{ value: '', label: 'Не назначен' }, ...taskAssignees]" />
          </UiField>
          <div class="grid grid-cols-2 gap-3">
            <UiField label="Дедлайн">
              <UInput v-model="subtaskDraft.deadline" type="date" />
            </UiField>
            <UiField label="Оценка, ч">
              <UInput v-model="subtaskDraft.plannedHours" type="number" min="0" step="0.25" placeholder="2" />
            </UiField>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <UButton type="submit" size="xs" :loading="subtaskSaving" :disabled="subtaskSaving">Создать подзадачу</UButton>
          <UButton type="button" color="white" size="xs" @click="subtaskFormOpen = false">Отмена</UButton>
        </div>
      </form>

      <template v-if="remoteLoaded">
        <ul v-if="taskMeta.subtasks.length" class="divide-y divide-zinc-100 border-t border-zinc-100">
          <li v-for="sub in taskMeta.subtasks" :key="sub.id" class="px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-zinc-50/60 transition">
            <div class="flex items-center gap-2.5 min-w-0 flex-1">
              <TasksStatusChip :status="API_TO_STATUS[sub.status] ?? 'planned'" />
              <NuxtLink :to="`/tasks/${sub.id}`" class="text-sm font-medium hover:underline min-w-0 truncate">{{ sub.title }}</NuxtLink>
            </div>
            <div class="flex items-center gap-3 text-xs text-zinc-500 shrink-0 tabular-nums">
              <span>{{ sub.assignee?.name || 'Не назначен' }}</span>
              <span>{{ fmtH(sub.actualHours || 0) }}</span>
            </div>
          </li>
        </ul>
        <div v-else-if="!subtaskFormOpen" class="px-4 lg:px-6 py-4 border-t border-zinc-100 text-xs text-zinc-400">
          Подзадач пока нет.
        </div>
      </template>
      <ul v-else class="divide-y divide-zinc-100 border-t border-zinc-100">
        <li v-for="s in SUBTASKS" :key="s.title" class="px-4 lg:px-6 py-3 flex items-center justify-between gap-3 hover:bg-zinc-50/50 transition">
          <NuxtLink to="/tasks/1" class="text-sm font-medium hover:underline min-w-0 truncate">{{ s.title }}</NuxtLink>
          <span class="text-xs text-zinc-500 shrink-0">{{ s.note }}</span>
        </li>
      </ul>
    </section>

    <section id="comments" class="bg-white rounded-2xl shadow-card overflow-hidden flex flex-col">
      <div class="px-4 lg:px-6 py-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div>
          <h3 class="text-sm font-semibold tracking-tight">Комментарии <span class="ml-1 text-xs font-normal text-zinc-500 tabular-nums">{{ messages.length }}</span></h3>
          <p class="text-xs text-zinc-500 mt-0.5">Обсуждение, ход работ и списание времени. Сообщения с отметкой «В отчёте» попадают в отчёт месяца, в котором их добавили.</p>
        </div>
        <div v-if="inReport || details?.reports.length" class="flex flex-wrap gap-2 text-xs">
          <span v-if="inReport" class="text-emerald-700">Помечено для отчёта: {{ inReport }}</span>
          <NuxtLink v-for="report in details?.reports" :key="report.id" :to="`/reports/${report.id}`"
            class="rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700 hover:underline">{{ formatPlanMonth(report.month) }}</NuxtLink>
        </div>
      </div>

      <ul ref="feed" class="max-h-[380px] overflow-y-auto overscroll-contain pr-1 divide-y divide-zinc-100 border-t border-zinc-100 [scrollbar-width:thin]">
        <CommonFeedMessage v-for="c in all" :key="c.id" :c="c" :can-report="canReport" :highlighted="highlightedCommentId === c.id" @flip="flip" />
      </ul>

      <label class="my-2 flex items-center gap-2 text-xs text-zinc-600">
        <UToggle v-model="shareWithParticipants" aria-label="Показать всем участникам задачи" />
        Показать всем участникам задачи, включая подрядчика
      </label>
      <CommonRichComposer
        :can-write="canWrite"
        :show-report-toggle="true"
        :can-report="canReport"
        :show-time="true"
        :can-track="details?.capabilities.logTime ?? false"
        @send="onSend"
        @draft-hours="draftHours = $event"
      />
    </section>

    <template #aside>
      <section class="bg-white rounded-3xl p-5 shadow-card space-y-3">
        <h3 class="text-sm font-semibold">Участники</h3>
        <UButton v-if="can('task.create')" color="white" size="xs" @click="duplicateTask">Дублировать задачу</UButton>
        <p class="text-sm">Постановщик {{ reviewerName }}</p>
        <p v-if="details?.reporterNeedsReplacement || details?.assigneeNeedsReplacement" class="text-sm text-amber-800" role="status">
          {{ details.reporterNeedsReplacement ? 'Доступ постановщика отключён. ' : '' }}{{ details.assigneeNeedsReplacement ? 'Доступ исполнителя отключён. ' : '' }}Назначьте действующего участника.
        </p>
        <form v-if="canAssignTask" class="space-y-3" @submit.prevent="saveParticipants">
          <UiField label="Передать постановку"><USelect v-model="participants.reporterId" :options="candidateReporter" /></UiField>
          <UiField label="Соисполнители"><USelectMenu v-model="participants.collaboratorIds" :options="candidateCollaborators" multiple value-attribute="value" option-attribute="label" /></UiField>
          <UiField label="Наблюдатели"><USelectMenu v-model="participants.watcherIds" :options="candidateWatchers" multiple value-attribute="value" option-attribute="label" /></UiField>
          <UButton type="submit" color="white" :disabled="participantSaving" :loading="participantSaving">Сохранить участников</UButton>
        </form>
      </section>
      <section class="bg-white rounded-3xl p-5 shadow-card space-y-3">
        <h3 class="text-sm font-semibold text-zinc-900 tracking-tight">Проверка и приёмка</h3>
        <TasksStatusChip
          variant="select"
          :status="currentTaskStatus"
          :returned="isReturned"
          :interactive="canChangeStatus"
          :can-review="canReviewTask"
          :saving="statusUpdating"
          @change="changeTaskStatus"
        />
        <p class="text-xs text-zinc-500 leading-relaxed">{{ workflowHint }}</p>

        <button
          v-if="currentTaskStatus === 'planned'"
          type="button"
          :disabled="statusUpdating || !canChangeStatus"
          class="w-full h-9 rounded-full text-xs font-medium bg-[#0071e3] text-white hover:bg-[#0062c3] flex items-center justify-center transition disabled:opacity-50 disabled:cursor-not-allowed"
          @click="act('progress')"
        >Взять в работу</button>

        <button
          v-else-if="currentTaskStatus === 'progress'"
          type="button"
          :disabled="statusUpdating || !canSubmitTask"
          :title="!canSubmitTask ? 'Сдать работу может исполнитель' : undefined"
          class="w-full h-9 rounded-full text-xs font-medium bg-[#0071e3] text-white hover:bg-[#0062c3] flex items-center justify-center transition disabled:opacity-50 disabled:cursor-not-allowed"
          @click="act(canCompleteTask ? 'complete' : 'submit')"
        >{{ canCompleteTask ? 'Завершить задачу' : 'Сдать на проверку' }}</button>

        <div v-else-if="currentTaskStatus === 'review'" class="grid grid-cols-2 gap-2">
          <button
            type="button"
            :disabled="statusUpdating || !setter"
            :title="!setter ? `Принимает: ${reviewerName}` : undefined"
            class="w-full h-9 rounded-full text-xs font-medium bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 flex items-center justify-center transition disabled:opacity-50 disabled:cursor-not-allowed"
            @click="act('rework', $event)"
          >На доработку</button>
          <button
            type="button"
            :disabled="statusUpdating || !canAcceptTask"
            :title="!setter ? `Принимает: ${reviewerName}` : !canAcceptTask ? 'Сначала получите согласование клиента' : undefined"
            class="w-full h-9 rounded-full text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 flex items-center justify-center transition disabled:opacity-50 disabled:cursor-not-allowed"
            @click="act('accept')"
          >Принять</button>
        </div>

        <div v-else-if="currentTaskStatus === 'done'" class="space-y-2">
          <div class="w-full h-9 px-3 rounded-full bg-emerald-50 text-emerald-700 text-xs font-medium flex items-center justify-center gap-1.5">
            <svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M5 13l4 4L19 7" />
            </svg>
            <span>Работа принята</span>
          </div>

        </div>
      </section>

      <ProjectApprovalsPanel v-if="taskMeta.projectId && !hasRole(['contractor'])" :project-id="taskMeta.projectId"
        :task-id="taskApiId()" :task-status="taskMeta.lifecycleStatus" :reporter-id="details?.reporterId" @changed="reloadTask" />

      <section class="bg-white rounded-2xl shadow-card p-4 lg:p-6">
        <h3 class="text-sm font-semibold tracking-tight mb-3">Атрибуты</h3>
        <dl v-if="remoteLoaded" class="divide-y divide-zinc-100">
          <div class="flex items-center justify-between gap-3 py-2 text-xs">
            <dt class="text-zinc-500 shrink-0">Этап дорожной карты</dt>
            <dd class="text-right font-medium truncate max-w-[165px]" :class="roadmapStageTitle ? 'text-zinc-900' : 'text-zinc-400'">{{ roadmapStageTitle || '—' }}</dd>
          </div>
          <div class="flex items-center justify-between gap-3 py-2 text-xs">
            <dt class="text-zinc-500 shrink-0">Бизнес-процесс</dt>
            <dd class="text-right font-medium truncate max-w-[165px]" :class="taskMeta.categoryName && taskMeta.categoryName !== '—' ? 'text-zinc-900' : 'text-zinc-400'">
              {{ taskMeta.categoryName && taskMeta.categoryName !== '—' ? taskMeta.categoryName : '—' }}
            </dd>
          </div>
          <div
            v-if="taskMeta.categoryId && activeWorkflowSteps.length"
            ref="workflowPopoverRef"
            class="relative py-2.5 space-y-1.5 text-xs"
          >
            <dt class="text-zinc-500">Этап процесса</dt>
            <dd>
              <button
                v-if="details?.capabilities.workStep"
                type="button"
                :disabled="inlineAttrSaving"
                class="w-full h-9 rounded-full px-4 text-xs font-medium flex items-center justify-between gap-2 bg-zinc-50 hover:bg-zinc-100/80 text-zinc-900 border border-zinc-200/80 transition disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-zinc-50"
                title="Нажмите, чтобы сменить этап процесса"
                @click="workflowMenuOpen = !workflowMenuOpen; assigneeMenuOpen = false; deadlineMenuOpen = false"
              >
                <span class="inline-flex items-center gap-2 min-w-0">
                  <span class="w-2 h-2 rounded-full shrink-0" :style="{ backgroundColor: workflowDotColor(taskMeta.categoryColor) }" />
                  <span class="truncate">{{ taskMeta.workflowStatusName || activeWorkflowSteps[0]?.name || 'Этап' }}</span>
                </span>
                <svg class="w-3.5 h-3.5 text-zinc-400 shrink-0 transition-transform" :class="workflowMenuOpen && 'rotate-180'" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
                </svg>
              </button>
              <div
                v-else
                class="w-full h-9 rounded-full px-4 text-xs font-medium flex items-center gap-2 bg-zinc-50 border border-zinc-200/80 text-zinc-800 opacity-60 cursor-not-allowed"
              >
                <span class="w-2 h-2 rounded-full shrink-0" :style="{ backgroundColor: workflowDotColor(taskMeta.categoryColor) }" />
                <span class="truncate">{{ taskMeta.workflowStatusName || activeWorkflowSteps[0]?.name || '—' }}</span>
              </div>
              <div
                v-if="workflowMenuOpen"
                role="listbox"
                class="absolute left-0 right-0 top-full mt-1.5 z-30 w-full max-h-60 overflow-y-auto rounded-2xl bg-white shadow-pop border border-black/5 p-1.5 text-xs"
              >
                <button
                  v-for="step in activeWorkflowSteps"
                  :key="step.id"
                  type="button"
                  role="option"
                  :aria-selected="step.id === taskMeta.workflowStatusId"
                  class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left transition hover:bg-zinc-50"
                  :class="step.id === taskMeta.workflowStatusId ? 'bg-zinc-100 font-medium text-zinc-900' : 'text-zinc-700'"
                  @click="quickUpdateWorkflowStatus(step.id)"
                >
                  <span class="inline-flex items-center gap-2 min-w-0">
                    <span class="w-2 h-2 rounded-full shrink-0" :style="{ backgroundColor: workflowDotColor(taskMeta.categoryColor) }" />
                    <span class="truncate">{{ step.name }}</span>
                  </span>
                  <svg v-if="step.id === taskMeta.workflowStatusId" class="w-3.5 h-3.5 text-accent shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M5 13l4 4L19 7" />
                  </svg>
                </button>
              </div>
            </dd>
          </div>
          <div ref="assigneePopoverRef" class="relative flex items-center justify-between gap-3 py-2 text-xs">
            <dt class="text-zinc-500 shrink-0">Исполнитель</dt>
            <dd class="min-w-0">
              <button
                v-if="canAssignTask"
                type="button"
                :disabled="inlineAttrSaving"
                class="inline-flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-1.5 -mr-1.5 hover:bg-zinc-100 transition text-right disabled:opacity-60"
                title="Нажмите, чтобы назначить исполнителя"
                @click="assigneeMenuOpen = !assigneeMenuOpen; deadlineMenuOpen = false; workflowMenuOpen = false"
              >
                <span
                  v-if="taskMeta.assigneeId"
                  class="w-5 h-5 rounded-full bg-zinc-900 text-white text-[9px] font-semibold flex items-center justify-center shrink-0"
                >{{ assigneeInitials }}</span>
                <span class="truncate max-w-[140px]" :class="taskMeta.assigneeName ? 'font-medium text-zinc-900' : 'text-zinc-400'">
                  {{ taskMeta.assigneeName || 'Не назначен' }}
                </span>
                <svg class="w-3 h-3 text-zinc-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
                </svg>
              </button>
              <span v-else class="inline-flex items-center gap-1.5">
                <span
                  v-if="taskMeta.assigneeId"
                  class="w-5 h-5 rounded-full bg-zinc-900 text-white text-[9px] font-semibold flex items-center justify-center shrink-0"
                >{{ assigneeInitials }}</span>
                <span class="truncate max-w-[140px]" :class="taskMeta.assigneeName ? 'font-medium text-zinc-900' : 'text-zinc-400'">
                  {{ taskMeta.assigneeName || 'Не назначен' }}
                </span>
              </span>
              <div
                v-if="assigneeMenuOpen"
                class="absolute right-0 top-full mt-1 z-40 w-56 max-h-60 overflow-y-auto rounded-2xl bg-white shadow-pop ring-1 ring-black/10 p-1.5 text-xs"
              >
                <button
                  type="button"
                  class="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-left transition hover:bg-zinc-50"
                  :class="!taskMeta.assigneeId ? 'bg-zinc-100 font-medium text-zinc-900' : 'text-zinc-500'"
                  @click="quickUpdateAssignee('')"
                >
                  <span>Не назначен</span>
                </button>
                <button
                  v-for="person in projectAssigneeOptions"
                  :key="person.value"
                  type="button"
                  class="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-left transition hover:bg-zinc-50"
                  :class="person.value === taskMeta.assigneeId ? 'bg-zinc-100 font-medium text-zinc-900' : 'text-zinc-700'"
                  @click="quickUpdateAssignee(person.value)"
                >
                  <span class="truncate">{{ person.label }}</span>
                  <svg v-if="person.value === taskMeta.assigneeId" class="w-3.5 h-3.5 text-accent shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M5 13l4 4L19 7" />
                  </svg>
                </button>
              </div>
            </dd>
          </div>
          <div ref="deadlinePopoverRef" class="relative flex items-center justify-between gap-3 py-2 text-xs">
            <dt class="text-zinc-500 shrink-0">Срок</dt>
            <dd>
              <button
                v-if="canChangeDeadline"
                type="button"
                :disabled="inlineAttrSaving"
                class="inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 -mr-1.5 tabular-nums hover:bg-zinc-100 transition disabled:opacity-60"
                :class="deadlineDisplay.tone === 'over' ? 'text-red-600 font-medium' : deadlineDisplay.tone === 'soon' ? 'text-amber-600 font-medium' : deadlineDisplay.tone === 'none' ? 'text-zinc-400' : 'text-zinc-900 font-medium'"
                title="Нажмите, чтобы изменить срок"
                @click="openDeadlinePicker"
              >
                <span>{{ deadlineDisplay.text }}</span>
              </button>
              <span
                v-else
                class="tabular-nums"
                :class="deadlineDisplay.tone === 'over' ? 'text-red-600 font-medium' : deadlineDisplay.tone === 'soon' ? 'text-amber-600 font-medium' : deadlineDisplay.tone === 'none' ? 'text-zinc-400' : 'text-zinc-900 font-medium'"
              >{{ deadlineDisplay.text }}</span>
              <div
                v-if="deadlineMenuOpen"
                class="absolute right-0 top-full mt-1 z-40 w-56 rounded-2xl bg-white shadow-pop ring-1 ring-black/10 p-3 space-y-2.5 text-xs"
              >
                <input
                  v-model="inlineDeadlineDraft"
                  type="date"
                  class="w-full h-8 px-2.5 rounded-xl border border-black/10 bg-zinc-50 text-xs text-zinc-900 focus:bg-white focus:border-accent focus:outline-none"
                >
                <div class="flex items-center justify-between gap-2">
                  <button
                    v-if="taskMeta.deadline"
                    type="button"
                    class="text-[11px] text-zinc-500 hover:text-red-600 transition"
                    @click="quickUpdateDeadline('')"
                  >Сбросить</button>
                  <span v-else />
                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      class="px-2.5 py-1 rounded-lg text-[11px] text-zinc-600 hover:bg-zinc-100 transition"
                      @click="deadlineMenuOpen = false"
                    >Отмена</button>
                    <button
                      type="button"
                      class="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#0071e3] text-white hover:bg-[#0062c3] transition"
                      @click="quickUpdateDeadline(inlineDeadlineDraft)"
                    >Сохранить</button>
                  </div>
                </div>
              </div>
            </dd>
          </div>
          <div class="flex items-center justify-between gap-3 py-2 text-xs">
            <dt class="text-zinc-500 shrink-0">Проект</dt>
            <dd class="min-w-0 text-right">
              <NuxtLink :to="`/projects/${taskMeta.projectId}`" class="font-medium text-zinc-900 hover:text-accent hover:underline truncate block max-w-[160px]">{{ taskMeta.projectName }}</NuxtLink>
            </dd>
          </div>
          <div class="flex items-center justify-between gap-3 py-2 text-xs">
            <dt class="text-zinc-500 shrink-0">Месяц плана</dt>
            <dd class="text-right font-medium text-zinc-900">{{ formatPlanMonth(taskMeta.planMonth) }}</dd>
          </div>
          <div class="flex items-center justify-between gap-3 py-2 text-xs">
            <dt class="text-zinc-500 shrink-0">Постановщик</dt>
            <dd class="text-right font-medium text-zinc-900">{{ taskMeta.creatorName || '—' }}</dd>
          </div>
        </dl>
        <dl v-else class="space-y-3 text-sm">
          <div class="flex justify-between gap-3">
            <dt class="text-zinc-500">Проект</dt>
            <dd><NuxtLink to="/tasks?projectId=holod" class="hover:underline">Холод</NuxtLink></dd>
          </div>
          <div class="flex justify-between gap-3">
            <dt class="text-zinc-500">Месяц плана</dt>
            <dd class="text-right tabular-nums">Июнь 2025</dd>
          </div>
          <div class="flex justify-between gap-3">
            <dt class="text-zinc-500">Бизнес-процесс</dt>
            <dd class="text-right">Аудит</dd>
          </div>
          <div class="flex justify-between gap-3">
            <dt class="text-zinc-500">Постановщик</dt>
            <dd><NuxtLink to="/tasks?executor=petrov" class="hover:underline">А. Петров</NuxtLink></dd>
          </div>
        </dl>
      </section>

      <section class="bg-white rounded-2xl shadow-card p-4 lg:p-6">
        <h3 class="text-sm font-semibold tracking-tight mb-4">История</h3>
        <ul class="space-y-4 text-sm">
          <li v-for="h in visibleHistory" :key="h.id" class="flex gap-3">
            <span class="w-1.5 h-1.5 rounded-full mt-2 shrink-0" :class="h.dot" />
            <div>
              <div class="text-zinc-500 text-xs tabular-nums">{{ h.time }}</div>
              <div class="text-zinc-700">{{ h.text }}</div>
            </div>
          </li>
        </ul>
        <button
          v-if="history.length > 5"
          type="button"
          class="w-full pt-2 mt-2 border-t border-zinc-100 text-xs font-medium text-zinc-500 hover:text-zinc-900 flex items-center justify-center gap-1 transition"
          @click="isHistoryExpanded = !isHistoryExpanded"
        >
          <span v-if="!isHistoryExpanded">Показать всю историю ({{ history.length }}) ▾</span>
          <span v-else>Свернуть историю ▴</span>
        </button>
      </section>
    </template>

    <TaskReasonPopover ref="reasonPop" />
  </PageSplit>
  <PageRegistry v-else title="Задача">
    <p v-if="detailError" role="alert" class="text-sm text-red-700">{{ detailError }}</p>
    <p v-else role="status" class="text-sm text-zinc-500">Загружаем задачу…</p>
  </PageRegistry>

</template>
