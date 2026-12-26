import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  ProjectStatus,
  type Notification,
  type NotificationType,
  type Prisma,
  type TaskLifecycleStatus,
} from '@prisma/client';
import { scopeFor } from '../access';
import type { AuthPayload } from '../auth/auth.types';
import { taskViewWhere, reportWhere, projectWhere } from '../object-access';
import { PrismaService } from '../prisma/prisma.service';
import { disabledCategories, notificationCategory } from './notification-settings';

export interface NotificationInput {
  companyId: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  link?: string;
  eventKey?: string;
  actorId?: string;
  objectId?: string;
}

type NotificationTask = {
  id: string;
  title: string;
  reporterId: string;
  assigneeId: string | null;
  assignees: { userId: string }[];
};

const statusNames: Record<TaskLifecycleStatus, string> = {
  PLANNED: 'Запланирована',
  IN_PROGRESS: 'В работе',
  ON_REVIEW: 'На проверке',
  REWORK: 'На доработке',
  DONE: 'Завершена',
  WAITING_CLIENT: 'Ждёт клиента',
};

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(db: Prisma.TransactionClient, events: NotificationInput[]) {
    if (!events.length) return;
    const companyId = events[0].companyId;
    const recipients = [...new Set(events.map(event => event.userId))];
    const memberships = await db.companyMember.findMany({ where: { companyId, userId: { in: recipients },
      isActive: true, blockedAt: null, user: { blockedAt: null },
    }, select: { userId: true } });
    const enabled = new Set(memberships.map(member => member.userId));
    const settings = await db.userWorkspacePreference.findMany({ where: { companyId, userId: { in: recipients }, screen: 'notifications' },
      select: { userId: true, settings: true },
    });
    const disabled = new Map(settings.map(row => [row.userId, disabledCategories(row.settings)]));
    const data = events.filter(event => event.companyId === companyId && enabled.has(event.userId) && event.userId !== event.actorId &&
      !disabled.get(event.userId)?.includes(notificationCategory(event.type)))
      .map(event => ({ ...event, category: notificationCategory(event.type) }));
    if (data.length) await db.notification.createMany({ data, skipDuplicates: true });
  }

  async taskRecipients(tx: Prisma.TransactionClient, actor: AuthPayload, task: NotificationTask, isInternal = false) {
    const participants = [...new Set([task.reporterId, task.assigneeId, ...task.assignees.map((item) => item.userId)])]
      .filter((id): id is string => id !== null && id !== actor.sub);
    const recipients = await tx.companyMember.findMany({
      where: {
        companyId: actor.companyId, userId: { in: participants }, isActive: true, blockedAt: null,
        role: { notIn: isInternal ? ['client', 'contractor'] : ['client'] }, user: { blockedAt: null },
      },
      select: { id: true, userId: true, role: true },
    });
    const eligibleRecipients = [];
    for (const recipient of recipients) {
      const recipientContext = { ...actor, sub: recipient.userId, memberId: recipient.id, role: recipient.role };
      if (await tx.task.findFirst({ where: { ...taskViewWhere(recipientContext), id: task.id }, select: { id: true } })) {
        eligibleRecipients.push(recipient);
      }
    }
    return eligibleRecipients;
  }

  async recordTaskStatus(tx: Prisma.TransactionClient, actor: AuthPayload, task: NotificationTask,
    previous: TaskLifecycleStatus, next: TaskLifecycleStatus, historyId: string, commentId?: string,
  ) {
    const recipients = await this.taskRecipients(tx, actor, task);
    if (!recipients.length) return;
    const author = await tx.user.findUniqueOrThrow({ where: { id: actor.sub }, select: { firstName: true, lastName: true } });
    const initiator = [author.firstName, author.lastName].filter(Boolean).join(' ');
    await this.record(tx, recipients.map(recipient => ({
      companyId: actor.companyId,
      userId: recipient.userId,
      actorId: actor.sub,
      objectId: task.id,
      type: 'TASK_STATUS_CHANGED',
      eventKey: 'task:status:' + historyId,
      title: task.title,
      message: `${statusNames[previous]} → ${statusNames[next]} · ${initiator}`,
      link: '/tasks/' + task.id + (commentId ? '#comment-' + commentId : ''),
    })));
  }

  async createNotification(data: NotificationInput): Promise<void> {
    try { await this.record(this.prisma, [data]); }
    catch { this.logger.error(`Не удалось записать уведомление ${data.type}`); }
  }

  async getUserNotifications(actor: AuthPayload, limit = 20) {
    const rows = await this.prisma.notification.findMany({ where: { userId: actor.sub, companyId: actor.companyId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const allowed = await this.visible(actor, rows);
    return { items: allowed.slice(0, limit).map(({ actorId, eventKey, category, objectId, ...row }) => ({ ...row,
      ...(actor.role === 'contractor' && objectId && ['tasks', 'deadlines'].includes(category ?? '') ? { link: '/tasks/assigned?task=' + objectId + (row.link?.match(/#comment-[\w-]+$/)?.[0] ?? '') } : {}),
    })),
      unreadCount: allowed.filter(row => !row.isRead).length,
    };
  }

  async markAsRead(actor: AuthPayload, id: string) {
    const row = await this.prisma.notification.findFirst({ where: { id, userId: actor.sub, companyId: actor.companyId } });
    if (!row || !(await this.visible(actor, [row])).length) throw new NotFoundException('Уведомление не найдено');
    if (!row.isRead) await this.prisma.notification.update({ where: { id: row.id }, data: { isRead: true } });
    return { id, isRead: true };
  }

  async markAllAsRead(actor: AuthPayload) {
    const result = await this.prisma.notification.updateMany({ where: { userId: actor.sub, companyId: actor.companyId, isRead: false }, data: { isRead: true } });
    return { updated: result.count };
  }

  private async visible(actor: AuthPayload, rows: Notification[]) {
    const category = (row: Notification) => notificationCategory(row.type);
    const taskId = (row: Notification) => row.objectId ?? row.link?.match(/^\/tasks\/(?!assigned(?:$|\?))([^/?#]+)/)?.[1]
      ?? row.link?.match(/[?&]task=([^&#]+)/)?.[1];
    const ids = (filter: (row: Notification) => boolean, getId: (row: Notification) => string | null | undefined) =>
      [...new Set(rows.filter(filter).map(getId).filter((id): id is string => Boolean(id)))];
    const taskCategories = ['tasks', 'deadlines'];
    const taskIds = ids(row => taskCategories.includes(category(row)), taskId);
    const projectIds = ids(
      (row) => row.type === 'PROJECT_ASSIGNED',
      (row) => row.objectId,
    );
    const roomIds = ids(row => category(row) === 'chat', row => row.objectId);
    const reportIds = ids(row => category(row) === 'reports', row => row.objectId);
    const calendarIds = ids(row => category(row) === 'calendar', row => row.objectId).filter(id => /^[a-f\d-]{36}$/.test(id));
    const approvalIds = ids(row => row.type === 'CLIENT_APPROVAL', row => row.objectId);
    const briefIds = ids(row => row.type === 'BRIEF_COMPLETED', row => row.objectId);
    const [tasks, chat, reports, calendar, approvals, briefs, projects] =
      await Promise.all([
      taskIds.length && scopeFor(actor, 'task.view') !== 'deny' ? this.prisma.task.findMany({ where: { ...taskViewWhere(actor), id: { in: taskIds } }, select: { id: true, deadline: true, lifecycleStatus: true, primaryMembership: { select: { isActive: true, blockedAt: true, user: { select: { blockedAt: true } } } } } }) : [],
      this.prisma.chatMessage.findMany({ where: { id: { in: roomIds }, deletedAt: null,
        room: { companyId: actor.companyId, members: { some: { userId: actor.sub } } }, }, select: { id: true } }),
      reportIds.length && scopeFor(actor, 'report.view') !== 'deny' ? this.prisma.report.findMany({ where: { ...reportWhere(actor, 'report.view'), id: { in: reportIds } }, select: { id: true } }) : [],
      calendarIds.length && scopeFor(actor, 'project.view') !== 'deny' ? this.prisma.calendarEvent.findMany({ where: { id: { in: calendarIds },
        companyId: actor.companyId, canceledAt: null, participants: { some: { userId: actor.sub } },
        OR: [{ projectId: null }, { project: { ...projectWhere(actor, 'project.view'), archivedAt: null } }],
        AND: [{ OR: [{ clientId: null }, ...(scopeFor(actor, 'client.view') === 'workspace' ? [{ client: { trashedAt: null, archivedAt: null } }] : [])] }],
      }, select: { id: true, remindAt: true } }) : [],
      approvalIds.length && scopeFor(actor, 'project.view') !== 'deny' ? this.prisma.clientApproval.findMany({ where: { id: { in: approvalIds },
        companyId: actor.companyId, project: { ...projectWhere(actor, 'project.view'), archivedAt: null },
      }, select: { id: true, dueDate: true, status: true } }) : [],
      briefIds.length && scopeFor(actor, 'client.view') === 'workspace' ? this.prisma.clientBrief.findMany({ where: { id: { in: briefIds },
        trashedAt: null, archivedAt: null, client: { companyId: actor.companyId, archivedAt: null, trashedAt: null },
      }, select: { id: true } }) : [],
        projectIds.length && scopeFor(actor, 'project.view') !== 'deny'
          ? this.prisma.project.findMany({
              where: {
                ...projectWhere(actor, 'project.view'),
                id: { in: projectIds },
                archivedAt: null,
                status: { not: ProjectStatus.ARCHIVED },
              },
              select: { id: true },
            })
          : [],
    ]);
    const valid = {
      tasks: new Map(tasks.map(row => [row.id, row])), chat: new Set(chat.map(row => row.id)), reports: new Set(reports.map(row => row.id)),
      calendar: new Map(calendar.map(row => [row.id, row.remindAt?.toISOString()])),
      approvals: new Map(approvals.map(row => [row.id, row])), briefs: new Set(briefs.map(row => row.id)),
      projects: new Set(projects.map((row) => row.id)),
    };
    return rows.filter(row => {
      const group = category(row);
      const id = row.objectId ?? '';
      if (group === 'projects') return valid.projects.has(id);
      if (taskCategories.includes(group)) {
        const task = valid.tasks.get(taskId(row) ?? '');
        if (!task) return false;
        if (row.eventKey?.startsWith('task:deadline:late:') || row.eventKey?.startsWith('task:deadline:soon:')) {
          return task.lifecycleStatus !== 'DONE' && Boolean(task.deadline && row.eventKey.endsWith(task.deadline.toISOString()));
        }
        if (row.type === 'TASK_REASSIGNMENT') return Boolean(task.primaryMembership &&
          (!task.primaryMembership.isActive || task.primaryMembership.blockedAt || task.primaryMembership.user.blockedAt));
        return true;
      }
      if (group === 'chat') return valid.chat.has(id);
      if (group === 'reports') return valid.reports.has(id) || (!id && scopeFor(actor, 'report.view') === 'workspace');
      if (group === 'calendar') return valid.calendar.has(id) && row.eventKey === `calendar:${id}:${valid.calendar.get(id)}`;
      if (row.type === 'BRIEF_COMPLETED') return valid.briefs.has(id);
      const approval = valid.approvals.get(id);
      if (row.eventKey?.startsWith('approval:late:')) return approval?.status === 'PENDING' && row.eventKey === `approval:late:${id}:${approval.dueDate?.toISOString()}`;
      return Boolean(approval);
    });
  }
}
