import { throwIfForeignKeyConflict } from '../common/helpers';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Action } from '@crm/access';
import { metricMonth, nextMonth, percentage, visibility } from '../analytics/metrics';
import { NotificationType, Prisma, ReportStatus, TaskLifecycleStatus } from '@prisma/client';
import { AuthPayload } from '../auth/auth.types';
import { scopeFor } from '../access';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { primaryContactEmail, primaryContactEmailSelection } from '../clients/primary-contact';
import { NotificationsService } from '../notifications/notifications.service';
import { projectWhere, reportWhere, taskViewWhere } from '../object-access';
import { PrismaService } from '../prisma/prisma.service';
import { projectSlug, resolveProjectId } from '../projects/slugs';
import { responsibleMember } from '../projects/team';

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

const EDITABLE_STATUSES: ReportStatus[] = [ReportStatus.DRAFT, ReportStatus.ON_REVIEW];

export interface MetricPair {
  plan: number | null;
  fact: number | null;
  pct: number | null;
}

export interface ReportSnapshot {
  month: string;
  metrics: {
    traffic: MetricPair;
    leads: MetricPair;
    top10: MetricPair;
    visibilityTop10: number | null;
  };
  tasks: Array<{
    id: string;
    title: string;
    reportNote: string | null;
    spentHours: number;
    completedAt: string | null;
  }>;
}

function asNumber(value: { toString(): string } | number | null | undefined): number {
  if (value == null) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function monthLabel(month: string): string {
  const [year, raw] = month.split('-');
  const name = MONTHS[Number(raw) - 1] ?? month;
  return `${name} ${year}`;
}

export function reportTitle(month: string): string {
  return `Отчёт по SEO за ${monthLabel(month)}`;
}

function monthRange(month: string): { start: Date; end: Date; periodMonth: Date } {
  const start = new Date(metricMonth(month) + '-01T00:00:00.000Z');
  const end = nextMonth(month);
  return { start, end, periodMonth: start };
}

function inRange(date: Date | null | undefined, start: Date, end: Date): boolean {
  return !!date && date >= start && date < end;
}

function emptySnapshot(month: string): ReportSnapshot {
  const blank = { plan: null, fact: null, pct: null };
  return {
    month,
    metrics: { traffic: blank, leads: blank, top10: blank, visibilityTop10: null },
    tasks: [],
  };
}

export function readSnapshot(value: unknown, month: string): ReportSnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptySnapshot(month);
  const raw = value as Partial<ReportSnapshot>;
  const metrics = raw.metrics;
  const pair = (key: 'traffic' | 'leads' | 'top10'): MetricPair => {
    const item = metrics?.[key];
    return {
      plan: item?.plan == null ? null : asNumber(item.plan),
      fact: item?.fact == null ? null : asNumber(item.fact),
      pct: item?.pct == null ? null : asNumber(item.pct),
    };
  };
  const tasks = Array.isArray(raw.tasks) ? raw.tasks : [];
  return {
    month: typeof raw.month === 'string' ? raw.month : month,
    metrics: {
      traffic: pair('traffic'),
      leads: pair('leads'),
      top10: pair('top10'),
      visibilityTop10: metrics?.visibilityTop10 == null ? null : asNumber(metrics.visibilityTop10),
    },
    tasks: tasks.map((task) => ({
      id: typeof task.id === 'string' ? task.id : '',
      title: typeof task.title === 'string' ? task.title : '',
      reportNote: typeof task.reportNote === 'string' ? task.reportNote : null,
      spentHours: asNumber(task.spentHours),
      completedAt: typeof task.completedAt === 'string' ? task.completedAt : null,
    })),
  };
}

function shortName(user: { firstName: string; lastName: string }): string {
  const initial = user.firstName.trim().charAt(0);
  return initial ? `${initial}. ${user.lastName}` : user.lastName;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async generateReport(actor: AuthPayload, projectId: string, month: string, summaryText?: string) {
    const { periodMonth } = monthRange(month);
    const summary = summaryText === undefined ? undefined : summaryText.trim() || null;
    const saved = await this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const live = await currentActor(tx, actor);
      const project = await tx.project.findFirst({
        where: { ...projectWhere(live, 'report.draft'), id: resolveProjectId(projectId), archivedAt: null },
        select: { id: true, companyId: true },
      });
      if (!project) throw new NotFoundException('Проект не найден');
      const existing = await tx.report.findUnique({ where: { projectId_month: { projectId: project.id, month } } });
      if (existing) await this.assertDraftAuthority(tx, live, existing);
      const snapshot = await this.buildSnapshot(live, project.id, month, tx);
      if (existing) {
        const result = await tx.report.updateMany({
          where: { id: existing.id, status: { in: EDITABLE_STATUSES }, archivedAt: null },
          data: {
            title: reportTitle(month),
            snapshot: snapshot as unknown as Prisma.InputJsonValue,
            ...(summary !== undefined ? { summaryText: summary } : {}),
          },
        });
        if (!result.count) throw new ConflictException('Опубликованная версия отчёта доступна только для чтения');
      }
      const report = existing ?? await tx.report.create({
            data: {
              projectId: project.id,
              companyId: project.companyId,
              authorId: live.sub,
              periodMonth,
              month,
              title: reportTitle(month),
              status: ReportStatus.DRAFT,
              summaryText: summary ?? null,
              snapshot: snapshot as unknown as Prisma.InputJsonValue,
            },
          });

      await tx.reportTask.deleteMany({ where: { reportId: report.id } });
      const taskIds = snapshot.tasks.map((task) => task.id).filter(Boolean);
      if (taskIds.length) {
        await tx.reportTask.createMany({
          data: taskIds.map((taskId) => ({ reportId: report.id, taskId })),
        });
      }
      return report;
    });

    await this.notifyReportReady(actor.companyId, saved.projectId, saved.title);
    return this.present(saved.id);
  }

  async getCompanyReports(actor: AuthPayload, filter?: { month?: string; status?: string }) {
    const month = filter?.month && /^\d{4}-\d{2}$/.test(filter.month) ? filter.month : undefined;
    const status = filter?.status && (Object.values(ReportStatus) as string[]).includes(filter.status)
      ? (filter.status as ReportStatus)
      : undefined;

    const rows = await this.prisma.report.findMany({
      where: { ...reportWhere(actor, 'report.view'), ...(month ? { month } : {}), ...(status ? { status } : {}) },
      orderBy: [{ month: 'desc' }, { createdAt: 'desc' }],
      include: {
        project: {
          include: {
            client: {
              select: {
                name: true,
                contactEmail: true,
                contacts: primaryContactEmailSelection,
              },
            },
            members: {
              where: { projectRole: 'PM', membership: { isActive: true, blockedAt: null }, user: { blockedAt: null } },
              include: { user: { select: { firstName: true, lastName: true } } },
            },
          },
        },
      },
    });

    return rows.map((row) => {
      const manager = responsibleMember(row.project.members, 'PM');
      const clientEmail = primaryContactEmail(row.project.client);
      return {
        id: row.id,
        projectId: row.projectId,
        projectSlug: projectSlug(row.projectId),
        projectName: row.project.name,
        domain: row.project.domain,
        clientName: row.project.client?.name ?? '',
        clientEmail,
        month: row.month,
        title: row.title,
        status: row.status,
        publicToken: !row.authorId && row.sentAt ? row.publicToken : null,
        summaryText: row.summaryText,
        sentAt: row.sentAt,
        sentToEmail: row.sentToEmail,
        authorName: manager ? shortName(manager.user) : 'Агентство',
      };
    });
  }

  async getReport(actor: AuthPayload, reportId: string) {
    const report = await this.prisma.report.findFirst({
      where: { ...reportWhere(actor, 'report.view'), id: reportId },
      include: {
        company: { select: { name: true, logo: true } },
        project: {
          include: {
            client: {
              select: {
                id: true,
                name: true,
                contactEmail: true,
                logo: true,
                contacts: primaryContactEmailSelection,
              },
            },
            tasks: {
              where: taskViewWhere(actor),
              orderBy: { createdAt: 'asc' },
              select: { id: true, title: true, reportNote: true, actualHours: true, plannedHours: true, isInReport: true, lifecycleStatus: true },
            },
          },
        },
        includedTasks: { select: { taskId: true } },
      },
    });
    if (!report) throw new NotFoundException('Отчёт не найден');
    const includedIds = new Set(report.includedTasks.map((it) => it.taskId));
    return {
      id: report.id,
      projectId: report.projectId,
      projectSlug: projectSlug(report.projectId),
      projectName: report.project.name,
      domain: report.project.domain,
      targetKpis: Array.isArray(report.project.targetKpis) ? report.project.targetKpis : ['traffic', 'leads'],
      companyName: report.company.name,
      clientName: report.project.client?.name ?? '',
      clientEmail: primaryContactEmail(report.project.client),
      month: report.month,
      title: report.title,
      status: report.status,
      publicToken: !report.authorId && report.sentAt ? report.publicToken : null,
      summaryText: report.summaryText ?? '',
      sentAt: report.sentAt,
      approvedAt: report.approvedAt,
      sentToEmail: report.sentToEmail,
      snapshot: readSnapshot(report.snapshot, report.month),
      includedTaskIds: [...includedIds],
      availableTasks: report.project.tasks.map((t) => ({
        id: t.id,
        title: t.title,
        reportNote: t.reportNote ?? '',
        spentHours: asNumber(t.actualHours),
        status: t.lifecycleStatus,
        isInReport: t.isInReport,
        included: includedIds.has(t.id),
      })),
    };
  }

  async updateReport(
    actor: AuthPayload,
    reportId: string,
    dto: { title?: string; summaryText?: string; taskIds?: string[] },
  ) {
    await this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const live = await currentActor(tx, actor);
      const report = await this.owned(live, reportId, 'report.draft', tx);
      await this.assertDraftAuthority(tx, live, report);
      const snapshot = readSnapshot(report.snapshot, report.month);

    if (dto.taskIds) {
      const { start, end } = monthRange(report.month);
      const selected = await tx.task.findMany({
        where: { ...taskViewWhere(live), id: { in: dto.taskIds }, projectId: report.projectId },
        include: { timeLogs: { where: { loggedAt: { gte: start, lt: end } } }, statusHistory: { where: { newStatus: TaskLifecycleStatus.DONE }, orderBy: { createdAt: 'desc' }, take: 1 } },
        orderBy: { createdAt: 'asc' },
      });
      if (selected.length !== new Set(dto.taskIds).size) {
        throw new BadRequestException('Выбранные задачи должны принадлежать отчётному проекту');
      }
      snapshot.tasks = selected.map((task) => {
        const spent = task.timeLogs.reduce((sum, row) => sum + asNumber(row.hours), 0);
        const doneAt = task.statusHistory[0]?.createdAt ?? null;
        return {
          id: task.id,
          title: task.title,
          reportNote: task.reportNote,
          spentHours: round1(spent),
          completedAt: task.lifecycleStatus === TaskLifecycleStatus.DONE && doneAt ? doneAt.toISOString() : null,
        };
      });
    }

      const result = await tx.report.updateMany({
        where: { id: report.id, status: { in: EDITABLE_STATUSES }, archivedAt: null },
        data: {
          ...(dto.title?.trim() ? { title: dto.title.trim() } : {}),
          ...(dto.summaryText !== undefined ? { summaryText: dto.summaryText.trim() || null } : {}),
          ...(dto.taskIds ? { snapshot: snapshot as unknown as Prisma.InputJsonValue } : {}),
        },
      });
      if (!result.count) throw new ConflictException('Опубликованная версия отчёта доступна только для чтения');
      if (dto.taskIds) {
        await tx.reportTask.deleteMany({ where: { reportId: report.id } });
        await tx.reportTask.createMany({
          data: snapshot.tasks.map((task) => ({ reportId: report.id, taskId: task.id })),
        });
      }
    });

    return this.getReport(actor, reportId);
  }

  async deleteReport(actor: AuthPayload, reportId: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockCompany(tx, actor.companyId);
        const live = await currentActor(tx, actor);
        const report = await this.owned(live, reportId, 'report.draft', tx);
        await this.assertDraftAuthority(tx, live, report);
        if (report.status !== 'DRAFT') throw new ConflictException('В архив можно отправить черновик');
        if (await tx.reportPublication.count({ where: { reportId } })) {
          throw new ConflictException('У отчёта есть история публикаций');
        }
        await tx.report.update({ where: { id: reportId }, data: { archivedAt: new Date() } });
        return { id: reportId };
      });
    } catch (error) {
      throwIfForeignKeyConflict(error, 'Опубликованный отчёт и история отправки сохраняются');
      throw error;
    }
  }

  async updateStatus(actor: AuthPayload, reportId: string, status: ReportStatus) {
    await this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const live = await currentActor(tx, actor);
      const report = await this.owned(live, reportId, status === 'DRAFT' ? 'report.review' : 'report.draft', tx);
      if (report.status === status) return;
      if (report.status === 'DRAFT' && status === 'ON_REVIEW') {
        await this.assertDraftAuthority(tx, live, report);
      } else if (status === 'DRAFT' && (report.status === 'ON_REVIEW' || report.status === 'PUBLISHED')) {
        // A separate working revision can be opened after review or publication.
      } else {
        throw new ConflictException('Переход статуса отчёта недоступен');
      }
      await tx.report.update({ where: { id: report.id }, data: { status } });
      await tx.activityLog.create({ data: { companyId: live.companyId, projectId: report.projectId, actorId: live.sub,
        action: 'report.status', entity: 'Report', entityId: report.id, summary: 'Изменён статус черновика отчёта',
        metadata: { previous: report.status, status },
      } });
    });
    return this.present(reportId);
  }

  async getPublicReport(publicToken: string) {
    const report = await this.prisma.report.findFirst({
      where: {
        publicToken, authorId: null, publications: { none: {} },
        status: { in: [ReportStatus.SENT, ReportStatus.APPROVED] },
        sentAt: { not: null },
        archivedAt: null,
        project: { trashedAt: null },
      },
      include: {
        company: {
          select: {
            name: true,
            members: {
              where: { role: 'owner' },
              include: { user: { select: { firstName: true, lastName: true, email: true, phone: true } } },
              take: 1,
            },
          },
        },
        project: {
          include: {
            client: { select: { name: true } },
            members: {
              where: { projectRole: 'PM', membership: { isActive: true, blockedAt: null }, user: { blockedAt: null } },
              orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }],
              include: { user: { select: { firstName: true, lastName: true, email: true, phone: true } } },
              take: 2,
            },
          },
        },
      },
    });
    if (!report) throw new NotFoundException('Отчёт не найден');

    const manager = responsibleMember(report.project.members, 'PM')?.user ?? report.company.members[0]?.user ?? null;
    const snapshot = readSnapshot(report.snapshot, report.month);
    const tasks = snapshot.tasks.map(({ title, reportNote, spentHours, completedAt }) => ({
      title, reportNote, spentHours, completedAt,
    }));
    return {
      legacy: true,
      title: report.title,
      month: report.month,
      monthLabel: monthLabel(report.month),
      status: report.status,
      summaryText: report.summaryText,
      sentAt: report.sentAt,
      agency: {
        name: report.company.name,
        managerName: manager ? `${manager.firstName} ${manager.lastName}`.trim() : '',
        phone: manager?.phone ?? '',
        email: manager?.email ?? '',
      },
      project: {
        name: report.project.name,
        domain: report.project.domain ?? '',
        clientName: report.project.client?.name ?? '',
      },
      snapshot: { ...snapshot, tasks: tasks.map(({ title, reportNote, completedAt }) => ({ title, reportNote, completedAt })) },
    };
  }

  private async notifyReportReady(companyId: string, projectId: string, title: string) {
    const [owner, pm] = await Promise.all([
      this.prisma.companyMember.findFirst({
        where: { companyId, role: 'owner', isActive: true },
        select: { userId: true },
      }),
      this.prisma.projectMember.findFirst({
        where: { projectId, projectRole: 'PM' },
        select: { userId: true },
      }),
    ]);
    const userId = owner?.userId ?? pm?.userId;
    if (!userId) return;
    await this.notifications.createNotification({
      companyId,
      userId,
      type: NotificationType.REPORT_READY,
      title: 'Отчёт готов',
      message: `Месячный отчёт «${title}» сформирован и готов к отправке.`,
      link: '/reports',
    });
  }

  private async owned(actor: AuthPayload, reportId: string, action: Action, db: Prisma.TransactionClient = this.prisma) {
    const report = await db.report.findFirst({
      where: { ...reportWhere(actor, action), id: reportId },
    });
    if (!report) throw new NotFoundException('Отчёт не найден');
    return report;
  }

  private async assertDraftAuthority(db: Prisma.TransactionClient, actor: AuthPayload, report: { id: string; authorId: string | null }) {
    if (report.authorId === actor.sub) return;
    if (scopeFor(actor, 'report.review') !== 'deny' && await db.report.findFirst({
      where: { ...reportWhere(actor, 'report.review'), id: report.id }, select: { id: true },
    })) return;
    throw new ForbiddenException('Черновик редактирует автор или сотрудник с правом проверки');
  }

  private async present(id: string) {
    const report = await this.prisma.report.findUnique({
      where: { id },
      include: {
        project: {
          include: {
            client: {
              select: {
                name: true,
                contactEmail: true,
                contacts: primaryContactEmailSelection,
              },
            },
          },
        },
      },
    });
    if (!report) throw new NotFoundException('Отчёт не найден');
    return {
      id: report.id,
      projectId: report.projectId,
      clientName: report.project.client?.name ?? '',
      clientEmail: primaryContactEmail(report.project.client),
      month: report.month,
      title: report.title,
      status: report.status,
      publicToken: !report.authorId && report.sentAt ? report.publicToken : null,
      summaryText: report.summaryText,
      snapshot: readSnapshot(report.snapshot, report.month),
    };
  }

  private async buildSnapshot(actor: AuthPayload, projectId: string, month: string, db: Prisma.TransactionClient): Promise<ReportSnapshot> {
    const { start, end } = monthRange(month);
    const source = await db.projectSource.findUnique({ where: { projectId }, select: { searchEngine: true } });
    const [metric, queries, tasks] = await Promise.all([
      db.projectMonthlyMetric.findUnique({ where: { projectId_month: { projectId, month } } }),
      db.searchQuery.findMany({
        where: { projectId, archivedAt: null },
        include: { positions: {
          where: { checkedAt: { gte: start, lt: end }, engine: { equals: source?.searchEngine ?? 'YANDEX', mode: 'insensitive' } },
          orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }], take: 1,
        } },
      }),
      db.task.findMany({
        where: { ...taskViewWhere(actor), projectId, isInReport: true },
        include: {
          timeLogs: { where: { loggedAt: { gte: start, lt: end } } },
          statusHistory: { where: { newStatus: TaskLifecycleStatus.DONE }, orderBy: { createdAt: 'desc' }, take: 1 },
        },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const visibilityTop10 = visibility(queries);
    const metricPair = (plan: number | null | undefined, fact: number | null | undefined) => ({
      plan: plan ?? null, fact: fact ?? null, pct: percentage(fact, plan),
    });
    const traffic = metricPair(metric?.plannedTraffic, metric?.actualTraffic);
    const leads = metricPair(metric?.plannedLeads, metric?.actualLeads);
    const top10 = metricPair(metric?.plannedTop10, metric?.actualTop10);

    const included = tasks.filter((task) => this.taskInMonth(task, start, end));

    return {
      month,
      metrics: { traffic, leads, top10, visibilityTop10 },
      tasks: included.map((task) => {
        const spent = task.timeLogs.reduce((sum, row) => sum + asNumber(row.hours), 0);
        const doneAt = task.statusHistory[0]?.createdAt ?? null;
        return {
          id: task.id,
          title: task.title,
          reportNote: task.reportNote,
          spentHours: round1(spent),
          completedAt: task.lifecycleStatus === TaskLifecycleStatus.DONE && doneAt ? doneAt.toISOString() : null,
        };
      }),
    };
  }

  private taskInMonth(
    task: {
      lifecycleStatus: TaskLifecycleStatus;
      createdAt: Date;
      deadline: Date | null;
      timeLogs: { loggedAt: Date }[];
      statusHistory: { createdAt: Date }[];
    },
    start: Date,
    end: Date,
  ): boolean {
    const touched = [task.createdAt, task.deadline, ...task.timeLogs.map((row) => row.loggedAt), ...task.statusHistory.map((row) => row.createdAt)]
      .some((date) => inRange(date, start, end));
    const doneThisMonth = task.lifecycleStatus === TaskLifecycleStatus.DONE && inRange(task.deadline, start, end);
    return touched || doneThisMonth;
  }
}
