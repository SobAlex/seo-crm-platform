// tasks.html: справочники и помощники доски и списка задач.
// Tailwind не сканирует types/, поэтому классы цветов живут в components/tasks и pages/tasks.

export type TaskStatus = 'planned' | 'progress' | 'review' | 'waiting' | 'done'
export type ApiTaskStatus = 'PLANNED' | 'IN_PROGRESS' | 'ON_REVIEW' | 'WAITING_CLIENT' | 'REWORK' | 'DONE'
export type DirId = 'audit' | 'semantic' | 'onpage' | 'offpage' | 'content' | 'dev'
export type TaskFocus = 'all' | 'exec' | 'set'
export type TaskFlag = 'attention' | 'review' | 'overdue' | 'waiting'
export type DueTone = 'wait' | 'none' | 'done' | 'over' | 'soon' | 'ok'

export interface TaskSubtaskSummary {
  id: string
  title: string
  status: string
  deadline: string | null
  actualHours: number
  plannedHours?: number
  isInReport?: boolean
  reviewComment?: string | null
  categoryId?: string | null
  categoryName?: string | null
  categoryColor?: string | null
  workflowStatusId?: string | null
  workflowStatusName?: string | null
  reportCommentsCount?: number
  assignee: { id: string; name: string } | null
}

export interface BoardTask {
  id: number | string
  title: string
  project: string
  dir: string | null
  dirName?: string | null
  dirColor?: string | null
  workflowStatusId?: string | null
  workflowStatusName?: string | null
  assignee: string
  co: string[]
  reporter?: string
  canComplete?: boolean
  capabilities?: { changeStatus: boolean; edit: boolean; duplicate: boolean; trash: boolean; workStep: boolean; startOrSubmit: boolean; accept: boolean }
  plannedHours?: number
  roadmapStageId?: string | null
  roadmapStageName?: string | null
  watchers?: string[]
  creator: string
  creatorName?: string
  acceptor: string
  status: TaskStatus
  /** Индекс локального этапа направления (null — работа ещё не начата). */
  stage: number | null
  due: string | null
  dueAt?: string | null
  report: boolean
  reportCommentsCount?: number
  prio?: 'high'
  returned?: boolean
  reviewComment?: string | null
  reviewDays?: number
  wait?: number
  /** Пункт дорожной карты (?work= из project.html). */
  work?: string
  projectLabel?: string
  assigneeName?: string
  parentId?: string | null
  parent?: {
    id: string
    title: string
    status?: string
    reviewComment?: string | null
    assignee?: { id: string; name: string } | null
  } | null
  subtasks?: TaskSubtaskSummary[]
  actualHours?: number
}

export const PEOPLE: Record<string, [string, string]> = {
  smirnov: ['А. Смирнов', 'АС'], sidorov: ['И. Сидоров', 'ИС'], vetrova: ['О. Ветрова', 'ОВ'],
  morozov: ['Н. Морозов', 'НМ'], petrov: ['А. Петров', 'АП'], dronov: ['И. Дронов', 'ИД'],
  lebedev: ['П. Лебедев', 'ПЛ'], kim: ['М. Ким', 'МК']
}
export const TASK_PROJECTS: Record<string, string> = { holod: 'Холод', remont: 'Ремонт+', medlife: 'МедЛайф', stroytech: 'Стройтех' }

/** Направления и их локальные этапы — те же, что в «Шаблоны → Бизнес-процессы». */
export const DIRS: Record<DirId, { name: string; short: string; steps: string[] }> = {
  audit: { name: 'Аудит', short: 'Аудит', steps: ['Очередь', 'В проверке', 'Отчёт', 'Закрыт'] },
  semantic: { name: 'Семантика', short: 'Семантика', steps: ['Сбор', 'Кластеризация', 'Распределение', 'Готово'] },
  onpage: { name: 'Внутренняя оптимизация', short: 'Внутренняя', steps: ['К выполнению', 'В работе', 'На проверке', 'Готово'] },
  offpage: { name: 'Внешняя оптимизация', short: 'Внешняя', steps: ['Поиск', 'Согласование', 'Размещение', 'Готово'] },
  content: { name: 'Контент', short: 'Контент', steps: ['ТЗ', 'Написание', 'Согласование', 'Опубликовано'] },
  dev: { name: 'Программирование', short: 'Разработка', steps: ['Бэклог', 'В разработке', 'На ревью', 'Выложено'] }
}
export const isDir = (v: unknown): v is DirId => typeof v === 'string' && v in DIRS

/** Глобальный жизненный цикл задачи — одинаков для всех направлений. */
export const STATUSES: { id: TaskStatus; api: ApiTaskStatus; name: string; board?: string }[] = [
  { id: 'planned', api: 'PLANNED', name: 'Запланирована' },
  { id: 'progress', api: 'IN_PROGRESS', name: 'В работе' },
  { id: 'review', api: 'ON_REVIEW', name: 'На проверке' },
  { id: 'waiting', api: 'WAITING_CLIENT', name: 'Ждёт клиента' },
  { id: 'done', api: 'DONE', name: 'Завершена' }
]
export const STATUS_NAME = Object.fromEntries(STATUSES.map(s => [s.id, s.name])) as Record<TaskStatus, string>
export const API_TO_STATUS: Record<string, TaskStatus> = { ...Object.fromEntries(STATUSES.map(s => [s.api, s.id])), REWORK: 'progress' }
export const STATUS_TO_API = { ...Object.fromEntries(STATUSES.map(s => [s.id, s.api])), rework: 'REWORK' } as Record<TaskStatus | 'rework', ApiTaskStatus>
export const wasReturned = (status: string, reviewComment?: string | null) => status === 'REWORK' || (status === 'IN_PROGRESS' && Boolean(reviewComment))
export const effectiveTaskStatus = (status: string, reviewComment?: string | null) => wasReturned(status, reviewComment) ? 'REWORK' : status
export const globalTaskOptions = [
  ...STATUSES.slice(0, 3).map(({ api, name }) => ({ value: api, label: name })),
  { value: 'REWORK' as const, label: 'На доработке' },
  { value: 'DONE' as const, label: 'Завершена' }
]
export const taskStatusLabel = (status: string) => globalTaskOptions.find(option => option.value === status)?.label ?? STATUS_NAME[API_TO_STATUS[status] ?? 'planned']

/** Пункты дорожной карты (task-form.html → «Пункт дорожной карты»). */
export const WORKS: Record<string, string> = {
  'audit-tech': 'Технический аудит', 'audit-behavior': 'Аудит поведенческих факторов', 'audit-commercial': 'Аудит коммерческих факторов',
  'sem-collect': 'Сбор семантического ядра', 'sem-cluster': 'Кластеризация запросов', 'sem-pages': 'Распределение по страницам',
  'in-meta': 'Оптимизация мета-тегов', 'in-content': 'Написание текстов категорий', 'in-microdata': 'Внедрение микроразметки Schema.org',
  'out-links': 'Размещение внешних ссылок', 'out-crowd': 'Крауд-маркетинг'
}

export const personName = (id: string) => (PEOPLE[id] ?? [id || '—'])[0]
export const personInitials = (id: string) => (PEOPLE[id] ?? ['', '?'])[1]

export function displayPersonName(id?: string | null, name?: string | null): string {
  const clean = name?.trim()
  if (clean) return clean
  if (id && id in PEOPLE) return PEOPLE[id]![0]
  return 'Не назначен'
}

export function displayPersonInitials(id?: string | null, name?: string | null): string {
  const clean = name?.trim()
  if (clean) {
    const parts = clean.split(/\s+/).filter(Boolean)
    return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?'
  }
  if (id && id in PEOPLE) return PEOPLE[id]![1]
  return '—'
}
export const daysTo = (iso: string) => Math.floor(Date.parse(iso + 'T00:00:00Z') / 864e5) - Math.floor(Date.now() / 864e5)
const ddmm = (iso: string) => iso.slice(8, 10) + '.' + iso.slice(5, 7)
export const isOverdue = (t: BoardTask) => !!t.due && t.status !== 'done' && (t.dueAt ? Date.parse(t.dueAt) < Date.now() : daysTo(t.due) < 0)
export const stepsOf = (t: BoardTask) => (t.dir && t.dir in DIRS ? DIRS[t.dir as DirId].steps : null)

export interface DueInfo { text: string; sub?: string; tone: DueTone }

export function dueOf(t: BoardTask): DueInfo {
  if (t.status === 'waiting') return { text: 'пауза', sub: 'ждём ' + (t.wait || 0) + ' дн.', tone: 'wait' }
  if (!t.due) return { text: '—', tone: 'none' }
  const d = daysTo(t.due)
  const text = ddmm(t.due)
  if (t.status === 'done') return { text, tone: 'done' }
  if (d < 0) return { text, sub: 'просрочена ' + -d + ' дн.', tone: 'over' }
  if (d === 0) return { text, sub: 'сегодня', tone: 'soon' }
  if (d <= 3) return { text, sub: 'через ' + d + ' дн.', tone: 'soon' }
  return { text, tone: 'ok' }
}

export const FLAGS: Record<TaskFlag, [string, (t: BoardTask) => boolean]> = {
  attention: ['Требуют внимания', t => isOverdue(t) || !!t.returned || t.status === 'waiting'],
  review: ['На проверке', t => t.status === 'review'],
  overdue: ['Просроченные', t => isOverdue(t)],
  waiting: ['Ждут клиента', t => t.status === 'waiting']
}
export const isFlag = (v: unknown): v is TaskFlag => typeof v === 'string' && v in FLAGS

export const expenseCategories: Record<string, string> = {
  DEVELOPMENT: 'Программные работы', COPYWRITING: 'Копирайтинг', PROMOTION: 'Ссылки и продвижение',
  SERVICES: 'Платные сервисы', DESIGN: 'Дизайн', OTHER: 'Другие расходы'
}
export const expenseSources: Record<string, string> = { PROJECT_BUDGET: 'Из чека проекта', CLIENT_SEPARATE: 'Заказчик оплачивает отдельно' }
