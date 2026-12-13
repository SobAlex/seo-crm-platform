import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { can, profileOf } from '@crm/access';
import { accessRole, scopeFor } from '../access';
import type { AuthPayload } from '../auth/auth.types';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { personFullName } from '../common/helpers';
import { projectWhere, reportWhere, taskViewWhere } from '../object-access';
import { PrismaService } from '../prisma/prisma.service';
import type { CalendarEventDto } from './dto';

const DAY = 86_400_000;
const projectActive = { archivedAt: null, trashedAt: null, status: { not: 'ARCHIVED' as const } };
const eventCategories = ['TASK', 'REPORT', 'APPROVAL', 'VACATION', 'MEETING', 'CALL', 'TEAM_MEETING', 'REMINDER', 'OTHER'];

function timestamp(value: string | undefined): Date {
  const date = new Date(value ?? '');
  if (!Number.isFinite(date.getTime()) || !value || !/(Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    throw new BadRequestException('Укажите дату, время и часовой пояс');
  }
  return date;
}

@Injectable()
export class CalendarService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: AuthPayload, query: { from?: string; to?: string; projectId?: string; userId?: string; kind?: string }) {
    const from = timestamp(query.from), to = timestamp(query.to);
    if (from >= to || to.getTime() - from.getTime() > 65 * DAY) throw new BadRequestException('Выберите период до 65 дней');
    if (query.kind && !eventCategories.includes(query.kind)) throw new BadRequestException('Этот тип событий недоступен');
    const chosen = query.projectId ? { id: query.projectId } : {};
    const projects = { ...projectWhere(actor, 'project.view'), ...projectActive, ...chosen };
    const member = query.userId || undefined;
    const canViewAll = profileOf(accessRole(actor.role)) === 'owner' || scopeFor(actor, 'project.view') === 'workspace';
    const range = { gte: from, lt: to };
    const filterProject = query.projectId ? { projectId: query.projectId } : {};
    const manualTypes = ['MEETING', 'CALL', 'TEAM_MEETING', 'REMINDER', 'OTHER'] as const;
    const manualKind = manualTypes.find(kind => kind === query.kind);
    const [visibleProjects, employees, clients, manual, tasks, reports, approvals, vacations] = await Promise.all([
      this.prisma.project.findMany({ where: { ...projectWhere(actor, 'project.view'), ...projectActive }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.prisma.companyMember.findMany({ where: { companyId: actor.companyId, isActive: true, blockedAt: null,
        role: { notIn: ['client', 'contractor'] }, user: { blockedAt: null } },
      select: { userId: true, user: { select: { firstName: true, lastName: true } } }, orderBy: { user: { lastName: 'asc' } } }),
      scopeFor(actor, 'client.view') === 'workspace' ? this.prisma.client.findMany({ where: { companyId: actor.companyId,
        archivedAt: null, trashedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' },
      }) : [],
      (!query.kind || manualKind) ? this.prisma.calendarEvent.findMany({ where: { AND: [this.manualScope(actor),
        { startsAt: range, ...(manualKind && { kind: manualKind }), ...filterProject,
          ...(member && { participants: { some: { userId: member } } }),
        }], }, include: { participants: { select: { userId: true } } } }) : [],
      (!query.kind || query.kind === 'TASK') ? this.prisma.task.findMany({ where: { AND: [taskViewWhere(actor), {
        ...filterProject, deadline: range, lifecycleStatus: { not: 'DONE' },
        ...(member && { OR: [{ assigneeId: member }, { reporterId: member }, { assignees: { some: { userId: member } } }] }),
      }] }, select: { id: true, title: true, deadline: true, projectId: true, project: { select: { name: true } } } }) : [],
      (!query.kind || query.kind === 'REPORT') && scopeFor(actor, 'report.view') !== 'deny'
        ? this.prisma.report.findMany({ where: { ...reportWhere(actor, 'report.view'), project: { ...projectWhere(actor, 'report.view'), ...projectActive },
        ...filterProject, status: { in: ['DRAFT', 'ON_REVIEW'] }, dueAt: range,
        ...(member && { OR: [{ authorId: member }, { project: { members: { some: { userId: member, projectRole: 'PM' } } } }] }),
      }, select: { id: true, title: true, dueAt: true, projectId: true, project: { select: { name: true } } } }) : [],
      (!query.kind || query.kind === 'APPROVAL') ? this.prisma.clientApproval.findMany({ where: { companyId: actor.companyId,
        ...filterProject, project: projects, sentAt: { not: null }, status: 'PENDING', dueDate: range,
        ...(member && { requestedById: member }),
      }, select: { id: true, title: true, dueDate: true, projectId: true, project: { select: { name: true } } } }) : [],
      (!query.kind || query.kind === 'VACATION') && !query.projectId ? this.prisma.employeeVacation.findMany({ where: {
        companyId: actor.companyId, startDate: { lt: to }, endDate: { gte: new Date(new Date(from).setUTCHours(0, 0, 0, 0)) },
        ...(!canViewAll ? { OR: [{ userId: actor.sub }, { coverUserId: actor.sub }] } : {}), ...(member && { userId: member }),
      }, select: { id: true, startDate: true, endDate: true, user: { select: { firstName: true, lastName: true } } } }) : [],
    ]);
    if (query.projectId && !visibleProjects.some(row => row.id === query.projectId) || member && !employees.some(row => row.userId === member)) {
      throw new NotFoundException('Фильтр недоступен');
    }
    const events = [
      ...manual.map(event => this.present(event, actor)),
      ...tasks.map(task => ({ id: task.id, kind: 'TASK', title: task.title, startsAt: task.deadline!, projectId: task.projectId,
        context: task.project.name, href: '/tasks/' + task.id })),
      ...reports.map(report => ({ id: report.id, kind: 'REPORT', title: report.title, startsAt: report.dueAt!, projectId: report.projectId,
        context: report.project.name, href: '/reports/' + report.id })),
      ...approvals.map(row => ({ id: row.id, kind: 'APPROVAL', title: row.title, startsAt: row.dueDate!, projectId: row.projectId,
        context: row.project.name, href: '/projects/' + row.projectId + '#approvals' })),
      ...vacations.map(vacation => ({ id: vacation.id, kind: 'VACATION', title: 'Отпуск · ' + personFullName(vacation.user),
        startsAt: vacation.startDate, allDay: true, endsOn: vacation.endDate.toISOString().slice(0, 10), href: '/executors?tab=vacations' })),
    ].sort((left, right) => left.startsAt.getTime() - right.startsAt.getTime() || left.id.localeCompare(right.id));
    return { events, projects: visibleProjects, clients,
      employees: employees.map(row => ({ id: row.userId, name: personFullName(row.user) })),
    };
  }

  async save(actor: AuthPayload, dto: CalendarEventDto, id?: string) {
    if (dto.projectId && dto.clientId) throw new BadRequestException('Выберите проект или клиента');
    const startsAt = timestamp(dto.startsAt);
    const remindAt = dto.remindAt ? timestamp(dto.remindAt) : null;
    if (remindAt && remindAt > startsAt) throw new BadRequestException('Напоминание должно предшествовать событию');
    const title = dto.title.trim();
    if (!title) throw new BadRequestException('Укажите название');
    return this.prisma.$transaction(async tx => {
      await lockCompany(tx, actor.companyId);
      const live = await currentActor(tx, actor);
      if (id) await this.owned(tx, live, id);
      const projectId = dto.projectId || null;
      const clientId = dto.clientId || null;
      if (projectId && !await tx.project.findFirst({ where: { ...projectWhere(live, 'project.view'), ...projectActive, id: projectId }, select: { id: true } })) {
        throw new NotFoundException('Проект не найден');
      }
      if (clientId && (scopeFor(live, 'client.view') !== 'workspace' || !await tx.client.findFirst({
        where: { id: clientId, companyId: live.companyId, archivedAt: null, trashedAt: null }, select: { id: true },
      }))) throw new NotFoundException('Клиент не найден');
      const participantIds = [...new Set([live.sub, ...(dto.participantIds ?? [])])];
      const members = await tx.companyMember.findMany({ where: { companyId: live.companyId, userId: { in: participantIds },
        role: { notIn: ['client', 'contractor'] }, isActive: true, blockedAt: null, user: { blockedAt: null },
      }, select: { userId: true, role: true } });
      if (members.length !== participantIds.length) throw new NotFoundException('Участник недоступен');
      if (projectId) {
        const scoped = members.filter(member => !can(accessRole(member.role), 'project.view', { isMember: false })).map(member => member.userId);
        const allowed = await tx.projectMember.findMany({ where: { projectId, userId: { in: scoped } }, distinct: 'userId', select: { userId: true } });
        if (allowed.length !== scoped.length) throw new ForbiddenException('У участника нет доступа к проекту');
      }
      if (clientId && members.some(member => !can(accessRole(member.role), 'client.view'))) throw new ForbiddenException('У участника нет доступа к карточкам клиентов');
      const fields = { title, kind: dto.kind, description: dto.description?.trim() || null, startsAt, remindAt,
        durationMin: dto.durationMin, projectId, clientId };
      if (id) await tx.calendarParticipant.deleteMany({ where: { eventId: id } });
      const event = id ? await tx.calendarEvent.update({ where: { id }, data: fields })
        : await tx.calendarEvent.create({ data: { ...fields, companyId: live.companyId, createdById: live.sub } });
      const participants = participantIds.map(userId => ({ userId, companyId: live.companyId, eventId: event.id }));
      await tx.calendarParticipant.createMany({ data: participants });
      return this.present({ ...event, participants }, live);
    });
  }

  async cancel(actor: AuthPayload, id: string) {
    return this.prisma.$transaction(async tx => {
      await lockCompany(tx, actor.companyId);
      const live = await currentActor(tx, actor);
      await this.owned(tx, live, id);
      await tx.calendarEvent.update({ where: { id }, data: { canceledAt: new Date() } });
      return { id };
    });
  }

  private manualScope(actor: AuthPayload): Prisma.CalendarEventWhereInput {
    return { companyId: actor.companyId, canceledAt: null,
      OR: [{ createdById: actor.sub }, { participants: { some: { userId: actor.sub } } }],
      AND: [
        { OR: [{ projectId: null }, { project: { ...projectWhere(actor, 'project.view'), ...projectActive } }] },
        { OR: [{ clientId: null }, ...(scopeFor(actor, 'client.view') === 'workspace' ? [{ client: { trashedAt: null, archivedAt: null } }] : [])] },
      ],
    };
  }

  private async owned(tx: Prisma.TransactionClient, actor: AuthPayload, id: string) {
    const event = await tx.calendarEvent.findFirst({ where: { ...this.manualScope(actor), id, createdById: actor.sub }, select: { id: true } });
    if (!event) throw new NotFoundException('Событие не найдено или недоступно для изменения');
  }

  private present(event: { id: string; kind: string; title: string; description: string | null; startsAt: Date;
    durationMin: number; remindAt: Date | null; projectId: string | null; clientId: string | null;
    createdById: string | null; participants: { userId: string }[] }, actor: AuthPayload,
  ) {
    return { id: event.id, kind: event.kind, title: event.title, description: event.description, startsAt: event.startsAt,
      durationMin: event.durationMin, remindAt: event.remindAt, projectId: event.projectId, clientId: event.clientId,
      participantIds: event.participants.map(row => row.userId), editable: event.createdById === actor.sub,
    };
  }
}
