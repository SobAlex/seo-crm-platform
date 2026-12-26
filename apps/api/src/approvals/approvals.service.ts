import { NotificationsService } from '../notifications/notifications.service';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type ClientApproval, type TaskLifecycleStatus } from '@prisma/client';
import { assertCan, assertCanWithContext, scopeFor } from '../access';
import type { AuthPayload } from '../auth/auth.types';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { bindAttachments, normalizeAttachments } from '../files/attachments';
import { projectWhere, taskViewWhere, workingProjectMember } from '../object-access';
import { PrismaService } from '../prisma/prisma.service';
import { resolveProjectId } from '../projects/slugs';
import { responsibleMember } from '../projects/team';
import { portalApprovalWhere } from './approval-scope';
import type { ApprovalDraftDto, ApprovalResponseDto } from './dto';

const decisionSource = (row: ClientApproval) => row.respondedAt ? (row.sentAt ? 'client' : 'manager') : null;
const approvalLink = (row: ClientApproval) => (row.taskId ? '/tasks/' + row.taskId : '/projects/' + row.projectId) + '#approval-' + row.id;

function present(row: ClientApproval) {
  return {
    id: row.id, projectId: row.projectId, title: row.title, description: row.description, version: row.version,
    status: row.status, sentAt: row.sentAt, dueDate: row.dueDate, respondedAt: row.respondedAt,
    clientComment: row.clientComment, revokedAt: row.revokedAt,
    materials: row.status === 'REVOKED' ? [] : normalizeAttachments(row.materials),
  };
}

@Injectable()
export class ApprovalsService {
  constructor(private readonly prisma: PrismaService, private readonly notifications: NotificationsService) {}

  async list(actor: AuthPayload, rawProject: string, taskId?: string) {
    const project = await this.project(this.prisma, actor, rawProject);
    const task = taskId ? await this.visibleTask(this.prisma, actor, project.id, taskId) : null;
    const canSend = await this.isManager(this.prisma, actor, project.id);
    const manager = taskId ? await this.responsibleManager(this.prisma, actor.companyId, project.id) : null;
    const recipient = canSend ? await this.recipient(this.prisma, actor, project.clientId) : null;
    const rows = await this.prisma.clientApproval.findMany({ where: { companyId: actor.companyId, projectId: project.id,
      ...(task ? { taskId: task.id } : { OR: [{ taskId: null }, { task: taskViewWhere(actor) }] }),
    }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    include: { respondedBy: { select: { firstName: true, lastName: true } } } });
    return {
      rows: rows.map((row) => ({ ...present(row), taskId: row.taskId, readyAt: row.readyAt, readyById: row.readyById,
        requestedById: row.requestedById, priorApprovalId: row.priorApprovalId, decisionSource: decisionSource(row),
        responder: row.respondedBy ? [row.respondedBy.firstName, row.respondedBy.lastName].filter(Boolean).join(' ') : null })),
      canSend,
      canPrepare: task ? task.lifecycleStatus !== 'DONE' && !task.archivedAt && (canSend || this.canPrepare(task, actor.sub)) : canSend,
      manager: manager ? [manager.user.firstName, manager.user.lastName].filter(Boolean).join(' ') : null,
      recipient: recipient?.portalUserId ? { id: recipient.portalUserId,
        name: [recipient.portalMembership?.user.firstName, recipient.portalMembership?.user.lastName].filter(Boolean).join(' ') } : null,
    };
  }

  async draft(actor: AuthPayload, rawProject: string, dto: ApprovalDraftDto, editId?: string) {
    return this.withActor(actor, async (tx, live) => {
      const project = await this.project(tx, live, rawProject, true);
      const title = dto.title.trim();
      if (!title) throw new BadRequestException('Укажите название согласования');
      const current = editId ? await this.owned(tx, live, project.id, editId) : null;
      if (current && (current.status !== 'DRAFT' || current.readyAt)) throw new ConflictException('Эта редакция уже передана на согласование');
      const prior = dto.priorApprovalId ? await this.owned(tx, live, project.id, dto.priorApprovalId) : null;
      if (prior && (['DRAFT', 'PENDING'].includes(prior.status) || current)) {
        throw new ConflictException('Повторная редакция доступна после закрытия предыдущего согласования');
      }
      const taskId = current ? current.taskId : prior ? prior.taskId : dto.taskId ?? null;
      if (dto.taskId && dto.taskId !== taskId) throw new BadRequestException('Задача согласования уже определена');
      const task = taskId ? await this.visibleTask(tx, live, project.id, taskId) : null;
      if (!(task && this.canPrepare(task, live.sub)) && !await this.isManager(tx, live, project.id)) {
        throw new ForbiddenException('Материалы готовит участник задачи или ответственный менеджер проекта');
      }
      if (dto.requestId && !current) {
        const previous = await tx.clientApproval.findUnique({ where: { companyId_projectId_requestId: {
          companyId: live.companyId, projectId: project.id, requestId: dto.requestId,
        } } });
        if (previous) {
          if (previous.taskId !== taskId || previous.priorApprovalId !== (prior?.id ?? null)) throw new ConflictException('Запрос уже использован');
          return present(previous);
        }
      }
      if (task?.archivedAt || task?.lifecycleStatus === 'DONE') throw new ConflictException('Задача закрыта для подготовки материалов');
      if (prior && await tx.clientApproval.findFirst({ where: { priorApprovalId: prior.id }, select: { id: true } })) {
        throw new ConflictException('Для согласования уже создана следующая редакция');
      }
      const dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
      if (dueDate && (!Number.isFinite(dueDate.getTime()) || dueDate <= new Date())) throw new BadRequestException('Срок ответа должен быть в будущем');
      const values = { title, description: dto.description?.trim() || null, dueDate, readyAt: null, readyById: null };
      const row = current ? await tx.clientApproval.update({ where: { id: current.id }, data: values })
        : await tx.clientApproval.create({ data: { ...values, companyId: live.companyId, projectId: project.id, taskId,
          status: 'DRAFT', requestId: dto.requestId, priorApprovalId: prior?.id ?? null, version: prior ? prior.version + 1 : 1,
        } });
      const materials = await bindAttachments(tx, live, 'APPROVAL', row.id, dto.attachments ?? []);
      const existingMaterials = normalizeAttachments(row.materials);
      const updated = materials.length ? await tx.clientApproval.update({ where: { id: row.id }, data: {
        materials: [...existingMaterials, ...materials.filter(file => !existingMaterials.some(existing => existing.url === file.url))]
          .map(file => ({ ...file })),
      } }) : row;
      await this.log(tx, live, row, current ? 'approval.draft.updated' : 'approval.draft.created', 'Сохранён черновик согласования');
      return present(updated);
    });
  }

  async ready(actor: AuthPayload, rawProject: string, id: string) {
    return this.withActor(actor, async (tx, live) => {
      const project = await this.project(tx, live, rawProject, true);
      const row = await this.owned(tx, live, project.id, id);
      if (row.status !== 'DRAFT') throw new ConflictException('Согласование уже отправлено');
      const task = row.taskId && await this.visibleTask(tx, live, project.id, row.taskId);
      if (!task || (!this.canPrepare(task, live.sub) && !await this.isManager(tx, live, project.id))) {
        throw new ForbiddenException('Передать материалы может исполнитель, постановщик или менеджер задачи');
      }
      if (task.archivedAt || task.lifecycleStatus === 'DONE') throw new ConflictException('Задача закрыта для согласования');
      const manager = await this.responsibleManager(tx, live.companyId, project.id);
      if (!manager) throw new ConflictException('Назначьте ответственного менеджера в команде проекта');
      if (row.readyAt) return present(row);
      const saved = await tx.clientApproval.update({ where: { id }, data: { readyAt: new Date(), readyById: live.sub } });
      await this.log(tx, live, row, 'approval.ready', 'Материалы переданы менеджеру');
      await this.notifications.record(tx, [{ companyId: live.companyId, userId: manager.userId, actorId: live.sub,
        type: 'CLIENT_APPROVAL', objectId: row.id, eventKey: 'approval:ready:' + row.id,
        title: 'Материалы на рассмотрении', message: row.title, link: approvalLink(row),
      }]);
      return present(saved);
    });
  }

  async send(actor: AuthPayload, rawProject: string, id: string, recipientUserId?: string) {
    return this.withActor(actor, async (tx, live) => {
      const project = await this.project(tx, live, rawProject);
      await this.assertManager(tx, live, project.id);
      const row = await this.owned(tx, live, project.id, id);
      if (row.status === 'PENDING' && row.sentAt) return present(row);
      if (row.status !== 'DRAFT') throw new ConflictException('Отправьте новую редакцию согласования');
      const client = await this.recipient(tx, live, project.clientId);
      if (!client?.portalUserId) throw new ConflictException('У клиента проекта ещё нет доступа к порталу');
      if ((row.taskId || recipientUserId) && recipientUserId !== client.portalUserId) {
        throw new BadRequestException('Подтвердите получателя из клиентской карточки проекта');
      }
      if (row.dueDate && row.dueDate <= new Date()) throw new ConflictException('Обновите истёкший срок ответа');
      if (row.taskId) {
        const task = await this.visibleTask(tx, live, project.id, row.taskId);
        if (!row.readyAt || task.archivedAt || task.lifecycleStatus === 'DONE') {
          throw new ConflictException('Сначала передайте материалы менеджеру');
        }
      }
      const sent = await tx.clientApproval.update({ where: { id }, data: { clientId: client.id, recipientUserId: client.portalUserId,
        requestedById: live.sub, status: 'PENDING', sentAt: new Date() } });
      await this.log(tx, live, row, 'approval.sent', 'Согласование отправлено клиенту');
      await this.notifications.record(tx, [{ companyId: live.companyId, userId: client.portalUserId, type: 'CLIENT_APPROVAL',
        objectId: row.id, eventKey: 'approval:sent:' + row.id, actorId: live.sub,
        title: 'Новое согласование', message: row.title, link: '/portal',
      }]);
      return present(sent);
    });
  }

  async decide(actor: AuthPayload, rawProject: string, id: string, dto: ApprovalResponseDto) {
    return this.withActor(actor, async (tx, live) => {
      const project = await this.project(tx, live, rawProject);
      await this.assertManager(tx, live, project.id);
      const row = await this.owned(tx, live, project.id, id);
      const comment = dto.comment?.trim() || null;
      if (!row.sentAt && row.respondedById === live.sub && row.status === dto.status && row.clientComment === comment) return present(row);
      if (!row.taskId || row.status !== 'DRAFT' || !row.readyAt) throw new ConflictException('Материалы не ожидают решения менеджера');
      const task = await this.visibleTask(tx, live, project.id, row.taskId);
      if (task.archivedAt || task.lifecycleStatus === 'DONE') throw new ConflictException('Задача закрыта для согласования');
      if (!comment) throw new BadRequestException('Укажите пояснение к решению менеджера');
      const saved = await tx.clientApproval.update({ where: { id }, data: {
        status: dto.status, respondedAt: new Date(), respondedById: live.sub, clientComment: comment,
      } });
      const title = dto.status === 'APPROVED' ? 'Менеджер согласовал материалы' : 'Менеджер вернул материалы на уточнение';
      await this.log(tx, live, row, 'approval.manager.decided', title, { status: dto.status, comment });
      await this.notifyDecision(tx, live, row, task, title);
      return present(saved);
    });
  }

  async revoke(actor: AuthPayload, rawProject: string, id: string) {
    return this.withActor(actor, async (tx, live) => {
      const project = await this.project(tx, live, rawProject);
      await this.assertManager(tx, live, project.id);
      const row = await this.owned(tx, live, project.id, id);
      if (row.status === 'REVOKED') return present(row);
      if (!(row.status === 'PENDING' && row.sentAt) && row.status !== 'DRAFT') {
        throw new ConflictException('Отозвать можно действующее согласование');
      }
      const saved = await tx.clientApproval.update({ where: { id }, data: { status: 'REVOKED', revokedAt: new Date() } });
      if (row.sentAt) await this.resumeLegacyTask(tx, row, live, 'Согласование отозвано');
      await this.log(tx, live, row, 'approval.revoked', 'Согласование отозвано');
      return present(saved);
    });
  }

  async portal(actor: AuthPayload) {
    assertCanWithContext(actor, 'portal.request.respond', { isPortalClient: true });
    const rows = await this.prisma.clientApproval.findMany({ where: portalApprovalWhere(actor),
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(present);
  }

  async respond(actor: AuthPayload, id: string, dto: ApprovalResponseDto) {
    return this.withActor(actor, async (tx, live) => {
      assertCanWithContext(live, 'portal.request.respond', { isPortalClient: true });
      const row = await tx.clientApproval.findFirst({ where: { id, ...portalApprovalWhere(live) } });
      if (!row) throw new NotFoundException('Согласование не найдено');
      const comment = dto.comment?.trim() || null;
      if (row.status === dto.status && row.respondedById === live.sub && row.clientComment === comment) return present(row);
      if (row.status !== 'PENDING' || (row.dueDate && row.dueDate <= new Date())) {
        throw new ConflictException('Согласование закрыто для ответа');
      }
      const updated = await tx.clientApproval.update({ where: { id }, data: { status: dto.status, respondedAt: new Date(),
        respondedById: live.sub, clientComment: comment } });
      const task = row.taskId ? await tx.task.findUnique({ where: { id: row.taskId }, select: { reporterId: true, assigneeId: true } }) : null;
      await this.resumeLegacyTask(tx, row, live, 'Получен ответ клиента');
      await this.log(tx, live, row, 'approval.responded', 'Клиент ответил на согласование', { status: dto.status });
      await this.notifyDecision(tx, live, row, task, dto.status === 'APPROVED' ? 'Клиент принял материалы' : 'Клиент отклонил материалы');
      return present(updated);
    });
  }

  private async project(db: Prisma.TransactionClient, actor: AuthPayload, rawId: string, mutate = false) {
    const row = await db.project.findFirst({ where: { ...projectWhere(actor, 'project.view'),
      ...(mutate && scopeFor(actor, 'task.update') === 'member' && { members: { some: workingProjectMember(actor) } }),
      id: resolveProjectId(rawId), archivedAt: null, status: { not: 'ARCHIVED' } }, select: { id: true, clientId: true },
    });
    if (!row) throw new NotFoundException('Проект не найден');
    return row;
  }

  private async owned(db: Prisma.TransactionClient, actor: AuthPayload, projectId: string, id: string) {
    const row = await db.clientApproval.findFirst({ where: { id, companyId: actor.companyId, projectId } });
    if (!row) throw new NotFoundException('Согласование не найдено');
    return row;
  }

  private async isManager(db: Prisma.TransactionClient, actor: AuthPayload, projectId: string) {
    return (await this.responsibleManager(db, actor.companyId, projectId))?.userId === actor.sub;
  }

  private async assertManager(db: Prisma.TransactionClient, actor: AuthPayload, projectId: string) {
    assertCan(actor, 'portal.request.create');
    if (!await this.isManager(db, actor, projectId)) throw new ForbiddenException('Отправляет назначенный менеджер проекта');
  }

  private async resumeLegacyTask(tx: Prisma.TransactionClient, row: ClientApproval, actor: AuthPayload, reason: string) {
    const taskId = row.taskId;
    if (!taskId || await tx.clientApproval.findFirst({ where: { taskId, status: 'PENDING', sentAt: { not: null } }, select: { id: true } })) return;
    const before: TaskLifecycleStatus = 'WAITING_CLIENT';
    const after: TaskLifecycleStatus = 'ON_REVIEW';
    const changed = await tx.task.updateMany({ where: { id: taskId, lifecycleStatus: before, trashedAt: null, archivedAt: null }, data: { lifecycleStatus: after } });
    if (!changed.count) return;
    const history = await tx.taskStatusHistory.create({
      data: { taskId, changedById: actor.sub, oldStatus: before, newStatus: after, reason }, select: { id: true },
    });
    const task = await tx.task.findUniqueOrThrow({
      where: { id: taskId },
      select: { id: true, title: true, reporterId: true, assigneeId: true, assignees: { select: { userId: true } } },
    });
    await this.notifications.recordTaskStatus(tx, actor, task, before, after, history.id);
  }

  private async visibleTask(db: Prisma.TransactionClient, actor: AuthPayload, projectId: string, id: string) {
    const task = await db.task.findFirst({ where: { ...taskViewWhere(actor), id, projectId }, select: {
      id: true, reporterId: true, assigneeId: true, lifecycleStatus: true, archivedAt: true,
      assignees: { where: { role: 'COLLABORATOR' }, select: { userId: true } },
    } });
    if (!task) throw new NotFoundException('Задача согласования не найдена');
    return task;
  }

  private canPrepare(task: { reporterId: string; assigneeId: string | null; assignees: { userId: string }[] }, userId: string) {
    return task.reporterId === userId || task.assigneeId === userId || task.assignees.some(member => member.userId === userId);
  }

  private async responsibleManager(db: Prisma.TransactionClient, companyId: string, projectId: string) {
    const managers = await db.projectMember.findMany({ where: { companyId, projectId, projectRole: 'PM',
      membership: { role: { in: ['owner', 'mgr_head', 'account_manager'] }, isActive: true, blockedAt: null }, user: { blockedAt: null },
    }, select: { userId: true, projectRole: true, isPrimary: true, user: { select: { firstName: true, lastName: true } } } });
    return responsibleMember(managers, 'PM');
  }

  private recipient(db: Prisma.TransactionClient, actor: AuthPayload, clientId: string | null) {
    return db.client.findFirst({ where: { id: clientId ?? '', companyId: actor.companyId, trashedAt: null, archivedAt: null,
      portalMembership: { is: { role: 'client', isActive: true, blockedAt: null, user: { blockedAt: null } } },
    }, select: { id: true, portalUserId: true, portalMembership: { select: { user: { select: { firstName: true, lastName: true } } } } } });
  }

  private async notifyDecision(tx: Prisma.TransactionClient, actor: AuthPayload, row: ClientApproval,
    task: { reporterId: string; assigneeId: string | null } | null, title: string,
  ) {
    const manager = await this.responsibleManager(tx, actor.companyId, row.projectId);
    const ids = new Set([row.requestedById, row.readyById, manager?.userId, task?.reporterId, task?.assigneeId]);
    await this.notifications.record(tx, [...ids].filter((value): value is string => Boolean(value)).map(userId => ({
      companyId: actor.companyId, userId, type: 'CLIENT_APPROVAL', objectId: row.id,
      eventKey: 'approval:responded:' + row.id, actorId: actor.sub, title, message: row.title, link: approvalLink(row),
    })));
  }

  private async withActor<T>(actor: AuthPayload, action: (tx: Prisma.TransactionClient, actor: AuthPayload) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      return action(tx, await currentActor(tx, actor));
    });
  }

  private async log(tx: Prisma.TransactionClient, actor: AuthPayload, row: ClientApproval, action: string, summary: string,
    extra?: Prisma.InputJsonObject,
  ) {
    await tx.activityLog.create({ data: { companyId: actor.companyId, projectId: row.projectId, taskId: row.taskId, actorId: actor.sub,
      entity: 'ClientApproval', entityId: row.id, action, summary, metadata: { version: row.version, ...extra },
    } });
  }
}
