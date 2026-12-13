import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService, type NotificationInput } from './notifications.service';

const hour = 60 * 60 * 1000;

@Injectable()
export class WorkRemindersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkRemindersService.name);
  private timer?: NodeJS.Timeout;
  private work?: Promise<void>;

  constructor(private readonly prisma: PrismaService, private readonly notifications: NotificationsService) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      this.work ??= this.run().catch(() => { this.logger.error('Не удалось обработать рабочие напоминания'); })
        .finally(() => { this.work = undefined; });
    }, 5 * 60_000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.work;
  }

  async run(now = new Date()) {
    const hours = Number(process.env.CRM_TASK_REMINDER_HOURS ?? 24);
    if (!Number.isFinite(hours) || hours <= 0 || hours > 168) throw new Error('Invalid reminder interval');
    const project = { archivedAt: null, trashedAt: null, status: { not: 'ARCHIVED' as const }, company: { archivedAt: null } };
    const [tasks, approvals, calendar, broken] = await Promise.all([
      this.prisma.task.findMany({ where: { archivedAt: null, trashedAt: null, lifecycleStatus: { not: 'DONE' }, project,
        deadline: { gte: new Date(now.getTime() - 30 * 24 * hour), lte: new Date(now.getTime() + hours * hour) },
      }, select: { id: true, companyId: true, reporterId: true, assigneeId: true, deadline: true, title: true,
        assignees: { where: { role: 'COLLABORATOR' }, select: { userId: true } },
      } }),
      this.prisma.clientApproval.findMany({ where: { project, status: 'PENDING', sentAt: { not: null },
        dueDate: { gte: new Date(now.getTime() - 30 * 24 * hour), lt: now },
      }, select: { id: true, companyId: true, requestedById: true, projectId: true, title: true, dueDate: true } }),
      this.prisma.calendarEvent.findMany({ where: { company: { archivedAt: null }, canceledAt: null,
        remindAt: { lt: now }, startsAt: { gte: new Date(now.getTime() - 15 * 60_000) },
        OR: [{ projectId: null }, { project }],
      }, select: { id: true, title: true, companyId: true, remindAt: true, participants: { select: { userId: true } } } }),
      this.prisma.task.findMany({ where: { archivedAt: null, trashedAt: null, lifecycleStatus: { not: 'DONE' }, project,
        primaryMembership: { is: { OR: [{ isActive: false }, { blockedAt: { not: null } }, { user: { blockedAt: { not: null } } }] } },
      }, select: { id: true, title: true, projectId: true, companyId: true, reporterId: true, assigneeId: true,
        primaryMembership: { select: { blockedAt: true } },
      } }),
    ]);
    const groups = new Map<string, NotificationInput[]>();
    const add = (event: NotificationInput) => {
      const group = groups.get(event.companyId);
      if (group) group.push(event);
      else groups.set(event.companyId, [event]);
    };
    for (const task of tasks) {
      const deadline = task.deadline!;
      const late = deadline < now;
      for (const userId of new Set([task.reporterId, task.assigneeId, ...task.assignees.map(row => row.userId)])) {
        if (!userId) continue;
        add({ companyId: task.companyId, userId, type: 'TASK_DEADLINE', objectId: task.id,
          eventKey: `task:deadline:${late ? 'late' : 'soon'}:${task.id}:${deadline.toISOString()}`,
          title: late ? 'Срок задачи истёк' : 'Приближается срок задачи', message: task.title, link: '/tasks/' + task.id,
        });
      }
    }
    for (const row of approvals) {
      if (!row.requestedById) continue;
      add({ companyId: row.companyId, userId: row.requestedById, type: 'CLIENT_APPROVAL', objectId: row.id,
        eventKey: `approval:late:${row.id}:${row.dueDate!.toISOString()}`, title: 'Согласование просрочено',
        message: row.title, link: '/projects/' + row.projectId + '#approvals',
      });
    }
    for (const event of calendar) for (const { userId } of event.participants) {
      add({ companyId: event.companyId, userId, type: 'CALENDAR_REMINDER', objectId: event.id,
        eventKey: `calendar:${event.id}:${event.remindAt!.toISOString()}`, title: 'Напоминание календаря',
        message: event.title, link: '/calendar',
      });
    }
    for (const task of broken) {
      add({ companyId: task.companyId, userId: task.reporterId, type: 'TASK_REASSIGNMENT', objectId: task.id,
        eventKey: `task:reassign:${task.id}:${task.assigneeId}:${task.primaryMembership?.blockedAt?.toISOString() ?? 'inactive'}`,
        title: 'Задача требует переназначения', message: task.title, link: '/tasks/' + task.id,
      });
    }
    for (const group of groups.values()) await this.notifications.record(this.prisma, group);
  }
}
