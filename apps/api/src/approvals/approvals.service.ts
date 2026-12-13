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
import { portalApprovalWhere } from './approval-scope';
import type { ApprovalDraftDto, ApprovalResponseDto } from './dto';

const sameTask = (taskId: string | null) => taskId ? '/tasks/' + taskId : '/portal';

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
    const rows = await this.prisma.clientApproval.findMany({ where: { companyId: actor.companyId, projectId: project.id,
      ...(taskId && { taskId }) }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    return {
      rows: rows.map((row) => ({ ...present(row), taskId: row.taskId, readyAt: row.readyAt, readyById: row.readyById,
        requestedById: row.requestedById, priorApprovalId: row.priorApprovalId })),
      canSend: await this.isManager(this.prisma, actor, project.id),
    };
  }

  async draft(actor: AuthPayload, rawProject: string, dto: ApprovalDraftDto, editId?: string) {
    return this.withActor(actor, async (tx, live) => {
      const project = await this.project(tx, live, rawProject, true);
      const title = dto.title.trim();
      if (!title) throw new BadRequestException('Укажите название согласования');
      const current = editId ? await this.owned(tx, live, project.id, editId) : null;
      if (current && current.status !== 'DRAFT') throw new ConflictException('Эта редакция уже отправлена');
      const prior = dto.priorApprovalId ? await this.owned(tx, live, project.id, dto.priorApprovalId) : null;
      if (prior && (!prior.sentAt || prior.status === 'PENDING' || current)) {
        throw new ConflictException('Повторная редакция доступна после закрытия предыдущего согласования');
      }
      if (prior && await tx.clientApproval.findFirst({ where: { priorApprovalId: prior.id }, select: { id: true } })) {
        throw new ConflictException('Для согласования уже создана следующая редакция');
      }
      const taskId = current?.taskId ?? prior?.taskId ?? dto.taskId ?? null;
      if (dto.taskId && dto.taskId !== taskId) throw new BadRequestException('Задача согласования уже определена');
      const task = taskId ? await tx.task.findFirst({ where: { ...taskViewWhere(live), id: taskId, projectId: project.id, archivedAt: null },
        select: { id: true, reporterId: true, creatorId: true, assigneeId: true,
          assignees: { where: { role: { in: ['ASSIGNEE', 'COLLABORATOR'] } }, select: { userId: true } },
        },
      }) : null;
      if (taskId && !task) throw new NotFoundException('Задача согласования не найдена');
      const participant = task && [task.reporterId, task.creatorId, task.assigneeId, ...task.assignees.map(({ userId }) => userId)].includes(live.sub);
      if (!participant && !await this.isManager(tx, live, project.id)) {
        throw new ForbiddenException('Материалы готовит участник задачи или ответственный менеджер проекта');
      }
      const dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
      if (dueDate && (!Number.isFinite(dueDate.getTime()) || dueDate <= new Date())) throw new BadRequestException('Срок ответа должен быть в будущем');
      const values = { title, description: dto.description?.trim() || null, dueDate, readyAt: null, readyById: null };
      const row = current ? await tx.clientApproval.update({ where: { id: current.id }, data: values })
        : await tx.clientApproval.create({ data: { ...values, companyId: live.companyId, projectId: project.id, taskId,
          status: 'DRAFT', priorApprovalId: prior?.id ?? null, version: prior ? prior.version + 1 : 1,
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
      const task = row.taskId && await tx.task.findFirst({ where: { id: row.taskId, projectId: project.id, trashedAt: null, archivedAt: null },
        select: { reporterId: true, lifecycleStatus: true },
      });
      if (!task || task.reporterId !== live.sub) throw new ForbiddenException('Готовность результата подтверждает постановщик задачи');
      if (task.lifecycleStatus !== 'ON_REVIEW') throw new ConflictException('Сначала сдайте результат на внутреннюю проверку');
      if (row.readyAt && row.readyById === live.sub) return present(row);
      const saved = await tx.clientApproval.update({ where: { id }, data: { readyAt: new Date(), readyById: live.sub } });
      await this.log(tx, live, row, 'approval.ready', 'Постановщик подтвердил готовность материалов');
      const managers = await tx.projectMember.findMany({ where: { companyId: live.companyId, projectId: project.id, projectRole: 'PM' }, select: { userId: true } });
      await this.notifications.record(tx, managers.map(({ userId }) => ({ companyId: live.companyId, userId, actorId: live.sub,
        type: 'CLIENT_APPROVAL', objectId: row.id, eventKey: `approval:ready:${row.id}:${saved.readyAt?.toISOString()}`,
        title: 'Материалы готовы к отправке', message: row.title, link: '/tasks/' + row.taskId,
      })));
      return present(saved);
    });
  }

  async send(actor: AuthPayload, rawProject: string, id: string) {
    return this.withActor(actor, async (tx, live) => {
      const project = await this.project(tx, live, rawProject);
      await this.assertManager(tx, live, project.id);
      const row = await this.owned(tx, live, project.id, id);
      if (row.status === 'PENDING' && row.sentAt) return present(row);
      if (row.status !== 'DRAFT') throw new ConflictException('Отправьте новую редакцию согласования');
      const client = await tx.client.findFirst({ where: { id: project.clientId ?? '', companyId: live.companyId,
        trashedAt: null, archivedAt: null, portalMembership: { is: { role: 'client', isActive: true, blockedAt: null, user: { blockedAt: null } } },
      }, select: { id: true, portalUserId: true } });
      if (!client?.portalUserId) throw new ConflictException('У клиента проекта ещё нет доступа к порталу');
      if (row.dueDate && row.dueDate <= new Date()) throw new ConflictException('Обновите истёкший срок ответа');
      if (row.taskId) {
        const task = await tx.task.findFirst({ where: { id: row.taskId, projectId: project.id, trashedAt: null, archivedAt: null },
          select: { id: true, reporterId: true, lifecycleStatus: true },
        });
        if (!task || task.lifecycleStatus !== 'ON_REVIEW' || !row.readyAt || row.readyById !== task.reporterId) {
          throw new ConflictException('Постановщик должен подтвердить готовность материалов');
        }
        const pending = await tx.clientApproval.findFirst({ where: { taskId: task.id, status: 'PENDING', sentAt: { not: null } }, select: { id: true } });
        if (pending) throw new ConflictException('У задачи уже есть действующее согласование');
        await this.taskTransition(tx, task.id, live.sub, 'ON_REVIEW', 'WAITING_CLIENT', 'Материалы отправлены на согласование');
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

  async revoke(actor: AuthPayload, rawProject: string, id: string) {
    return this.withActor(actor, async (tx, live) => {
      const project = await this.project(tx, live, rawProject);
      await this.assertManager(tx, live, project.id);
      const row = await this.owned(tx, live, project.id, id);
      if (row.status === 'REVOKED') return present(row);
      if (row.status !== 'PENDING' || !row.sentAt) throw new ConflictException('Отозвать можно действующее согласование');
      const saved = await tx.clientApproval.update({ where: { id }, data: { status: 'REVOKED', revokedAt: new Date() } });
      if (row.taskId) await this.taskTransition(tx, row.taskId, live.sub, 'WAITING_CLIENT', 'ON_REVIEW', 'Согласование отозвано');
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
      if (row.status !== 'PENDING' || (row.dueDate && row.dueDate <= new Date())) {
        throw new ConflictException('Согласование закрыто для ответа');
      }
      const updated = await tx.clientApproval.update({ where: { id }, data: { status: dto.status, respondedAt: new Date(),
        respondedById: live.sub, clientComment: dto.comment?.trim() || null } });
      const task = row.taskId ? await tx.task.findUnique({ where: { id: row.taskId }, select: { reporterId: true } }) : null;
      if (row.taskId) await this.taskTransition(tx, row.taskId, live.sub, 'WAITING_CLIENT', 'ON_REVIEW', 'Получен ответ клиента');
      await this.log(tx, live, row, 'approval.responded', 'Клиент ответил на согласование', { status: dto.status });
      const ids = [row.requestedById, task?.reporterId].filter((value): value is string => Boolean(value));
      const notify = await tx.companyMember.findMany({ where: { companyId: live.companyId, userId: { in: ids }, isActive: true,
        blockedAt: null, role: { notIn: ['client', 'contractor'] } }, select: { userId: true } });
      await this.notifications.record(tx, notify.map(({ userId }) => ({ companyId: live.companyId,
        userId, type: 'CLIENT_APPROVAL', objectId: row.id, eventKey: 'approval:responded:' + row.id, actorId: live.sub, title: dto.status === 'APPROVED' ? 'Клиент принял материалы' : 'Клиент отклонил материалы',
        message: row.title, link: row.taskId ? sameTask(row.taskId) : '/projects/' + row.projectId,
      })));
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
    return Boolean(await db.projectMember.findFirst({ where: { projectId, companyId: actor.companyId, userId: actor.sub,
      projectRole: 'PM', membership: { role: { in: ['owner', 'mgr_head', 'account_manager'] }, isActive: true, blockedAt: null } },
      select: { id: true },
    }));
  }

  private async assertManager(db: Prisma.TransactionClient, actor: AuthPayload, projectId: string) {
    assertCan(actor, 'portal.request.create');
    if (!await this.isManager(db, actor, projectId)) throw new ForbiddenException('Отправляет назначенный менеджер проекта');
  }

  private async taskTransition(tx: Prisma.TransactionClient, id: string, actorId: string, before: TaskLifecycleStatus,
    after: TaskLifecycleStatus, reason: string,
  ) {
    const changed = await tx.task.updateMany({ where: { id, lifecycleStatus: before, trashedAt: null, archivedAt: null }, data: { lifecycleStatus: after } });
    if (changed.count) await tx.taskStatusHistory.create({ data: { taskId: id, changedById: actorId, oldStatus: before, newStatus: after, reason } });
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
