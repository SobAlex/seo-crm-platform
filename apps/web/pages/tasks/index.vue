<script setup lang="ts">
import { registryBinding, useRegistryContext, useRegistryPreferences, useRegistryRows } from '~/composables/useRegistryPreferences'
// tasks.html → Сетка 1 (Registry): строка 1 — личный фокус и вид (Доска / Список), строка 2 — фильтры и поиск.
// Доска по глобальным статусам или по этапам выбранного направления, список с группами по статусам и массовым переводом.
import {
  API_TO_STATUS, FLAGS, STATUSES, STATUS_NAME, STATUS_TO_API,
  displayPersonName, isFlag, isOverdue,
  type BoardTask, type TaskFlag, type TaskFocus, type TaskStatus, type TaskSubtaskSummary
} from '~/types/tasks'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist', 'contractor'] })
useHead({ title: 'Задачи — SEO Control' })

const auth = useAuth()
const { can, hasRole, role, user, isLead } = useRole()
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
const statusFilter = ref('')
const roadmapFilter = ref('')
const dueFilter = ref('')
const dateFrom = ref('')
const dateTo = ref('')
const validDate = (value: string) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value)
const collapsed = ref<string[]>(['done'])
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
    statusFilter.value = qs('status')
    roadmapFilter.value = qs('roadmapStageId')
    dueFilter.value = qs('due')
    dateFrom.value = validDate(qs('from')) ? qs('from') : ''
    dateTo.value = validDate(qs('to')) ? qs('to') : ''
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
  if (statusFilter.value) next.status = statusFilter.value
  if (roadmapFilter.value) next.roadmapStageId = roadmapFilter.value
  if (dueFilter.value) next.due = dueFilter.value
  if (dateFrom.value) next.from = dateFrom.value
  if (dateTo.value) next.to = dateTo.value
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
  { key: 'project', label: 'Проект' }, { key: 'assignee', label: 'Исполнитель' }, { key: 'deadline', label: 'Срок' }, { key: 'time', label: 'План / факт' }, { key: 'actions', label: 'Действия', required: true }]
const preferences = useRegistryPreferences('tasks', { columns: listColumns,
  mode: registryBinding(mode as Ref<string>, 'view', value => value === 'list' || value === 'board'),
  filters: {
    focus: registryBinding(focus as Ref<string>, 'focus', value => !isContractor.value && ['all', 'exec', 'set'].includes(value)),
    projectId: registryBinding(project, route.query.projectId ? 'projectId' : route.query.project ? 'project' : 'projectId'),
    processId: registryBinding(direction, route.query.processId ? 'processId' : route.query.direction ? 'direction' : 'processId'),
    stageId: registryBinding(workflowStageFilter, route.query.stageId ? 'stageId' : route.query.workflowStatusId ? 'workflowStatusId' : 'stageId'),
    assigneeId: registryBinding(assignee, route.query.assigneeId ? 'assigneeId' : route.query.executor ? 'executor' : 'assigneeId'),
    flag: registryBinding(flag as Ref<string>, isFlag(qs('view')) ? 'view' : 'flag', value => !value || isFlag(value)),
    status: registryBinding(statusFilter, 'status'),
    roadmapStageId: registryBinding(roadmapFilter, 'roadmapStageId'),
    due: registryBinding(dueFilter, 'due'),
    from: registryBinding(dateFrom, 'from', validDate),
    to: registryBinding(dateTo, 'to', validDate),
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
        reporterId: string
        collaboratorIds: string[]
        watcherIds: string[]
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
        canComplete: boolean
        capabilities: BoardTask['capabilities']
        plannedHours: number
        roadmapStageId?: string | null
        roadmapStageName?: string | null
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
        co: row.collaboratorIds,
        watchers: row.watcherIds,
        reporter: row.reporterId,
        canComplete: row.canComplete,
        capabilities: row.capabilities,
        plannedHours: row.plannedHours,
        roadmapStageId: row.roadmapStageId,
        roadmapStageName: row.roadmapStageName,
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
watch([mode, focus, project, direction, workflowStageFilter, assignee, q, flag, work, statusFilter, roadmapFilter, dueFilter, dateFrom, dateTo], syncUrlQuery, { flush: 'post' })
const { confirm } = useConfirm()
async function removeTask(task: BoardTask) {
  if (!(await confirm({ title: 'Переместить задачу в корзину?', text: task.title, ok: 'В корзину', toast: false }))) return
  try {
    await crmFetch(`/api/tasks/${task.id}`, { method: 'DELETE', credentials: 'include' })
    tasks.value = tasks.value.filter(row => row.id !== task.id)
    notify('Задача в корзине', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

const duplicating = new Set<BoardTask['id']>()
async function duplicateTask(task: BoardTask) {
  if (duplicating.has(task.id)) return
  duplicating.add(task.id)
  try {
    const copy = await crmFetch<{ id: string }>(`/api/tasks/${task.id}/duplicate`, { method: 'POST', body: { requestId: crypto.randomUUID() } })
    await navigateTo(`/tasks/${copy.id}`)
  } catch (error) { notify(apiErrorMessage(error), 'error') } finally { duplicating.delete(task.id) }
}

const isExec = (t: BoardTask) => t.assignee === me.value || t.co.includes(me.value)
const pickPeople = computed(() => focus.value === 'all' && !isContractor.value)
const statusValue = (task: BoardTask) => task.returned ? 'rework' : task.status
const statusOptions = computed(() => [
  { value: '', label: 'Все статусы' }, ...STATUSES.filter(s => s.id !== 'waiting' || tasks.value.some(task => task.status === 'waiting')).map(s => ({ value: s.id, label: s.name })),
  { value: 'rework', label: 'На доработке' }
])
const roadmapOptions = computed(() => {
  const options = new Map(tasks.value.filter(task => task.roadmapStageId && (!project.value || task.project === project.value))
    .map(task => [task.roadmapStageId!, task.roadmapStageName || 'Этап']))
  return [{ value: '', label: 'Все этапы карты' }, ...[...options].map(([value, label]) => ({ value, label }))]
})

function matches(t: BoardTask, f: TaskFocus) {
  if (f === 'exec' && !isExec(t)) return false
  if (f === 'set' && t.reporter !== me.value) return false
  if (project.value && t.project !== project.value) return false
  if (direction.value === '__none__' && t.dir) return false
  if (direction.value && direction.value !== '__none__' && t.dir !== direction.value) return false
  if (activeWorkflow.value && workflowStageFilter.value && t.workflowStatusId !== workflowStageFilter.value) return false
  if (pickPeople.value && assignee.value && t.assignee !== assignee.value && !t.co.includes(assignee.value)) return false
  const needle = q.value.trim().toLowerCase()
  if (needle && ![t.title, t.projectLabel, t.assigneeName, t.dirName, t.workflowStatusName].join(' ').toLowerCase().includes(needle)) return false
  if (statusFilter.value && statusValue(t) !== statusFilter.value) return false
  if (roadmapFilter.value && t.roadmapStageId !== roadmapFilter.value) return false
  if (dueFilter.value === 'overdue' && !isOverdue(t)) return false
  if (dueFilter.value === 'none' && t.due) return false
  if (dateFrom.value && (!t.due || t.due < dateFrom.value)) return false
  if (dateTo.value && (!t.due || t.due > dateTo.value)) return false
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
const focusOptions = computed(() => [
  { value: 'all', label: 'Все задачи', count: tasks.value.filter(t => matches(t, 'all')).length, disabled: isContractor.value, tip: isContractor.value ? 'Подрядчик видит только задачи, где он исполнитель' : undefined },
  { value: 'exec', label: 'Я исполнитель', count: tasks.value.filter(t => matches(t, 'exec')).length },
  { value: 'set', label: 'Я постановщик', count: tasks.value.filter(t => matches(t, 'set')).length, disabled: isContractor.value, tip: isContractor.value ? 'Подрядчик не ставит задачи другим' : undefined }
])
const modeOptions = [{ value: 'board', label: 'Доска' }, { value: 'list', label: 'Список' }]

const activeFilterCount = computed(() => [project.value, direction.value, workflowStageFilter.value,
  pickPeople.value && assignee.value, flag.value, work.value, statusFilter.value, roadmapFilter.value,
  dueFilter.value, dateFrom.value || dateTo.value].filter(Boolean).length)
const dirty = computed(() => Boolean(q.value || activeFilterCount.value))
function resetFilters() {
  project.value = ''
  direction.value = ''
  workflowStageFilter.value = ''
  assignee.value = ''
  q.value = ''
  flag.value = ''
  work.value = ''
  statusFilter.value = ''
  roadmapFilter.value = ''
  dueFilter.value = ''
  dateFrom.value = ''
  dateTo.value = ''
}

type SortField = 'title' | 'project' | 'assignee' | 'due' | 'time'
const sortBy = computed<SortField | null>(() => {
  const key = listSort.value?.key
  return key === 'name' ? 'title' : key === 'deadline' ? 'due' : key === 'project' || key === 'assignee' || key === 'time' ? key : null
})
const sortDir = computed(() => listSort.value?.direction ?? 'asc')
function compareTasks(a: BoardTask, b: BoardTask, field: SortField, dir: 'asc' | 'desc'): number {
  let cmp = 0
  if (field === 'title') cmp = a.title.localeCompare(b.title, 'ru')
  else if (field === 'project') cmp = (a.projectLabel || '').localeCompare(b.projectLabel || '', 'ru')
  else if (field === 'assignee') cmp = displayPersonName(a.assignee, a.assigneeName).localeCompare(displayPersonName(b.assignee, b.assigneeName), 'ru')
  else if (field === 'time') cmp = (a.actualHours ?? 0) - (b.actualHours ?? 0)
  else if (field === 'due') cmp = (a.due || '9999-12-31').localeCompare(b.due || '9999-12-31')
  return dir === 'asc' ? cmp : -cmp
}

const EMPTY: Record<TaskFocus, string> = {
  all: 'Задач по выбранным фильтрам нет',
  exec: 'Задач, где вы исполнитель или соисполнитель, по этим фильтрам нет',
  set: 'Задач, которые вы поставили другим, по этим фильтрам нет'
}

// Доска: колонки статусов или этапов выбранного направления.
const COL = 'w-[82vw] sm:w-64 xl:w-[17rem] shrink-0 snap-start rounded-2xl bg-black/[0.04] p-2 flex flex-col'
const globalStatuses = [...STATUSES]
const globalGroups = [
  ...globalStatuses.slice(0, 3).map(status => ({ id: status.id as string, label: status.board || status.name, dot: STATUS_DOT[status.id] })),
  { id: 'rework', label: 'На доработке', dot: 'bg-amber-500' },
  ...globalStatuses.slice(3).map(status => ({ id: status.id as string, label: status.board || status.name, dot: STATUS_DOT[status.id] }))
]
interface Column { key: string; title: string; dot: string; dotStyle?: string; items: BoardTask[]; local: boolean }
const columns = computed<Column[]>(() => {
  const wf = activeWorkflow.value
  if (wf) {
    const color = hexColor(wf.color)
    const statusItems = wf.statusItems?.length
      ? wf.statusItems
      : wf.statuses.map((name, i) => ({ id: `idx:${i}`, name, sortOrder: i, isInitial: i === 0, isDone: i === wf.statuses.length - 1 }))
    const assigned = new Set(statusItems.map(step => step.id))
    const unassigned = current.value.filter(task => !task.workflowStatusId || !assigned.has(task.workflowStatusId))
    const stages: Column[] = statusItems.map(st => ({
      key: `wf:${st.id}`,
      title: st.name,
      dot: '',
      dotStyle: color,
      local: true,
      items: current.value.filter(task => task.workflowStatusId === st.id)
    }))
    if (unassigned.length) stages.unshift({ key: 'unassigned', title: 'Без действующего этапа', dot: 'bg-zinc-400', local: true, items: unassigned })
    return stages
  }
  return globalGroups.filter(group => group.id !== 'waiting' || current.value.some(task => task.status === 'waiting')).map(group => ({
    key: group.id, title: group.label, dot: group.dot, local: false,
    items: current.value.filter(task => statusValue(task) === group.id)
  }))
})

// Список: дерево подзадач внутри групп по статусам, сортировка, выбор строк и массовый перевод.
const visibleIds = computed(() => new Set(current.value.map(t => t.id)))
const childrenMap = computed(() => {
  const map = new Map<string, BoardTask[]>()
  for (const child of current.value) {
    if (!child.parentId || !visibleIds.value.has(child.parentId)) continue
    if (!map.has(child.parentId)) map.set(child.parentId, [])
    map.get(child.parentId)!.push(child)
  }
  if (sortBy.value) for (const children of map.values()) children.sort((a, b) => compareTasks(a, b, sortBy.value!, sortDir.value))
  return map
})

function subtaskStatsFor(t: BoardTask): { done: number; total: number } | null {
  if (t.subtasks?.length) {
    return { done: t.subtasks.filter(s => s.status === 'DONE').length, total: t.subtasks.length }
  }
  const kids = childrenMap.value.get(String(t.id))
  if (!kids?.length) return null
  return { done: kids.filter(k => k.status === 'done').length, total: kids.length }
}

function toggleParent(id: number | string) {
  collapsedParents.value = collapsedParents.value.includes(id)
    ? collapsedParents.value.filter(x => x !== id)
    : [...collapsedParents.value, id]
}

const groupsBeforePaging = computed(() => {
  return globalGroups
    .map(s => {
      const items = current.value.filter(t => statusValue(t) === s.id && !(t.parentId && visibleIds.value.has(t.parentId)))
      if (sortBy.value) {
        const field = sortBy.value
        const dir = sortDir.value
        items.sort((a, b) => compareTasks(a, b, field, dir))
      }
      return { ...s, items }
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
function toggleGroup(id: string) {
  collapsed.value = collapsed.value.includes(id) ? collapsed.value.filter(x => x !== id) : [...collapsed.value, id]
}
watch(current, list => {
  const ids = list.map(t => t.id)
  selected.value = selected.value.filter(id => ids.includes(id))
})
watch(current, rows => {
  const visible = new Set(rows.map(task => task.id))
  selected.value = selected.value.filter(id => visible.has(id))
})
const allChecked = computed(() => selected.value.length > 0 && selected.value.length === current.value.length)
const someChecked = computed(() => selected.value.length > 0 && selected.value.length < current.value.length)
function toggleAll(on: boolean) {
  selected.value = on ? current.value.map(t => t.id) : []
}
function toggleRow(id: number | string, on: boolean) {
  selected.value = on ? [...selected.value, id] : selected.value.filter(x => x !== id)
}

// Порученные задачи принимаются с проверки. Для собственной задачи сервер выдаёт разрешение на прямое завершение.
// Перенос в «В работе» ставит первый этап направления, в «Принята» — финальный; промежуточные этапы сохраняются.
const moving = new Set<BoardTask['id']>()
async function moveGlobal(t: BoardTask, to: string, quiet = false): Promise<boolean> {
  if (statusValue(t) === to || moving.has(t.id)) return false
  const cap = t.capabilities
  const eligible = (t.status === 'planned' && to === 'progress' && cap?.startOrSubmit) ||
    (t.status === 'progress' && to === 'review' && cap?.startOrSubmit) ||
    (t.status === 'progress' && to === 'done' && t.canComplete) ||
    (t.status === 'review' && to === 'done' && cap?.accept)
  if (!eligible) {
    if (!quiet) notify(t.status === 'review' && ['rework', 'progress'].includes(to)
      ? 'Откройте задачу и добавьте замечания в обсуждении, чтобы вернуть её на доработку.'
      : 'Переход недоступен для текущего статуса и ваших прав.', 'warning')
    return false
  }
  moving.add(t.id)
  try {
    const updated = await crmFetch<{ status: string }>(`/api/tasks/${t.id}/status`, { method: 'PATCH', body: { status: STATUS_TO_API[to as TaskStatus] } })
    t.status = API_TO_STATUS[updated.status] ?? t.status
    t.returned = false
    if (!quiet) notify(`«${t.title}» · ${STATUS_NAME[t.status]}`, 'success')
    return true
  } catch (error) {
    if (!quiet) notify(apiErrorMessage(error), 'error')
    return false
  } finally { moving.delete(t.id) }
}

async function moveWorkflowStage(t: BoardTask, statusId: string) {
  const stage = activeWorkflow.value?.statusItems?.find(step => step.id === statusId)
  if (!stage || t.workflowStatusId === stage.id || moving.has(t.id)) return
  if (!t.capabilities?.workStep) { notify('Этап хода работ меняет исполнитель или соисполнитель.', 'warning'); return }
  moving.add(t.id)
  try {
    await crmFetch(`/api/tasks/${t.id}`, { method: 'PATCH', body: { workflowStatusId: stage.id } })
    t.workflowStatusId = stage.id
    t.workflowStatusName = stage.name
    t.stage = stage.sortOrder
    notify(`«${t.title}» · ${stage.name}`, 'success')
  } catch (error) { notify(apiErrorMessage(error), 'error') } finally { moving.delete(t.id) }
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
  else void moveGlobal(t, key)
}

// Массовый перевод выбранных задач в статус.
const bulkTo = ref('')
const bulkOptions = STATUSES.filter(status => ['progress', 'review', 'done'].includes(status.id)).map(s => ({ value: s.id, label: s.name }))
watch(bulkTo, async to => {
  if (!to) return
  const status = to as TaskStatus
  const picked = tasks.value.filter(t => selected.value.includes(t.id) && t.status !== status)
  const results = await Promise.all(picked.map(t => moveGlobal(t, status, true)))
  const done = results.filter(Boolean).length
  if (done) notify(done + ' ' + plural(done, ['задача', 'задачи', 'задач']) + ' → ' + STATUS_NAME[status], 'success')
  if (done < picked.length) notify('Часть задач не перенесена: их статус меняет постановщик или они уже в этом статусе', 'warning')
  selected.value = []
  nextTick(() => { bulkTo.value = '' })
})

</script>

<template>
  <PageRegistry title="Задачи">
    <template #actions>
      <AccessGate :allowed="canCreate" :tip="createTip">
        <UButton to="/tasks/new" :disabled="!canCreate" :data-deny-tip="createTip" class="disabled:opacity-50 disabled:cursor-not-allowed">
          <span class="sm:hidden">+ Задача</span><span class="hidden sm:inline">+ Новая задача</span>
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
      <UInput v-model="q" type="search" size="xs" placeholder="Поиск задач" aria-label="Поиск задач"
        icon="i-heroicons-magnifying-glass-20-solid" class="w-full sm:w-64 shrink-0" />
      <UPopover :popper="{ placement: 'bottom-start' }">
        <UButton color="white" size="xs" icon="i-heroicons-funnel">Фильтры<span v-if="activeFilterCount" class="ml-1 tabular-nums">{{ activeFilterCount }}</span></UButton>
        <template #panel>
          <div class="w-[min(22rem,86vw)] p-4 grid gap-2">
            <USelect v-model="project" :options="projectOptions" aria-label="Проект" />
            <USelect v-model="statusFilter" :options="statusOptions" aria-label="Общий статус" />
            <USelect v-if="pickPeople" v-model="assignee" :options="assigneeOptions" aria-label="Исполнитель" />
            <USelect v-model="direction" :options="directionOptions" aria-label="Бизнес-процесс" />
            <USelect v-if="activeWorkflow && workflowStageOptions.length > 1" v-model="workflowStageFilter" :options="workflowStageOptions" aria-label="Этап бизнес-процесса" />
            <USelect v-if="roadmapOptions.length > 1" v-model="roadmapFilter" :options="roadmapOptions" aria-label="Этап дорожной карты" />
            <USelect v-model="dueFilter" :options="[{ value: '', label: 'Все сроки' }, { value: 'overdue', label: 'Просроченные' }, { value: 'none', label: 'Без срока' }]" aria-label="Срок" />
            <div class="grid grid-cols-2 gap-2"><UiField label="Срок с"><UInput v-model="dateFrom" type="date" aria-label="Срок с" /></UiField><UiField label="Срок до"><UInput v-model="dateTo" type="date" aria-label="Срок до" /></UiField></div>
            <UiRegistryOptions :preferences="preferences" filter-presets />
          </div>
        </template>
      </UPopover>
      <span v-if="tasksLoaded" class="text-xs text-zinc-500 tabular-nums" aria-live="polite">Найдено {{ current.length }}</span>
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
      <div v-if="mode === 'board'" class="flex flex-nowrap gap-4 overflow-x-auto pb-4 snap-x snap-proximity -mx-4 px-4 lg:mx-0 lg:px-0" data-task-board>
        <section v-for="col in columns" :key="col.key" :class="COL">
          <div class="flex items-center gap-2 px-2 py-2">
            <span class="w-2 h-2 rounded-full" :class="col.dot" :style="col.dotStyle ? { backgroundColor: col.dotStyle } : undefined" />
            <h3 class="text-sm font-semibold tracking-tight truncate">{{ col.title }}</h3>
            <span class="text-xs text-zinc-500 tabular-nums">{{ col.items.length }}</span>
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
              :can-drag="col.local ? Boolean(t.capabilities?.workStep) : Boolean(t.capabilities?.startOrSubmit || t.capabilities?.accept || t.canComplete)"
              @dragstart="onDragStart($event, t)"
              @dragend="onDragEnd"
              @duplicate="duplicateTask(t)"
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
                      <span>{{ g.label }}</span>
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
                      @duplicate="duplicateTask(t)" @remove="removeTask(t)"
                    />
                    <template v-if="!collapsedParents.includes(t.id) && childrenMap.get(String(t.id))?.length">
                      <TasksRow
                        v-for="sub in childrenMap.get(String(t.id))"
                        :key="sub.id"
                        :task="sub"
                        :columns="listColumnOrder"
                        :me="me"
                        :selected="selected.includes(sub.id)"
                        :is-subtask="true"
                        @toggle="toggleRow(sub.id, $event)"
                        @duplicate="duplicateTask(sub)" @remove="removeTask(sub)"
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
