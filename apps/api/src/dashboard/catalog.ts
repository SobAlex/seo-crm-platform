import type { Action, Role } from '@crm/access';

export const CATALOG = {
  myTasks: { label: 'Мои задачи', action: 'task.view', group: 'tasks' },
  reported: { label: 'Поставленные мной', action: 'task.view', group: 'tasks' },
  watching: { label: 'На контроле', action: 'task.view', group: 'tasks' },
  review: { label: 'На внутренней проверке', action: 'task.view', group: 'tasks' },
  returned: { label: 'На доработке', action: 'task.view', group: 'tasks' },
  overdue: { label: 'Просроченные задачи', action: 'task.view', group: 'tasks' },
  upcoming: { label: 'Ближайшие дедлайны', action: 'task.view', group: 'tasks' },
  waiting: { label: 'Ожидают клиента', action: 'task.view', group: 'tasks' },
  reassignment: { label: 'Нужно переназначить', action: 'task.assign', group: 'tasks' },
  activeProjects: { label: 'Активные проекты', action: 'project.view', group: 'projects' },
  attention: { label: 'Проекты, требующие внимания', action: 'project.view', group: 'projects' },
  lateProjects: { label: 'Проекты с просроченными работами', action: 'project.view', group: 'projects' },
  plans: { label: 'Прогресс месячных планов', action: 'project.view', group: 'projects' },
  missingPlan: { label: 'Проекты без плана месяца', action: 'project.view', group: 'projects' },
  teamLoad: { label: 'Загрузка сотрудников', action: 'project.view', group: 'team' },
  budget: { label: 'Бюджет и часы', action: 'finance.hours.view', group: 'budget' },
  budgetOverrun: { label: 'Проекты с перерасходом часов', action: 'finance.hours.view', group: 'budget' },
  reports: { label: 'Отчёты к подготовке и отправке', action: 'report.view', group: 'reports' },
  approvals: { label: 'Клиентские согласования', action: 'project.view', group: 'approvals' },
  lateApprovals: { label: 'Просроченные согласования', action: 'project.view', group: 'approvals' },
  briefs: { label: 'Незаполненные брифы', action: 'client.view', group: 'briefs' },
  events: { label: 'Ближайшие события', action: 'project.view', group: 'events' },
  notifications: { label: 'Уведомления', action: 'task.view', group: 'inbox' },
  reminders: { label: 'Рабочие напоминания', action: 'task.view', group: 'inbox' },
  chat: { label: 'Непрочитанные сообщения', action: 'project.view', group: 'inbox' },
} as const satisfies Record<string, { label: string; action: Action; group: string }>;

export type WidgetKey = keyof typeof CATALOG;
export const WIDGET_KEYS = Object.keys(CATALOG) as WidgetKey[];
export const DEFAULT_WIDGETS: Record<Role, WidgetKey[]> = {
  owner: ['activeProjects', 'attention', 'teamLoad', 'plans', 'budget', 'reports', 'approvals', 'myTasks'],
  seo_head: ['review', 'overdue', 'activeProjects', 'attention', 'teamLoad', 'plans', 'budget'],
  mgr_head: ['activeProjects', 'teamLoad', 'overdue', 'reports', 'approvals', 'briefs', 'attention', 'events'],
  seo_specialist: ['myTasks', 'reported', 'upcoming', 'returned', 'activeProjects', 'plans', 'budget', 'events'],
  account_manager: ['myTasks', 'activeProjects', 'reports', 'approvals', 'briefs', 'events'],
  contractor: ['myTasks', 'upcoming', 'returned', 'notifications'],
  client: [],
};
