import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { can } from '@crm/access';
import { accessRole, assertCan, scopeFor } from '../access';
import type { AuthPayload } from '../auth/auth.types';
import { metricMonth, nextMonth } from '../analytics/metrics';
import { CalendarService } from '../calendar/calendar.service';
import { ChatService } from '../chat/chat.service';
import { personFullName } from '../common/helpers';
import { NotificationsService } from '../notifications/notifications.service';
import { projectWhere, reportWhere, taskAssignmentWhere, taskViewWhere } from '../object-access';
import { PreferencesService } from '../preferences/preferences.service';
import { PrismaService } from '../prisma/prisma.service';
import { BudgetService } from '../projects/budget/budget.service';
import { CATALOG, DEFAULT_WIDGETS, WIDGET_KEYS, type WidgetKey } from './catalog';
import type { DashboardSettingsDto } from './dto';

const DAY = 86_400_000;
export interface Row { id: string; title: string; detail?: string; href?: string; review?: boolean }
interface Widget { count: number | null; items: Row[]; error?: boolean; href?: string }
const choices = (items: Row[]): Widget => ({ count: items.length, items: items.slice(0, 12) });
const active = { status: 'ACTIVE' as const, trashedAt: null, archivedAt: null };
const contractorWidgets = new Set(DEFAULT_WIDGETS.contractor);
const TEAMS = { seo: ['seo_head', 'seo_specialist'], managers: ['mgr_head', 'account_manager'] };
const isTeam = (value: unknown): value is keyof typeof TEAMS => value === 'seo' || value === 'managers';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService, private readonly preferences: PreferencesService, private readonly budget: BudgetService,
    private readonly calendar: CalendarService, private readonly chat: ChatService, private readonly notifications: NotificationsService) {}

  private allowed(actor: AuthPayload) {
    const role = accessRole(actor.role);
    return WIDGET_KEYS.filter(key => role === 'contractor' ? contractorWidgets.has(key)
      : scopeFor(actor, CATALOG[key].action) !== 'deny' && (key !== 'teamLoad' || scopeFor(actor, 'project.view') === 'workspace'));
  }

  private async settings(actor: AuthPayload) {
    const saved = await this.preferences.read(actor, 'dashboard');
    const stored = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    const allowed = this.allowed(actor);
    const widgets = Array.isArray(stored.widgets) ? stored.widgets.filter((key): key is WidgetKey => allowed.includes(key as WidgetKey))
      : DEFAULT_WIDGETS[accessRole(actor.role)].filter(key => allowed.includes(key));
    return { widgets: [...new Set(widgets)], month: metricMonth(typeof stored.month === 'string' ? stored.month : undefined),
      projectId: typeof stored.projectId === 'string' ? stored.projectId : '', userId: typeof stored.userId === 'string' ? stored.userId : '',
      team: stored.team === '' || isTeam(stored.team) ? stored.team
        : actor.role === 'seo_head' ? 'seo' as const : actor.role === 'mgr_head' ? 'managers' as const : '' as const,
      scope: stored.scope === 'mine' ? 'mine' as const : 'all' as const,
    };
  }

  async save(actor: AuthPayload, dto: DashboardSettingsDto) {
    assertCan(actor, 'task.view');
    const saved = { widgets: [...new Set(dto.widgets)], month: metricMonth(dto.month),
      projectId: dto.projectId || '', userId: dto.userId || '', team: dto.team ?? '', scope: dto.scope ?? 'all',
    };
    await this.preferences.save(actor, 'dashboard', async (live, tx) => {
      const allowed = this.allowed(live);
      if (dto.widgets.some(key => !allowed.includes(key))) throw new BadRequestException('Выбран недоступный виджет');
      if (saved.projectId && (scopeFor(live, 'project.view') === 'deny' || !await tx.project.findFirst({
        where: { ...projectWhere(live, 'project.view', saved.scope === 'mine'), ...active, id: saved.projectId }, select: { id: true },
      }))) throw new NotFoundException('Проект недоступен');
      if ((saved.userId || saved.team) && scopeFor(live, 'project.view') !== 'workspace') throw new NotFoundException('Фильтр команды недоступен');
      if (saved.userId && !await tx.companyMember.findFirst({ where: { companyId: live.companyId, userId: saved.userId,
        role: { not: 'client' }, isActive: true, blockedAt: null, user: { blockedAt: null } }, select: { id: true },
      })) throw new NotFoundException('Сотрудник недоступен');
      return saved;
    });
    return saved;
  }

  async reset(actor: AuthPayload) {
    assertCan(actor, 'task.view');
    await this.preferences.reset(actor, 'dashboard');
    return this.settings(actor);
  }

  async data(actor: AuthPayload, override: { month?: string; projectId?: string; userId?: string; scope?: string; team?: string }) {
    assertCan(actor, 'task.view');
    const saved = await this.settings(actor);
    const month = metricMonth(override.month ?? saved.month);
    const since = new Date(month + '-01T00:00:00.000Z');
    const until = nextMonth(month);
    const role = accessRole(actor.role);
    const external = role === 'contractor';
    const workspace = !external && scopeFor(actor, 'project.view') === 'workspace';
    const team = workspace ? (override.team === '' || isTeam(override.team) ? override.team : saved.team) : '';
    const selected = { month, projectId: external ? '' : override.projectId ?? saved.projectId,
      userId: external ? '' : override.userId ?? saved.userId, scope: override.scope === 'mine' || !override.scope && saved.scope === 'mine' ? 'mine' : 'all',
      team,
    };
    const [projectOptions, members] = await Promise.all([
      external ? [] as { id: string; name: string; clientId: string | null }[] : this.prisma.project.findMany({ where: { ...projectWhere(actor, 'project.view', selected.scope === 'mine'), ...active },
        select: { id: true, name: true, clientId: true }, orderBy: { name: 'asc' },
      }),
      workspace ? this.prisma.companyMember.findMany({ where: { companyId: actor.companyId, isActive: true, blockedAt: null,
        role: { not: 'client' }, user: { blockedAt: null } }, select: { userId: true, monthlyHoursQuota: true,
          role: true, user: { select: { firstName: true, lastName: true } } }, orderBy: { user: { lastName: 'asc' } },
      }) : [] as { userId: string; role: string; monthlyHoursQuota: number | null; user: { firstName: string; lastName: string } }[],
    ]);
    if (selected.projectId && !projectOptions.some(row => row.id === selected.projectId)) {
      if (override.projectId) throw new NotFoundException('Проект недоступен');
      selected.projectId = '';
    }
    if (selected.userId && !members.some(row => row.userId === selected.userId)) {
      if (override.userId) throw new NotFoundException('Сотрудник недоступен');
      selected.userId = '';
    }
    const projects = projectOptions.filter(row => !selected.projectId || selected.projectId === row.id);
    const projectIds = projects.map(row => row.id);
    const categories = new Set(saved.widgets.map(key => CATALOG[key].group));
    const needsTasks = ['tasks', 'projects', 'team'].some(group => categories.has(group as typeof CATALOG[WidgetKey]['group']));
    const now = new Date();
    const tasksWhere: Prisma.TaskWhereInput = {
      ...taskViewWhere(actor), ...(external ? taskAssignmentWhere(actor) : { projectId: { in: projectIds } }),
      ...(selected.userId && { AND: [{ OR: [{ assigneeId: selected.userId }, { reporterId: selected.userId },
        { assignees: { some: { userId: selected.userId } } }] }] }),
    };
    const taskFields = { id: true, title: true, projectId: true, reporterId: true, assigneeId: true, deadline: true,
      lifecycleStatus: true, reviewComment: true, planMonth: true, monthlyPlanId: true, plannedHours: true,
      primaryMembership: { select: { isActive: true, blockedAt: true, user: { select: { blockedAt: true } } } },
      assignees: { select: { userId: true, role: true } },
      project: { select: { members: { where: { userId: actor.sub, projectRole: { not: 'GUEST' } }, select: { id: true } } } },
    } as const;
    type TaskRow = Prisma.TaskGetPayload<{ select: typeof taskFields }>;
    const tasks: Promise<TaskRow[]> = needsTasks ? this.prisma.task.findMany({ where: { AND: [tasksWhere, {
      OR: [{ lifecycleStatus: { not: 'DONE' } }, { planMonth: month }, { deadline: { gte: since, lt: until } }],
    }] }, orderBy: [{ deadline: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }], select: taskFields }) : Promise.resolve([]);
    const compute: Partial<Record<WidgetKey, () => Promise<Widget>>> = {};
    const names = new Map(projects.map(row => [row.id, row.name]));
    const taskUrl = (id: string) => external ? '/tasks/assigned?task=' + id : '/tasks/' + id;
    const taskRow = (task: Awaited<typeof tasks>[number]): Row => ({ id: task.id, title: task.title, href: taskUrl(task.id),
      detail: [names.get(task.projectId), task.deadline?.toISOString().slice(0, 10)].filter(Boolean).join(' · '),
      review: task.lifecycleStatus === 'ON_REVIEW' && (workspace || task.project.members.length > 0) && can(role, 'task.review', {
        isSetter: task.reporterId === actor.sub,
        isAssignee: task.assigneeId === actor.sub || task.assignees.some(row => row.userId === actor.sub && row.role === 'COLLABORATOR'),
      }),
    });
    const open = (task: Awaited<typeof tasks>[number]) => task.lifecycleStatus !== 'DONE';
    const overdue = (task: Awaited<typeof tasks>[number]) => open(task) && Boolean(task.deadline && task.deadline < now);
    const broken = (task: Awaited<typeof tasks>[number]) => open(task) && (!task.assigneeId || !task.primaryMembership?.isActive ||
      Boolean(task.primaryMembership.blockedAt || task.primaryMembership.user.blockedAt));
    const tasksFor = (filter: (task: Awaited<typeof tasks>[number]) => boolean) => async () => choices((await tasks).filter(filter).map(taskRow));
    compute.myTasks = tasksFor(task => open(task) && (task.assigneeId === actor.sub || task.assignees.some(p => p.userId === actor.sub && p.role === 'COLLABORATOR')));
    compute.reported = tasksFor(task => open(task) && task.reporterId === actor.sub);
    compute.watching = tasksFor(task => open(task) && task.assignees.some(p => p.userId === actor.sub && p.role === 'WATCHER'));
    compute.review = tasksFor(task => task.lifecycleStatus === 'ON_REVIEW');
    compute.returned = tasksFor(task => task.lifecycleStatus === 'IN_PROGRESS' && Boolean(task.reviewComment));
    compute.overdue = async () => ({ ...await tasksFor(overdue)(), href: '/tasks?' + new URLSearchParams({
      flag: 'overdue', view: 'list', ...(selected.projectId && { projectId: selected.projectId }),
    }) });
    compute.upcoming = tasksFor(task => open(task) && Boolean(task.deadline && task.deadline >= now && task.deadline <= new Date(now.getTime() + 7 * DAY)));
    compute.waiting = tasksFor(task => task.lifecycleStatus === 'WAITING_CLIENT');
    compute.reassignment = tasksFor(broken);
    compute.activeProjects = async () => choices(projects.map(row => ({ id: row.id, title: row.name, href: '/projects/' + row.id })));
    compute.lateProjects = async () => {
      const late = (await tasks).filter(overdue);
      return choices(projects.flatMap(row => {
        const count = late.filter(task => task.projectId === row.id).length;
        return count ? [{ id: row.id, title: row.name, detail: `Просрочено работ: ${count}`,
          href: '/tasks?flag=overdue&view=list&projectId=' + row.id }] : [];
      }));
    };
    const approvals: Promise<{ id: string; title: string; projectId: string; dueDate: Date | null }[]> =
      categories.has('approvals') || saved.widgets.includes('attention') ? this.prisma.clientApproval.findMany({
      where: { companyId: actor.companyId, projectId: { in: projectIds }, sentAt: { not: null }, status: 'PENDING',
        ...(selected.userId && { requestedById: selected.userId }),
      }, select: { id: true, title: true, projectId: true, dueDate: true }, orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
    }) : Promise.resolve([]);
    const budgetRows = (categories.has('budget') || saved.widgets.includes('attention') && this.allowed(actor).includes('budget'))
      ? this.budget.readSummaries(actor, projectIds, month).then(result => ({ result }), () => ({ result: null })) : Promise.resolve({ result: null });
    compute.attention = async () => {
      const [current, pending, summaries] = await Promise.all([tasks, approvals, budgetRows]);
      return choices(projects.flatMap(row => {
        const reasons: string[] = [];
        if (current.some(task => task.projectId === row.id && overdue(task))) reasons.push('Просроченные задачи');
        if (current.some(task => task.projectId === row.id && broken(task))) reasons.push('Требуется назначение');
        if (pending.some(item => item.projectId === row.id && item.dueDate && item.dueDate < now)) reasons.push('Просроченное согласование');
        if (summaries.result?.get(row.id)?.budgetOverrun) reasons.push('Перерасход времени');
        return reasons.length ? [{ id: row.id, title: row.name, detail: reasons.join(' · '), href: '/projects/' + row.id }] : [];
      }));
    };
    const plans = categories.has('projects') ? this.prisma.projectMonthlyPlan.findMany({ where: { projectId: { in: projectIds },
      periodMonth: since, archivedAt: null, trashedAt: null }, select: { id: true, projectId: true, name: true },
    }) : Promise.resolve([]);
    compute.plans = async () => {
      const [working, activeTasks] = await Promise.all([plans, tasks]);
      return choices(working.map(plan => {
        const planned = activeTasks.filter(task => task.monthlyPlanId === plan.id);
        return { id: plan.projectId, title: names.get(plan.projectId) ?? plan.name,
          detail: `${planned.filter(task => task.lifecycleStatus === 'DONE').length} / ${planned.length} принято`,
          href: '/projects/' + plan.projectId + '#month' };
      }));
    };
    compute.missingPlan = async () => {
      const planned = new Set((await plans).map(plan => plan.projectId));
      return choices(projects.filter(row => !planned.has(row.id)).map(row => ({ id: row.id, title: row.name, href: '/projects/' + row.id + '#month' })));
    };
    compute.teamLoad = async () => {
      const logs = await this.prisma.taskTimeLog.groupBy({ by: ['userId'], where: { loggedAt: { gte: since, lt: until },
        task: { companyId: actor.companyId, projectId: { in: projectIds } },
      }, _sum: { hours: true } });
      const work = await tasks;
      return choices(members.filter(row => (!selected.userId || row.userId === selected.userId) && (!team || TEAMS[team].includes(row.role))).map(row => {
        const planned = work.filter(task => task.assigneeId === row.userId && task.monthlyPlanId && task.planMonth === month).reduce((sum, task) => sum + Number(task.plannedHours), 0);
        const spent = Number(logs.find(log => log.userId === row.userId)?._sum.hours ?? 0);
        const norm = row.monthlyHoursQuota;
        return { id: row.userId, title: personFullName(row.user), href: '/executors',
          detail: `План ${planned.toFixed(1)} ч · факт ${spent.toFixed(1)} ч${norm === null ? '' : ` · норма ${norm} ч${spent > norm ? ' · выше нормы' : ''}`}` };
      }));
    };
    compute.budget = async () => {
      const { result } = await budgetRows;
      if (!result) throw new Error('Budget unavailable');
      return choices(projects.map(row => {
        const data = result.get(row.id);
        return { id: row.id, title: row.name, href: '/projects/' + row.id + '#budget', detail: [
          data?.availableHours != null && `Доступно ${data.availableHours} ч`, data?.remainingHours != null && `Остаток ${data.remainingHours} ч`,
          data?.budgetExpenses != null && `Из чека ${data.budgetExpenses} ₽`, data?.separateExpenses != null && `Отдельно ${data.separateExpenses} ₽`,
          data?.remainingBudget != null && `Бюджет ${data.remainingBudget} ₽`, data?.budgetOverrun && 'Перерасход',
        ].filter(Boolean).join(' · ') || 'Бюджетные условия отсутствуют' };
      }));
    };
    compute.budgetOverrun = async () => {
      const { result } = await budgetRows;
      if (!result) throw new Error('Budget unavailable');
      return choices(projects.filter(row => result.get(row.id)?.budgetOverrun).map(row => ({
        id: row.id, title: row.name, href: '/projects/' + row.id + '#budget',
        detail: 'Остаток ' + result.get(row.id)!.remainingHours + ' ч',
      })));
    };
    compute.reports = async () => {
      const drafts = await this.prisma.report.findMany({ where: { ...reportWhere(actor, 'report.view'), projectId: { in: projectIds }, month,
        status: { in: ['DRAFT', 'ON_REVIEW', 'PUBLISHED'] },
      }, select: { id: true, title: true, projectId: true, status: true,
        publications: { orderBy: { version: 'desc' }, take: 1, select: {
          deliveries: { where: { status: { in: ['ACCEPTED', 'DELIVERED'] } }, take: 1, select: { id: true } },
        } },
      } });
      return choices(drafts.filter(row => row.status !== 'PUBLISHED' || !row.publications[0]?.deliveries.length).map(row => ({ id: row.id, title: row.title, href: '/reports/' + row.id,
        detail: [names.get(row.projectId), row.status === 'PUBLISHED' ? 'Ожидает отправки' : row.status === 'ON_REVIEW' ? 'На проверке' : 'Черновик'].filter(Boolean).join(' · ') })));
    };
    compute.approvals = async () => choices((await approvals).map(row => ({ id: row.id, title: row.title,
      detail: row.dueDate && row.dueDate < now ? 'Срок истёк' : 'Ожидает ответа', href: '/projects/' + row.projectId + '#approvals' })));
    compute.lateApprovals = async () => choices((await approvals).filter(row => row.dueDate && row.dueDate < now).map(row => ({
      id: row.id, title: row.title, detail: row.dueDate?.toISOString().slice(0, 10), href: '/projects/' + row.projectId + '#approvals',
    })));
    compute.briefs = async () => {
      const rows = await this.prisma.clientBrief.findMany({ where: { archivedAt: null, trashedAt: null, status: 'SENT',
        client: { companyId: actor.companyId, archivedAt: null, trashedAt: null, ...(selected.projectId || !workspace ? { id: { in: projects.flatMap(row => row.clientId ? [row.clientId] : []) } } : {}) },
      }, select: { id: true, title: true, client: { select: { name: true } } }, orderBy: { createdAt: 'asc' } });
      return choices(rows.map(row => ({ id: row.id, title: row.title ?? 'Бриф клиента', detail: row.client.name, href: '/brief/' + row.id })));
    };
    compute.events = async () => {
      const data = await this.calendar.list(actor, { from: now.toISOString(), to: new Date(now.getTime() + 7 * DAY).toISOString(),
        projectId: selected.projectId || undefined, userId: selected.userId || undefined,
      });
      return choices(data.events.map(row => ({ id: row.id, title: row.title, detail: row.startsAt.toISOString().slice(0, 10), href: 'href' in row ? row.href : '/calendar' })));
    };
    compute.notifications = async () => {
      const data = await this.notifications.getUserNotifications(actor, 8);
      return { count: data.unreadCount, items: data.items.map(row => ({ id: row.id, title: row.title, detail: row.message, href: row.link ?? undefined })) };
    };
    compute.reminders = async () => {
      const data = await this.notifications.getUserNotifications(actor, 30);
      return choices(data.items.filter(row => ['TASK_DEADLINE', 'CALENDAR_REMINDER', 'TASK_REASSIGNMENT'].includes(row.type))
        .map(row => ({ id: row.id, title: row.title, detail: row.message, href: row.link ?? undefined })));
    };
    compute.chat = async () => ({ count: (await this.chat.getUnreadCount(actor)).unreadCount,
      items: [{ id: 'chat', title: 'Открыть чаты', href: '/chat' }] });
    const widgets = await Promise.all(saved.widgets.map(async key => {
      try { return { key, ...await compute[key]!() }; }
      catch { return { key, count: null, items: [], error: true }; }
    }));
    return { settings: { ...saved, ...selected }, widgets, catalog: this.allowed(actor).map(key => ({ key, label: CATALOG[key].label })),
      projects: projectOptions.map(({ id, name }) => ({ id, name })), members: members.map(row => ({ id: row.userId, name: personFullName(row.user) })),
    };
  }
}
