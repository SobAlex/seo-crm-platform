<script setup lang="ts">
import { registryBinding, useRegistryContext, useRegistryPreferences, useRegistryRows } from '~/composables/useRegistryPreferences'
// tasks.html → Сетка 1 (Registry): строка 1 — личный фокус и вид (Доска / Список), строка 2 — фильтры и поиск.
// Доска по глобальным статусам или по этапам выбранного направления, список с группами по статусам и массовым переводом.
import {
  API_TO_STATUS, DIRS, FLAGS, STATUSES, STATUS_NAME, STATUS_TO_API,
  displayPersonName, isFlag, personName, stepsOf,
  type BoardTask, type DirId, type TaskFlag, type TaskFocus, type TaskStatus, type TaskSubtaskSummary
} from '~/types/tasks'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist', 'contractor'] })
useHead({ title: 'Задачи — SEO Control' })

const auth = useAuth()
const { can, hasRole, role, user, isLead, seesWorkspace } = useRole()
const notify = useNotify()
const route = useRoute()
const router = useRouter()

interface WorkflowStageItem { id: string; name: string; sortOrder: number; isInitial: boolean; isDone: boolean }
interface WorkflowCategoryItem { id: string; name: string; color: string; sortOrder: number; statuses: string[]; statusItems?: WorkflowStageItem[] }

const tasks = ref<BoardTask[]>([])
const workflows = ref<WorkflowCategoryItem[]>([])
const projectsList = ref<{ id: string; name: string }[]>([])
const membersList = ref<{ id: string; name: string }[]>([])
const tasksLoaded = ref(false)

const STATUS_DOT: Record<TaskStatus, string> = {
  planned: 'bg-zinc-400', progress: 'bg-blue-600', review: 'bg-amber-500', waiting: 'bg-sky-500', done: 'bg-emerald-500'
}
const NAMED_HEX: Record<string, string> = {
  sky: '#0ea5e9', indigo: '#6366f1', violet: '#8b5cf6', emerald: '#10b981',
  teal: '#14b8a6', amber: '#f59e0b', orange: '#f97316', pink: '#ec4899',
  rose: '#f43f5e', blue: '#3b82f6', cyan: '#06b6d4', slate: '#64748b', zinc: '#71717a'
}
function hexColor(raw?: string | null) {
  if (!raw) return '#64748b'
  return raw.startsWith('#') ? raw : (NAMED_HEX[raw] ?? '#64748b')
}

const me = computed(() => auth.user.value?.id || user.value.id)
const isContractor = computed(() => role.value === 'contractor')
const createTip = 'Подрядчик работает только с назначенными задачами'
const canCreate = computed(() => can('task.create') && !hasRole(['contractor']))

// Состояние тулбара: двусторонняя синхронизация с URL-параметрами (?view= ?focus= ?projectId= ?processId= ?stageId= ?assigneeId= ?search=).
const qs = (k: string) => (typeof route.query[k] === 'string' ? (route.query[k] as string) : '')
const focus = ref<TaskFocus>(isContractor.value ? 'exec' : 'all')
const mode = ref<'board' | 'list'>('board')
const project = ref('')
const direction = ref('')
const workflowStageFilter = ref('')
const assignee = ref('')
const q = ref('')
const flag = ref<TaskFlag | ''>('')
const work = ref('')
const collapsed = ref<TaskStatus[]>(['done'])
const collapsedParents = ref<Array<number | string>>([])
const selected = ref<Array<number | string>>([])
let syncingFromRoute = false

const activeWorkflow = computed(() => workflows.value.find(w => w.id === direction.value) ?? null)

watch(direction, () => {
  if (!syncingFromRoute) workflowStageFilter.value = ''
}, { flush: 'sync' })

function readQuery() {
  syncingFromRoute = true
  try {
    const viewParam = qs('view')
    if (viewParam === 'list' || viewParam === 'board') mode.value = viewParam
    const focusParam = qs('focus')
    if (!isContractor.value && (focusParam === 'all' || focusParam === 'exec' || focusParam === 'set')) {
      focus.value = focusParam
    }
    project.value = qs('projectId') || qs('project')
    direction.value = qs('processId') || qs('direction')
    workflowStageFilter.value = qs('stageId') || qs('workflowStatusId')
    assignee.value = qs('assigneeId') || qs('executor')
    q.value = qs('search')
    const flagParam = qs('flag') || (isFlag(viewParam) ? viewParam : '')
    flag.value = isFlag(flagParam) ? flagParam : ''
    work.value = /^[a-z\d_-]{4,80}$/i.test(qs('work')) ? qs('work') : ''
  } finally {
    syncingFromRoute = false
  }
}
watch(() => route.query, readQuery)
q.value = qs('search')

function buildQueryFromState(): Record<string, string> {
  const next: Record<string, string> = {}
  if (mode.value === 'list') next.view = 'list'
  if (!isContractor.value && focus.value !== 'all') next.focus = focus.value
  if (project.value) next.projectId = project.value
  if (direction.value) next.processId = direction.value
  if (direction.value && direction.value !== '__none__' && workflowStageFilter.value) next.stageId = workflowStageFilter.value
  if (pickPeople.value && assignee.value) next.assigneeId = assignee.value
  const search = q.value.trim()
  if (search) next.search = search
  if (flag.value) next.flag = flag.value
  if (work.value) next.work = work.value
  return next
}

function syncUrlQuery() {
  if (syncingFromRoute || !import.meta.client) return
  const next = buildQueryFromState()
  const currentEntries = Object.entries(route.query)
    .filter(([, v]) => typeof v === 'string' && v.length > 0)
    .sort(([a], [b]) => a.localeCompare(b))
  const nextEntries = Object.entries(next).sort(([a], [b]) => a.localeCompare(b))
  if (JSON.stringify(currentEntries) === JSON.stringify(nextEntries)) return
  void router.replace({ query: next })
}

const listColumns = [{ key: 'select', label: 'Выбор', required: true }, { key: 'name', label: 'Задача', required: true },
  { key: 'project', label: 'Проект' }, { key: 'assignee', label: 'Исполнитель' }, { key: 'deadline', label: 'Дедлайн' }]
const preferences = useRegistryPreferences('tasks', { columns: listColumns,
  mode: registryBinding(mode as Ref<string>, 'view', value => value === 'list' || value === 'board'),
  filters: {
    focus: registryBinding(focus as Ref<string>, 'focus', value => !isContractor.value && ['all', 'exec', 'set'].includes(value)),
    projectId: registryBinding(project, route.query.projectId ? 'projectId' : route.query.project ? 'project' : 'projectId'),
    processId: registryBinding(direction, route.query.processId ? 'processId' : route.query.direction ? 'direction' : 'processId'),
    stageId: registryBinding(workflowStageFilter, route.query.stageId ? 'stageId' : route.query.workflowStatusId ? 'workflowStatusId' : 'stageId'),
    assigneeId: registryBinding(assignee, route.query.assigneeId ? 'assigneeId' : route.query.executor ? 'executor' : 'assigneeId'),
    flag: registryBinding(flag as Ref<string>, isFlag(qs('view')) ? 'view' : 'flag', value => !value || isFlag(value)),
    work: registryBinding(work, 'work', value => !value || /^[a-z\d_-]{4,80}$/i.test(value))
  }
})
const { visibleColumns: listColumnOrder, sort: listSort, pageSize, widths } = preferences

const taskError = ref('')
async function loadTasks() {
  taskError.value = ''
  tasksLoaded.value = false
  try {
    const [rows, wfRows, prjRows, memRows] = await Promise.all([
      crmFetch<Array<{
        id: string
        title: string
        projectId: string
        projectName: string
        creatorId: string | null
        creatorName?: string
        categoryId: string | null
        categoryName: string | null
        categoryColor: string | null
        workflowStatusId: string | null
        workflowStatusName: string | null
        workflowStatusOrder: number | null
        status: string
        assigneeId: string | null
        assigneeName: string
        assignee?: { id: string; name: string } | null
        parentId?: string | null
        parent?: { id: string; title: string } | null
        subtasks?: TaskSubtaskSummary[]
        deadline: string | null
        isInReport: boolean
        roadmapItemId?: string | null
        reportCommentsCount?: number
        actualHours?: number
        reviewComment?: string | null
      }>>('/api/tasks', { credentials: 'include' }),
      crmFetch<WorkflowCategoryItem[]>('/api/templates/workflows', { credentials: 'include' }),
      crmFetch<Array<{ id: string; name: string }>>('/api/projects', { credentials: 'include' }),
      crmFetch<Array<{ id: string; name: string }>>('/api/members', { credentials: 'include' })
    ])
    workflows.value = wfRows
    projectsList.value = prjRows
    membersList.value = memRows
    tasks.value = rows.map(row => {
      const status = API_TO_STATUS[row.status] ?? 'planned'
      const resolvedAssigneeName = row.assignee?.name || row.assigneeName || ''
      return {
        id: row.id,
        title: row.title,
        project: row.projectId,
        projectLabel: row.projectName,
        dir: row.categoryId ?? null,
        dirName: row.categoryName,
        dirColor: row.categoryColor,
        workflowStatusId: row.workflowStatusId,
        workflowStatusName: row.workflowStatusName,
        assignee: row.assigneeId || '',
        assigneeName: resolvedAssigneeName,
        co: [],
        work: row.roadmapItemId ?? undefined,
        creator: row.creatorId || '',
        creatorName: row.creatorName || '',
        acceptor: '',
        status,
        stage: row.workflowStatusOrder ?? null,
        due: row.deadline ? row.deadline.slice(0, 10) : null,
        dueAt: row.deadline,
        report: row.isInReport,
        reportCommentsCount: row.reportCommentsCount ?? 0,
        returned: status === 'progress' && Boolean(row.reviewComment),
        reviewComment: row.reviewComment ?? null,
        parentId: row.parentId ?? null,
        parent: row.parent ?? null,
        subtasks: row.subtasks ?? [],
        actualHours: row.actualHours ?? 0
      }
    })
  } catch (error) {
    taskError.value = apiErrorMessage(error)
  } finally {
    tasksLoaded.value = true
  }
}
onMounted(loadTasks)
watch(isContractor, c => { if (c) focus.value = 'exec' })
watch([mode, focus, project, direction, workflowStageFilter, assignee, q, flag, work], syncUrlQuery, { flush: 'post' })
const { confirm } = useConfirm()
async function removeTask(task: BoardTask) {
  if (!(await confirm({ title: 'Удалить задачу?', text: task.title, ok: 'Удалить', toast: false }))) return
  try {
    await crmFetch(`/api/tasks/${task.id}`, { method: 'DELETE', credentials: 'include' })
    tasks.value = tasks.value.filter(row => row.id !== task.id)
    notify('Задача удалена', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

const canDeleteTask = (t: BoardTask) => can('task.delete', { isAuthor: t.creator === me.value })

// Фильтрация: видимость по роли (при авторизации сервер уже фильтрует выдачу), фокус и фильтры тулбара.
const isExec = (t: BoardTask) => t.assignee === me.value || t.co.includes(me.value) || (isContractor.value && Boolean(t.projectLabel))
const visibleToMe = (t: BoardTask) => {
  if (auth.user.value) return true
  if (!seesWorkspace() && !user.value.projects.includes(t.project)) return false
  return !isContractor.value || isExec(t)
}
const pickPeople = computed(() => focus.value === 'all' && !isContractor.value && ['owner', 'seo_head', 'mgr_head', 'account_manager'].includes(role.value))
const personal = computed(() => isContractor.value || focus.value === 'exec' || focus.value === 'set')

function matches(t: BoardTask, f: TaskFocus) {
  if (!visibleToMe(t)) return false
  if (f === 'exec' && !isExec(t)) return false
  if (f === 'set' && !(t.creator === me.value && t.assignee !== me.value)) return false
  if (project.value && t.project !== project.value) return false
  if (direction.value === '__none__' && t.dir) return false
  if (direction.value && direction.value !== '__none__' && t.dir !== direction.value) return false
  if (activeWorkflow.value && workflowStageFilter.value && t.workflowStatusId !== workflowStageFilter.value) return false
  if (pickPeople.value && assignee.value && t.assignee !== assignee.value && !t.co.includes(assignee.value)) return false
  const needle = q.value.trim().toLowerCase()
  if (needle && !t.title.toLowerCase().includes(needle)) return false
  if (flag.value && !FLAGS[flag.value][1](t)) return false
  if (work.value && t.work !== work.value) return false
  return true
}
const current = computed(() => tasks.value.filter(t => matches(t, focus.value)))

const projectOptions = computed(() => {
  const map = new Map<string, string>()
  for (const p of projectsList.value) map.set(p.id, p.name)
  for (const t of tasks.value) if (t.project && t.projectLabel && !map.has(t.project)) map.set(t.project, t.projectLabel)
  return [{ value: '', label: 'Все проекты' }, ...[...map.entries()].map(([value, label]) => ({ value, label }))]
})
const directionOptions = computed(() => [
  { value: '', label: 'Все бизнес-процессы' },
  { value: '__none__', label: 'Без бизнес-процесса' },
  ...workflows.value.map(w => ({ value: w.id, label: w.name }))
])
const workflowStageOptions = computed(() => {
  const wf = activeWorkflow.value
  if (!wf) return []
  const items = wf.statusItems?.length ? wf.statusItems : []
  return [{ value: '', label: 'Все этапы' }, ...items.map(s => ({ value: s.id, label: s.name }))]
})
const assigneeOptions = computed(() => {
  const map = new Map<string, string>()
  for (const m of membersList.value) map.set(m.id, m.name + (m.id === me.value ? ' (я)' : ''))
  for (const t of tasks.value) if (t.assignee && t.assigneeName && !map.has(t.assignee)) map.set(t.assignee, t.assigneeName)
  return [{ value: '', label: 'Вся команда' }, ...[...map.entries()].map(([value, label]) => ({ value, label }))]
})
watch([workflows, projectsList], () => {
  if (direction.value && direction.value !== '__none__' && workflows.value.length && !workflows.value.some(w => w.id === direction.value)) {
    direction.value = ''
    workflowStageFilter.value = ''
  } else if (workflowStageFilter.value && activeWorkflow.value && !(activeWorkflow.value.statusItems ?? []).some(s => s.id === workflowStageFilter.value)) {
    workflowStageFilter.value = ''
  }
})
const assigneeValue = computed({
  get: () => (personal.value ? me.value : assignee.value),
  set: v => { assignee.value = v }
})
const assigneeTip = computed(() => isContractor.value
  ? 'Подрядчик видит только назначенные на него задачи'
  : (personal.value ? 'Исполнитель уже задан этой вкладкой' : 'Фильтр команды доступен владельцу, руководителям и менеджеру проекта'))

const focusOptions = computed(() => [
  { value: 'all', label: 'Все задачи', count: tasks.value.filter(t => matches(t, 'all')).length, disabled: isContractor.value, tip: isContractor.value ? 'Подрядчик видит только задачи, где он исполнитель' : undefined },
  { value: 'exec', label: 'Я исполнитель', count: tasks.value.filter(t => matches(t, 'exec')).length },
  { value: 'set', label: 'Я постановщик', count: tasks.value.filter(t => matches(t, 'set')).length, disabled: isContractor.value, tip: isContractor.value ? 'Подрядчик не ставит задачи другим' : undefined }
])
const modeOptions = [{ value: 'board', label: 'Доска' }, { value: 'list', label: 'Список' }]

const dirty = computed(() => !!(project.value || direction.value || workflowStageFilter.value || assignee.value || q.value || flag.value || work.value))
function resetFilters() {
  project.value = ''
  direction.value = ''
  workflowStageFilter.value = ''
  assignee.value = ''
  q.value = ''
  flag.value = ''
  work.value = ''
}

type SortField = 'title' | 'project' | 'assignee' | 'due'
const sortBy = computed<SortField | null>(() => {
  const key = listSort.value?.key
  return key === 'name' ? 'title' : key === 'deadline' ? 'due' : key === 'project' || key === 'assignee' ? key : null
})
const sortDir = computed(() => listSort.value?.direction ?? 'asc')
function compareTasks(a: BoardTask, b: BoardTask, field: SortField, dir: 'asc' | 'desc'): number {
  let cmp = 0
  if (field === 'title') cmp = a.title.localeCompare(b.title, 'ru')
  else if (field === 'project') cmp = (a.projectLabel || '').localeCompare(b.projectLabel || '', 'ru')
  else if (field === 'assignee') cmp = displayPersonName(a.assignee, a.assigneeName).localeCompare(displayPersonName(b.assignee, b.assigneeName), 'ru')
  else if (field === 'due') cmp = (a.due || '9999-12-31').localeCompare(b.due || '9999-12-31')
  return dir === 'asc' ? cmp : -cmp
}

const EMPTY: Record<TaskFocus, string> = {
  all: 'Задач по выбранным фильтрам нет',
  exec: 'Задач, где вы исполнитель или соисполнитель, по этим фильтрам нет',
  set: 'Задач, которые вы поставили другим, по этим фильтрам нет'
}

// Доска: колонки статусов или этапов выбранного направления.
const COL = 'w-[82vw] sm:w-[320px] lg:w-auto lg:min-w-0 shrink-0 snap-start rounded-2xl bg-black/[0.04] p-2 flex flex-col'
interface Column { key: string; title: string; dot: string; dotStyle?: string; items: BoardTask[]; local: boolean; add: boolean }
const columns = computed<Column[]>(() => {
  const wf = activeWorkflow.value
  if (wf) {
    const color = hexColor(wf.color)
    const statusItems = wf.statusItems?.length
      ? wf.statusItems
      : wf.statuses.map((name, i) => ({ id: `idx:${i}`, name, sortOrder: i, isInitial: i === 0, isDone: i === wf.statuses.length - 1 }))
    return statusItems.map((st, i) => ({
      key: `wf:${st.id}`,
      title: st.name,
      dot: '',
      dotStyle: color,
      local: true,
      add: i === 0,
      items: current.value.filter(t => t.workflowStatusId === st.id || (!t.workflowStatusId && i === 0))
    }))
  }
  return STATUSES.map(s => ({
    key: s.id, title: s.board || s.name, dot: STATUS_DOT[s.id], local: false, add: s.id === 'planned',
    items: current.value.filter(t => t.status === s.id)
  }))
})

// Список: дерево подзадач внутри групп по статусам, сортировка, выбор строк и массовый перевод.
const visibleIds = computed(() => new Set(current.value.map(t => t.id)))
const allTasksById = computed(() => new Map(tasks.value.map(t => [t.id, t])))

const childrenMap = computed(() => {
  const map = new Map<number | string, BoardTask[]>()
  for (const parent of tasks.value) {
    const result: BoardTask[] = []
    const seen = new Set<number | string>()
    for (const sub of parent.subtasks ?? []) {
      seen.add(sub.id)
      const full = allTasksById.value.get(sub.id)
      if (full) {
        result.push(full)
      } else {
        const subStatus = API_TO_STATUS[sub.status] ?? 'planned'
        result.push({
          id: sub.id,
          title: sub.title,
          project: parent.project,
          projectLabel: parent.projectLabel,
          dir: sub.categoryId ?? null,
          dirName: sub.categoryName ?? null,
          dirColor: sub.categoryColor ?? null,
          workflowStatusId: sub.workflowStatusId ?? null,
          workflowStatusName: sub.workflowStatusName ?? null,
          assignee: sub.assignee?.id || '',
          assigneeName: sub.assignee?.name || '',
          co: [],
          creator: '',
          acceptor: '',
          status: subStatus,
          stage: null,
          due: sub.deadline ? String(sub.deadline).slice(0, 10) : null,
          dueAt: sub.deadline ?? null,
          report: Boolean(sub.isInReport),
          reportCommentsCount: sub.reportCommentsCount ?? 0,
          returned: subStatus === 'progress' && Boolean(sub.reviewComment),
          reviewComment: sub.reviewComment ?? null,
          parentId: String(parent.id),
          parent: { id: String(parent.id), title: parent.title },
          subtasks: [],
          actualHours: sub.actualHours ?? 0
        })
      }
    }
    for (const t of tasks.value) {
      if (t.parentId === parent.id && !seen.has(t.id)) {
        seen.add(t.id)
        result.push(t)
      }
    }
    if (sortBy.value) {
      const field = sortBy.value
      const dir = sortDir.value
      result.sort((a, b) => compareTasks(a, b, field, dir))
    }
    if (result.length) map.set(parent.id, result)
  }
  return map
})

function subtaskStatsFor(t: BoardTask): { done: number; total: number } | null {
  if (t.subtasks?.length) {
    return { done: t.subtasks.filter(s => s.status === 'DONE').length, total: t.subtasks.length }
  }
  const kids = childrenMap.value.get(t.id)
  if (!kids?.length) return null
  return { done: kids.filter(k => k.status === 'done').length, total: kids.length }
}

function toggleParent(id: number | string) {
  collapsedParents.value = collapsedParents.value.includes(id)
    ? collapsedParents.value.filter(x => x !== id)
    : [...collapsedParents.value, id]
}

const groupsBeforePaging = computed(() => {
  return STATUSES
    .map(s => {
      const items = current.value.filter(t => t.status === s.id && !(t.parentId && visibleIds.value.has(t.parentId)))
      if (sortBy.value) {
        const field = sortBy.value
        const dir = sortDir.value
        items.sort((a, b) => compareTasks(a, b, field, dir))
      }
      return { ...s, dot: STATUS_DOT[s.id], items }
    })
    .filter(g => g.items.length)
})
const groupRoots = computed(() => groupsBeforePaging.value.flatMap(group => group.items))
const { paged: pageRoots, page, pages, start: pageStart } = useRegistryRows(groupRoots, pageSize, ref(undefined))
useRegistryContext('tasks', q, page, pages, tasksLoaded)
const groups = computed(() => {
  const ids = new Set(pageRoots.value.map(task => task.id))
  return groupsBeforePaging.value.map(group => ({ ...group, items: group.items.filter(task => ids.has(task.id)) }))
    .filter(group => group.items.length)
})
function toggleGroup(id: TaskStatus) {
  collapsed.value = collapsed.value.includes(id) ? collapsed.value.filter(x => x !== id) : [...collapsed.value, id]
}
watch(current, list => {
  const ids = list.map(t => t.id)
  selected.value = selected.value.filter(id => ids.includes(id))
})
const allChecked = computed(() => selected.value.length > 0 && selected.value.length === current.value.length)
const someChecked = computed(() => selected.value.length > 0 && selected.value.length < current.value.length)
function toggleAll(on: boolean) {
  selected.value = on ? current.value.map(t => t.id) : []
}
function toggleRow(id: number | string, on: boolean) {
  selected.value = on ? [...selected.value, id] : selected.value.filter(x => x !== id)
}

// Перемещение задач. Порученную задачу принимает постановщик (или руководитель/менеджер), принять можно только с проверки.
// Перенос в «В работе» ставит первый этап направления, в «Принята» — финальный; промежуточные этапы сохраняются.
const canAccept = (t: BoardTask) => can('task.review') && (isLead.value || role.value === 'account_manager' || t.creator === me.value)
const acceptorName = (t: BoardTask) => (t.acceptor ? personName(t.acceptor) : 'постановщик')
const fail = (msg: string) => { notify(msg, 'error'); return false }

async function moveGlobal(t: BoardTask, to: TaskStatus, quiet = false): Promise<boolean> {
  const from = t.status
  if (from === to) return false
  if (from === 'done') return fail('Принятые задачи не перемещаются')
  const acceptable = canAccept(t)
  if (to === 'done') {
    if (!acceptable) return fail('Порученную задачу принимает постановщик' + (t.acceptor ? ' — ' + personName(t.acceptor) : ''))
    if (from !== 'review') return fail('Сначала задачу нужно передать на проверку')
  }
  if (from === 'review' && to !== 'done' && !acceptable) return fail('Вернуть из проверки может постановщик')

  const prevStatus = t.status
  const prevReturned = t.returned
  const prevStage = t.stage
  const prevWait = t.wait
  const prevReviewDays = t.reviewDays

  const s = stepsOf(t)
  t.status = to
  t.returned = from === 'review' && to === 'progress'
  if (to === 'planned') t.stage = null
  if (to === 'progress' && t.stage == null && s) t.stage = 0
  if ((to === 'review' || to === 'waiting') && t.stage == null && s) t.stage = 0
  if (to === 'done' && s) t.stage = s.length - 1
  if (to === 'waiting') t.wait = 0
  if (to === 'review') t.reviewDays = 0

  try {
    if (typeof t.id === 'string' && t.id) {
      await crmFetch(`/api/tasks/${t.id}/status`, {
        method: 'PATCH',
        credentials: 'include',
        body: { status: STATUS_TO_API[to] }
      })
    }
    if (!quiet) {
      let msg = '«' + t.title + '» → ' + STATUS_NAME[to]
      if (to === 'review') msg += ' · принимает ' + acceptorName(t)
      if (t.returned) msg = '«' + t.title + '» отправлена на доработку · исполнитель уведомлён'
      notify(msg, t.returned ? 'warning' : (to === 'done' ? 'success' : undefined))
    }
    return true
  } catch (error) {
    t.status = prevStatus
    t.returned = prevReturned
    t.stage = prevStage
    t.wait = prevWait
    t.reviewDays = prevReviewDays
    if (!quiet) notify(apiErrorMessage(error), 'error')
    return false
  }
}

function moveWorkflowStage(t: BoardTask, statusId: string) {
  const wf = activeWorkflow.value
  if (!wf || !statusId || statusId.startsWith('idx:')) return
  const st = wf.statusItems?.find(s => s.id === statusId)
  if (!st || t.workflowStatusId === st.id) return
  t.workflowStatusId = st.id
  t.workflowStatusName = st.name
  void crmFetch(`/api/tasks/${t.id}`, {
    method: 'PUT',
    credentials: 'include',
    body: { categoryId: wf.id, workflowStatusId: st.id }
  }).then(() => {
    notify(`«${t.title}» → ${wf.name} · ${st.name}`, 'success')
  }).catch((error) => {
    notify(apiErrorMessage(error), 'error')
  })
}

function moveLocal(t: BoardTask, i: number): boolean {
  const s = stepsOf(t)
  if (!s || !t.dir || !(t.dir in DIRS)) return false
  const last = s.length - 1
  const stage = t.stage == null ? 0 : t.stage
  if (t.status === 'done') return fail('Принятые задачи не перемещаются')
  if (stage === i && !(i === last && t.status !== 'review')) return false
  const acceptable = canAccept(t)
  const label = DIRS[t.dir as DirId].short + ' · ' + s[i]
  if (i === last) {
    if (t.status === 'review') {
      if (!acceptable) return fail('Принимает ' + acceptorName(t) + ' — задача уже на проверке')
      t.status = 'done'; t.stage = last; t.returned = false
      notify('«' + t.title + '» принята · ' + label, 'success')
      return true
    }
    t.status = 'review'; t.stage = last; t.returned = false; t.reviewDays = 0
    notify('«' + t.title + '» → ' + label + ' · передана на проверку, принимает ' + acceptorName(t))
    return true
  }
  if (t.status === 'review') {
    if (!acceptable) return fail('Вернуть из проверки может постановщик')
    t.status = 'progress'; t.returned = true; t.stage = i
    notify('«' + t.title + '» отправлена на доработку · ' + label, 'warning')
    return true
  }
  if (t.status === 'planned') t.status = 'progress'
  t.stage = i
  notify('«' + t.title + '» → ' + label)
  return true
}

// Перетаскивание карточек между колонками.
const draggedId = ref<number | string | null>(null)
const fadedId = ref<number | string | null>(null)
const hoverZone = ref('')
function onDragStart(e: DragEvent, t: BoardTask) {
  draggedId.value = t.id
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', String(t.id))
  }
  setTimeout(() => { fadedId.value = t.id }, 0)
}
function onDragEnd() {
  draggedId.value = null
  fadedId.value = null
  hoverZone.value = ''
}
function onDragOver(e: DragEvent, key: string) {
  if (draggedId.value == null) return
  e.preventDefault()
  hoverZone.value = key
}
function onDrop(e: DragEvent, key: string) {
  const t = tasks.value.find(x => x.id === draggedId.value)
  if (!t) return
  e.preventDefault()
  onDragEnd()
  if (key.startsWith('wf:')) moveWorkflowStage(t, key.slice(3))
  else if (key.startsWith('stage:')) moveLocal(t, +key.slice(6))
  else void moveGlobal(t, key as TaskStatus)
}

// Массовый перевод выбранных задач в статус.
const bulkTo = ref('')
const bulkOptions = STATUSES.map(s => ({ value: s.id, label: s.name }))
watch(bulkTo, async to => {
  if (!to) return
  const status = to as TaskStatus
  const picked = tasks.value.filter(t => selected.value.includes(t.id) && t.status !== status)
  const results = await Promise.all(picked.map(t => moveGlobal(t, status, true)))
  const done = results.filter(Boolean).length
  if (done) notify(done + ' ' + plural(done, ['задача', 'задачи', 'задач']) + ' → ' + STATUS_NAME[status], 'success')
  if (done < picked.length && done > 0) notify('Часть задач не перенесена: их статус меняет постановщик или они уже в этом статусе', 'warning')
  selected.value = []
  nextTick(() => { bulkTo.value = '' })
})

const SEL = 'w-full sm:w-auto'
</script>

<template>
  <PageRegistry title="Задачи">
    <template #actions>
      <AccessGate :allowed="canCreate" :tip="createTip">
        <UButton to="/tasks/new" :disabled="!canCreate" :data-deny-tip="createTip" class="disabled:opacity-50 disabled:cursor-not-allowed">
          <span class="sm:hidden">+ Задача</span><span class="hidden sm:inline">+ Создать задачу</span>
        </UButton>
      </AccessGate>
    </template>

    <template #focus>
      <UiSegmented :model-value="focus" :options="focusOptions" aria-label="Фокус" @update:model-value="focus = $event as TaskFocus">
        <template #option="{ option }">
          {{ option.label }}<span class="ml-1.5 text-xs tabular-nums opacity-60">{{ option.count }}</span>
        </template>
      </UiSegmented>
    </template>

    <template #view>
      <UiSegmented :model-value="mode" :options="modeOptions" aria-label="Представление" @update:model-value="mode = $event === 'list' ? 'list' : 'board'" />
    </template>

    <template #filters>
      <div class="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:flex-1 min-w-0">
        <USelect v-model="project" :options="projectOptions" size="xs" aria-label="Проект" :class="SEL" />
        <USelect v-model="direction" :options="directionOptions" size="xs" aria-label="Бизнес-процесс" :class="SEL" />
        <USelect
          v-if="activeWorkflow && workflowStageOptions.length > 1"
          v-model="workflowStageFilter"
          :options="workflowStageOptions"
          size="xs"
          aria-label="Этап бизнес-процесса"
          :class="SEL"
        />
        <AccessGate :allowed="pickPeople" :tip="assigneeTip">
          <USelect v-model="assigneeValue" :options="assigneeOptions" size="xs" aria-label="Исполнитель" :disabled="!pickPeople" :title="pickPeople ? 'Исполнитель' : assigneeTip" :data-deny-tip="pickPeople ? undefined : assigneeTip" :class="SEL" />
        </AccessGate>
      </div>
      <UInput
        v-model="q"
        type="search"
        size="xs"
        placeholder="Поиск по названию…"
        aria-label="Поиск по названию"
        icon="i-heroicons-magnifying-glass-20-solid"
        class="w-full sm:w-64 shrink-0"
      />
      <span v-if="flag" class="inline-flex items-center gap-1 pl-2.5 pr-1 h-8 rounded-full bg-accent/10 text-accent text-xs font-medium shrink-0 w-fit">
        <span>{{ FLAGS[flag][0] }}</span>
        <button type="button" aria-label="Сбросить фильтр" class="w-5 h-5 rounded-full hover:bg-accent/15 flex items-center justify-center" @click="flag = ''">×</button>
      </span>
      <span v-if="work" class="inline-flex items-center gap-1 pl-2.5 pr-1 h-8 rounded-full bg-accent/10 text-accent text-xs font-medium shrink-0 w-fit">
        <span>По работе дорожной карты</span>
        <button type="button" aria-label="Сбросить фильтр по работе" class="w-5 h-5 rounded-full hover:bg-accent/15 flex items-center justify-center" @click="work = ''">×</button>
      </span>
      <UButton v-if="dirty" color="gray" variant="ghost" size="xs" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 shrink-0" @click="resetFilters">Сбросить фильтры</UButton>
    </template>

    <div class="w-full">
      <p v-if="taskError" role="alert" class="px-4 py-3 text-sm text-red-700">{{ taskError }} <UButton variant="link" @click="loadTasks">Повторить</UButton></p>
      <p v-else-if="!tasksLoaded" role="status" class="px-4 py-3 text-sm text-zinc-600">Загружаем задачи…</p>
      <p v-else-if="!tasks.length" class="mb-4 px-4 py-8 rounded-2xl bg-white shadow-card text-sm text-zinc-500">Задач пока нет</p>
      <div v-if="mode === 'board'" class="flex gap-4 overflow-x-auto pb-4 snap-x snap-mandatory -mx-4 px-4 lg:mx-0 lg:px-0 lg:grid lg:grid-cols-5 lg:gap-4 no-scrollbar">
        <section v-for="col in columns" :key="col.key" :class="COL">
          <div class="flex items-center gap-2 px-2 py-2">
            <span class="w-2 h-2 rounded-full" :class="col.dot" :style="col.dotStyle ? { backgroundColor: col.dotStyle } : undefined" />
            <h3 class="text-sm font-semibold tracking-tight truncate">{{ col.title }}</h3>
            <span class="text-xs text-zinc-500 tabular-nums">{{ col.items.length }}</span>
            <NuxtLink v-if="col.add && can('task.create')" to="/tasks/new" aria-label="Добавить задачу" class="ml-auto w-6 h-6 rounded-full text-zinc-500 hover:text-zinc-900 hover:bg-black/5 flex items-center justify-center transition">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 5v14M5 12h14" /></svg>
            </NuxtLink>
            <AccessGate v-else-if="col.add && isContractor" :allowed="false" :tip="createTip" class="ml-auto">
              <button type="button" disabled aria-disabled="true" aria-label="Добавить задачу" class="w-6 h-6 rounded-full text-zinc-500 opacity-50 pointer-events-none flex items-center justify-center">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 5v14M5 12h14" /></svg>
              </button>
            </AccessGate>
          </div>
          <div
            :data-drop="col.key"
            class="flex flex-col gap-2 min-h-28 flex-1 rounded-xl p-0.5 transition"
            :class="hoverZone === col.key && 'bg-accent/10 ring-2 ring-accent/30'"
            @dragover="onDragOver($event, col.key)"
            @drop="onDrop($event, col.key)"
          >
            <TasksCard
              v-for="t in col.items"
              :key="t.id"
              :task="t"
              :me="me"
              :local="col.local"
              :dragging="fadedId === t.id"
              :can-delete="canDeleteTask(t)"
              @dragstart="onDragStart($event, t)"
              @dragend="onDragEnd"
              @remove="removeTask(t)"
            />
            <div v-if="!col.items.length" class="rounded-xl border border-dashed border-zinc-300 px-3 py-6 text-center text-xs text-zinc-500">Пусто</div>
          </div>
        </section>
      </div>

      <section v-else class="bg-white rounded-2xl shadow-card overflow-hidden">
        <div class="px-4 pt-3"><UiRegistryOptions :preferences="preferences" resize filter-presets /></div>
        <div class="overflow-x-auto w-full">
          <table class="w-full text-sm">
            <thead>
              <tr class="border-b border-zinc-100 bg-zinc-50/50">
                <th v-for="key in listColumnOrder" :key="key" scope="col" class="px-3 py-3 text-left text-xs font-medium text-zinc-600"
                  :style="widths[key] ? { width: widths[key] + 'px' } : undefined"
                  :aria-sort="listSort?.key === key ? listSort.direction === 'asc' ? 'ascending' : 'descending' : undefined">
                  <input v-if="key === 'select'" type="checkbox" :checked="allChecked" :indeterminate="someChecked"
                    class="h-4 w-4 rounded border-zinc-300 accent-accent" aria-label="Выбрать все найденные задачи"
                    @change="toggleAll(($event.target as HTMLInputElement).checked)">
                  <button v-else type="button" @click="preferences.changeSort(key)">
                    {{ listColumns.find(column => column.key === key)?.label }}
                    <span aria-hidden="true">{{ listSort?.key === key ? listSort.direction === 'asc' ? '↑' : '↓' : '↕' }}</span>
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <template v-for="g in groups" :key="g.id">
                <tr class="border-b border-zinc-100">
                  <td :colspan="listColumnOrder.length" class="bg-zinc-50/80 px-4 py-2 font-semibold text-xs text-zinc-700">
                    <button type="button" :aria-expanded="!collapsed.includes(g.id)" class="w-full flex items-center gap-2 text-left hover:text-zinc-900 transition" @click="toggleGroup(g.id)">
                      <span class="inline-flex transition" :class="!collapsed.includes(g.id) && 'rotate-90'">
                        <svg class="w-4 h-4 text-zinc-400 transition" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" /></svg>
                      </span>
                      <span class="w-2 h-2 rounded-full" :class="g.dot" />
                      <span>{{ g.board || g.name }}</span>
                      <span class="font-medium text-zinc-500 tabular-nums">{{ g.items.length }}</span>
                    </button>
                  </td>
                </tr>
                <template v-if="!collapsed.includes(g.id)">
                  <template v-for="t in g.items" :key="t.id">
                    <TasksRow
                      :task="t"
                      :columns="listColumnOrder"
                      :me="me"
                      :selected="selected.includes(t.id)"
                      :orphaned-subtask="Boolean(t.parentId && !visibleIds.has(t.parentId))"
                      :subtask-stats="subtaskStatsFor(t)"
                      :subtasks-expanded="!collapsedParents.includes(t.id)"
                      @toggle="toggleRow(t.id, $event)"
                      @toggle-children="toggleParent(t.id)"
                    />
                    <template v-if="!collapsedParents.includes(t.id) && childrenMap.get(t.id)?.length">
                      <TasksRow
                        v-for="sub in childrenMap.get(t.id)"
                        :key="sub.id"
                        :task="sub"
                        :columns="listColumnOrder"
                        :me="me"
                        :selected="selected.includes(sub.id)"
                        :is-subtask="true"
                        @toggle="toggleRow(sub.id, $event)"
                      />
                    </template>
                  </template>
                </template>
              </template>
            </tbody>
          </table>
        </div>
        <div v-if="!current.length" class="px-4 lg:px-6 py-14 text-center">
          <div class="mx-auto w-12 h-12 rounded-2xl bg-zinc-100 text-zinc-400 flex items-center justify-center mb-3">
            <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z" /></svg>
          </div>
          <h3 class="text-sm font-semibold text-zinc-900">Ничего не найдено</h3>
          <p class="text-xs text-zinc-500 mt-1">{{ EMPTY[focus] }}</p>
          <UButton color="gray" variant="ghost" size="xs" class="mt-4 bg-zinc-100 hover:bg-zinc-200 text-zinc-700" @click="resetFilters">Сбросить фильтры</UButton>
        </div>
        <UiRegistryPager v-model:page="page" v-model:size="pageSize" :count="pageRoots.length" :total="groupRoots.length" :start="pageStart" :pages="pages" />
      </section>

      <div v-if="mode === 'list' && selected.length" class="sticky bottom-24 lg:bottom-6 z-20 mt-4 mx-auto w-fit max-w-full flex items-center gap-2 pl-4 pr-2 py-2 rounded-2xl sm:rounded-full bg-white/90 backdrop-blur-xl shadow-pop ring-1 ring-black/5 text-sm">
        <span class="font-medium whitespace-nowrap">Выбрано <span class="tabular-nums">{{ selected.length }}</span></span>
        <USelect v-model="bulkTo" :options="bulkOptions" placeholder="Перевести в статус…" size="xs" aria-label="Перевести в статус" class="min-w-0" />
        <button type="button" aria-label="Снять выделение" class="shrink-0 px-3 py-1.5 rounded-full text-sm text-zinc-500 hover:text-zinc-900 hover:bg-black/5 transition" @click="selected = []"><span class="hidden sm:inline">Снять выделение</span><span class="sm:hidden" aria-hidden="true">×</span></button>
      </div>
    </div>
  </PageRegistry>
</template>
