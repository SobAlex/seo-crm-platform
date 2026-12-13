import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { can, type AccessContext } from '@crm/access';
import { NotificationType, Prisma, TaskLifecycleStatus, type TaskParticipantRole } from '@prisma/client';
import { AuthPayload } from '../auth/auth.types';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { assertCan, assertCanWithContext, scopeFor } from '../access';
import { bindAttachments, normalizeAttachments } from '../files/attachments';
import { NotificationsService } from '../notifications/notifications.service';
import { projectWhere, reportWhere, taskAssignmentWhere, taskViewWhere } from '../object-access';
import { PrismaService } from '../prisma/prisma.service';
import { resolveProjectId } from '../projects/slugs';
import { metricMonth } from '../analytics/metrics';
import { ChangeStatusDto, CorrectTaskTimeDto, CreateCommentDto, CreateTaskDto, type TaskCommand, TaskTimeDto, UpdateTaskDto, UpdateTaskParticipantsDto } from './dto';
import { taskMonthOrigin, taskPeriod } from './task-period';

const unfinishedClientApproval = {
  next: { is: null }, status: { not: 'APPROVED' },
} satisfies Prisma.ClientApprovalWhereInput;

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async changeStatus(actor: AuthPayload, taskId: string, dto: ChangeStatusDto) {
    if (dto.action && dto.status) throw new BadRequestException('Укажите одну команду перехода');
    return this.changeLifecycle(actor, taskId, dto.action ?? dto.status, dto.reason);
  }

  async transition(actor: AuthPayload, taskId: string, action: TaskCommand | 'assign', comment?: string, assigneeId?: string) {
    if (action === 'assign') {
      if (!assigneeId) throw new BadRequestException('Укажите исполнителя');
      return this.update(actor, taskId, { assigneeId });
    }
    return this.changeLifecycle(actor, taskId, action, comment);
  }

  private async changeLifecycle(
    actor: AuthPayload,
    id: string,
    command: TaskCommand | TaskLifecycleStatus | 'REWORK' | undefined,
    reason?: string,
  ) {
    const result = await this.mutate(actor, id, async (tx, currentActor, task) => {
      const from = task.lifecycleStatus;
      if (command === from) return { task, notice: null };
      const action =
        command === 'IN_PROGRESS' ? (from === 'ON_REVIEW' ? 'rework' : 'start')
          : command === 'ON_REVIEW' ? 'submit' : command === 'DONE' ? (from === 'IN_PROGRESS' ? 'complete' : 'accept')
            : command === 'REWORK' ? 'rework' : command;
      const note = reason?.trim() || null;
      const ctx = this.contextFor(currentActor, task);
      let next: TaskLifecycleStatus;
      let notice: { recipient: string | null; type: NotificationType; title: string; message: string } | null = null;

      if (action === 'start' || action === 'resume' || action === 'submit') {
        assertCanWithContext(currentActor, 'task.update', ctx);
        if (task.assigneeId !== currentActor.sub) {
          throw new ForbiddenException('Действие доступно основному исполнителю');
        }
        if (action === 'start' && from === 'PLANNED') {
          next = 'IN_PROGRESS';
        } else if (action === 'resume' && from === 'IN_PROGRESS' && task.reviewComment) {
          next = 'IN_PROGRESS';
        } else if (action === 'submit' && from === 'IN_PROGRESS') {
          next = 'ON_REVIEW';
          notice = {
            recipient: task.reporterId, type: 'TASK_SUBMITTED', title: 'Задача на проверке',
            message: 'Задача «' + task.title + '» сдана на проверку.',
          };
        } else {
          throw new ConflictException('Переход недоступен из текущего статуса задачи');
        }
      } else if (action === 'complete') {
        assertCanWithContext(currentActor, 'task.update', ctx);
        assertCanWithContext(currentActor, 'task.review', ctx);
        if (task.reporterId !== currentActor.sub || task.assigneeId !== currentActor.sub) {
          throw new ForbiddenException('Завершить напрямую может только постановщик, который сам выполняет задачу');
        }
        if (from !== 'IN_PROGRESS') throw new ConflictException('Задача должна быть в работе');
        next = 'DONE';
      } else if (action === 'accept' || action === 'rework') {
        assertCanWithContext(currentActor, 'task.review', ctx);
        if (from !== 'ON_REVIEW') throw new ConflictException('Задача должна быть на проверке');
        if (action === 'rework' && !note) throw new BadRequestException('Опишите, что исправить');
        next = action === 'accept' ? 'DONE' : 'IN_PROGRESS';
        notice = {
          recipient: task.assigneeId,
          type: action === 'accept' ? 'TASK_DONE' : 'TASK_REWORK',
          title: action === 'accept' ? 'Задача принята' : 'Задача возвращена',
          message: action === 'accept'
            ? 'Задача «' + task.title + '» принята и завершена.'
            : 'Задача «' + task.title + '» возвращена на доработку: ' + note,
        };
      } else {
        throw new BadRequestException('Выберите допустимую команду перехода');
      }
      if (next === 'DONE' && await tx.clientApproval.findFirst({
        where: { taskId: id, companyId: currentActor.companyId, ...unfinishedClientApproval }, select: { id: true },
      })) throw new ConflictException('Сначала получите согласование клиента');
      this.requireAssignee(next, task.assigneeId);
      const updated = await tx.task.update({
        where: { id },
        data: { lifecycleStatus: next, reviewComment: action === 'rework' ? note : null },
      });
      await this.recordStatusHistory(tx, id, currentActor.sub, from, next, note);
      return { task: updated, notice };
    });

    if (result.notice?.recipient && result.notice.recipient !== actor.sub) {
      const { recipient, ...notice } = result.notice;
      await this.notifications.createNotification({
        ...notice, companyId: actor.companyId, userId: recipient, actorId: actor.sub, objectId: id,
        eventKey: `transition:${id}:${result.task.updatedAt.toISOString()}:${notice.type}`, link: '/tasks/' + id,
      });
    }
    return this.present(result.task);
  }

  async assigned(actor: AuthPayload) {
    assertCan(actor, 'task.view');
    return this.prisma.task.findMany({
      where: {
        ...taskViewWhere(actor),
        ...taskAssignmentWhere(actor),
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: { id: true, title: true, lifecycleStatus: true, deadline: true },
    });
  }

  async assignedDetail(actor: AuthPayload, id: string) {
    const task = await this.prisma.task.findFirst({
      where: { ...taskViewWhere(actor), ...taskAssignmentWhere(actor), id },
      select: {
        id: true,
        title: true,
        description: true,
        lifecycleStatus: true,
        deadline: true,
        assigneeId: true,
        reviewComment: true,
        comments: {
          where: { isInternal: false },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: { id: true, text: true, attachments: true, createdAt: true,
            author: { select: { firstName: true, lastName: true } } },
        },
        timeLogs: {
          where: { userId: actor.sub },
          orderBy: [{ loggedAt: 'desc' }, { id: 'desc' }],
          select: { id: true, hours: true, loggedAt: true, comment: true },
        },
      },
    });
    if (!task) throw new NotFoundException('Задача не найдена');
    const { assigneeId, reviewComment, comments, ...details } = task;
    const primary = assigneeId === actor.sub;
    return {
      ...details,
      reviewComment,
      actions: {
        start: primary && task.lifecycleStatus === 'PLANNED',
        submit: primary && task.lifecycleStatus === 'IN_PROGRESS',
        resume: primary && task.lifecycleStatus === 'IN_PROGRESS' && Boolean(reviewComment),
      },
      comments: comments.map(({ author, attachments, ...comment }) => ({
        ...comment,
        author: author ? [author.firstName, author.lastName].join(' ').trim() : 'Участник',
        attachments: normalizeAttachments(attachments),
      })),
      timeLogs: task.timeLogs.map((entry) => ({ ...entry, hours: Number(entry.hours) })),
    };
  }

  async list(actor: AuthPayload, filter?: { projectId?: string; planMonth?: string }) {
    const period = filter?.planMonth ? taskPeriod(filter.planMonth, actor) : null;
    const where: Prisma.TaskWhereInput = {
      ...taskViewWhere(actor),
      ...(filter?.projectId ? { projectId: resolveProjectId(filter.projectId) } : {}),
      ...(period ? { AND: [period.visible] } : {}),
    };

    const [rows, members] = await Promise.all([
      this.prisma.task.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 500,
        include: {
          project: { select: { id: true, name: true, domain: true, companyId: true, archivedAt: true, status: true,
            members: { where: { userId: actor.sub }, select: { userId: true, projectRole: true } } } },
          approvals: { where: unfinishedClientApproval, take: 1, select: { id: true } },
          timeLogs: { where: { loggedAt: period?.dates }, take: period ? undefined : 0, select: { hours: true } },
          assignee: { select: { id: true, firstName: true, lastName: true, email: true } },
          creator: { select: { id: true, firstName: true, lastName: true } },
          assignees: { where: { role: { in: ['COLLABORATOR', 'WATCHER'] } }, select: { userId: true, role: true } },
          category: { select: { id: true, name: true, color: true } },
          workflowStatus: { select: { id: true, name: true, sortOrder: true } },
          parentTask: {
          select: {
            id: true,
            title: true,
            lifecycleStatus: true,
            reviewComment: true,
            assignee: { select: { id: true, firstName: true, lastName: true } },
          },
        },
          subtasks: {
            where: taskViewWhere(actor),
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              title: true,
              lifecycleStatus: true,
              deadline: true,
              actualHours: true,
              isInReport: true,
              reviewComment: true,
              categoryId: true,
              category: { select: { name: true, color: true } },
              workflowStatus: { select: { id: true, name: true } },
              assignee: { select: { id: true, firstName: true, lastName: true } },
              _count: { select: { comments: { where: { isReportNote: true } } } },
            },
          },
          _count: {
            select: {
              comments: { where: { isReportNote: true } },
            },
          },
        },
      }),
      this.prisma.companyMember.findMany({
        where: { companyId: actor.companyId },
        select: { userId: true, role: true },
      }),
    ]);
    const roleMap = new Map(members.map((m) => [m.userId, m.role]));
    return rows.map((row) => {
      const assigneeName = row.assignee ? `${row.assignee.firstName} ${row.assignee.lastName}`.trim() : '';
      const creatorName = row.creator ? `${row.creator.firstName} ${row.creator.lastName}`.trim() : '';
      return {
        ...this.present(row),
        title: row.title,
        projectId: row.project.id,
        projectName: row.project.name,
        project: { id: row.project.id, name: row.project.name, siteUrl: row.project.domain },
        creatorId: row.creatorId,
        reporterId: row.reporterId,
        collaboratorIds: row.assignees.filter(participant => participant.role === 'COLLABORATOR').map(participant => participant.userId),
        watcherIds: row.assignees.filter(participant => participant.role === 'WATCHER').map(participant => participant.userId),
        creatorName,
        creator: row.creator ? { id: row.creator.id, name: creatorName } : null,
        categoryId: row.categoryId,
        categoryName: row.category?.name ?? null,
        categoryColor: row.category?.color ?? null,
        workflowStatusId: row.workflowStatusId,
        workflowStatusName: row.workflowStatus?.name ?? null,
        workflowStatusOrder: row.workflowStatus?.sortOrder ?? null,
        assigneeName,
        assignee: row.assignee
          ? {
              id: row.assignee.id,
              name: assigneeName,
              email: row.assignee.email,
              role: roleMap.get(row.assignee.id) ?? null,
            }
          : null,
        parentId: row.parentTaskId,
        parent: row.parentTask ? { id: row.parentTask.id, title: row.parentTask.title } : null,
        subtasks: row.subtasks.map((sub) => ({
          id: sub.id,
          title: sub.title,
          status: sub.lifecycleStatus,
          deadline: sub.deadline,
          actualHours: Number(sub.actualHours),
          isInReport: sub.isInReport,
          reviewComment: sub.reviewComment,
          categoryId: sub.categoryId,
          categoryName: sub.category?.name ?? null,
          categoryColor: sub.category?.color ?? null,
          workflowStatusId: sub.workflowStatus?.id ?? null,
          workflowStatusName: sub.workflowStatus?.name ?? null,
          reportCommentsCount: sub._count.comments,
          assignee: sub.assignee
            ? { id: sub.assignee.id, name: `${sub.assignee.firstName} ${sub.assignee.lastName}`.trim() }
            : null,
        })),
        deadline: row.deadline,
        planMonth: row.planMonth,
        monthlyPlanId: row.monthlyPlanId,
        originMonth: taskMonthOrigin(row),
        ...(period && {
          isCarryover: taskMonthOrigin(row) < period.month,
          periodActualHours: Number(row.timeLogs.reduce((sum, { hours }) => sum.add(hours), new Prisma.Decimal(0))),
        }),
        canComplete: this.canComplete(actor, row, row.approvals.length > 0),
        roadmapStageId: row.roadmapStageId,
        roadmapItemId: row.roadmapItemId,
        isInReport: row.isInReport,
        reportCommentsCount: row._count.comments,
        plannedHours: Number(row.plannedHours),
        actualHours: Number(row.actualHours),
        reviewComment: row.reviewComment,
      };
    });
  }

  async get(actor: AuthPayload, id: string) {
    assertCan(actor, 'task.view');
    const task = await this.prisma.task.findFirst({
      where: { ...taskViewWhere(actor), id },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            domain: true,
            companyId: true,
            archivedAt: true,
            status: true,
            members: { select: { userId: true, projectRole: true } },
            roadmapStages: { orderBy: [{ monthIndex: 'asc' }, { sortOrder: 'asc' }], select: { id: true, title: true } },
          },
        },
        assignee: { select: { id: true, firstName: true, lastName: true, email: true } },
        assignees: { select: { userId: true, role: true } },
        category: { select: { id: true, name: true, color: true } },
        workflowStatus: { select: { id: true, name: true, sortOrder: true } },
        creator: { select: { id: true, firstName: true, lastName: true } },
        reporterMembership: {
          select: { isActive: true, blockedAt: true, user: { select: { firstName: true, lastName: true, blockedAt: true } } },
        },
        primaryMembership: {
          select: { isActive: true, blockedAt: true, user: { select: { blockedAt: true } } },
        },
        approvals: { where: unfinishedClientApproval, take: 1, select: { id: true } },
        reportLinks: {
          where: scopeFor(actor, 'report.view') === 'deny' ? { id: { in: [] } } : { report: reportWhere(actor, 'report.view') },
          select: { report: { select: { id: true, month: true } } },
          orderBy: { report: { month: 'desc' } },
        },
        participantHistory: { orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }], take: 100 },
        parentTask: {
          select: {
            id: true,
            title: true,
            lifecycleStatus: true,
            reviewComment: true,
            assignee: { select: { id: true, firstName: true, lastName: true } },
          },
        },
        subtasks: {
          where: taskViewWhere(actor),
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            title: true,
            lifecycleStatus: true,
            deadline: true,
            plannedHours: true,
            actualHours: true,
            assignee: { select: { id: true, firstName: true, lastName: true } },
          },
        },
        comments: { orderBy: { createdAt: 'asc' }, include: { author: { select: { firstName: true, lastName: true } } } },
        statusHistory: {
          orderBy: { createdAt: 'desc' },
          take: 30,
          include: { changedBy: { select: { firstName: true, lastName: true } } },
        },
      },
    });
    if (!task) throw new NotFoundException('Задача не найдена');
    const ctx = this.contextFor(actor, task);
    assertCanWithContext(actor, 'task.view', ctx);
    const mayWork = this.mayWork(actor, task.project.members);
    const assigneeName = task.assignee ? `${task.assignee.firstName} ${task.assignee.lastName}`.trim() : '';
    const creatorName = task.creator ? `${task.creator.firstName} ${task.creator.lastName}`.trim() : '';
    return {
      ...this.present(task),
      title: task.title,
      description: task.description,
      projectId: task.project.id,
      projectName: task.project.name,
      project: { id: task.project.id, name: task.project.name, siteUrl: task.project.domain },
      categoryId: task.categoryId,
      categoryName: task.category?.name ?? null,
      categoryColor: task.category?.color ?? null,
      workflowStatusId: task.workflowStatusId,
      workflowStatusName: task.workflowStatus?.name ?? null,
      isInReport: task.isInReport,
      reportNote: task.reportNote,
      reports: task.reportLinks.map(({ report }) => report),
      plannedHours: Number(task.plannedHours),
      actualHours: Number(task.actualHours),
      deadline: task.deadline,
      reviewComment: task.reviewComment,
      assigneeId: task.assigneeId,
      planMonth: task.planMonth,
      monthlyPlanId: task.monthlyPlanId,
      originMonth: taskMonthOrigin(task),
      roadmapStageId: task.roadmapStageId,
      roadmapItemId: task.roadmapItemId,
      roadmapStages: task.project.roadmapStages,
      lifecycleStatus: task.lifecycleStatus,
      assigneeName,
      assignee: task.assignee ? { id: task.assignee.id, name: assigneeName, email: task.assignee.email } : null,
      creatorId: task.creatorId,
      creatorName,
      creator: task.creator ? { id: task.creator.id, name: creatorName } : null,
      reporterId: task.reporterId,
      reporterName: [task.reporterMembership.user.firstName, task.reporterMembership.user.lastName].join(' ').trim(),
      collaboratorIds: task.assignees.filter(({ role }) => role === 'COLLABORATOR').map(({ userId }) => userId),
      watcherIds: task.assignees.filter(({ role }) => role === 'WATCHER').map(({ userId }) => userId),
      participantHistory: task.participantHistory,
      reporterNeedsReplacement: task.lifecycleStatus !== 'DONE' &&
        (!task.reporterMembership.isActive || Boolean(task.reporterMembership.blockedAt || task.reporterMembership.user.blockedAt)),
      assigneeNeedsReplacement: task.lifecycleStatus !== 'DONE' && task.primaryMembership !== null &&
        (!task.primaryMembership.isActive || Boolean(task.primaryMembership.blockedAt || task.primaryMembership.user.blockedAt)),
      capabilities: {
        manageParticipants: mayWork && can(actor.role, 'task.assign', ctx) && (ctx.isSetter || this.isLead(actor)),
        changeDeadline: mayWork && ctx.isSetter === true,
        workStep: mayWork && ctx.isAssignee === true && can(actor.role, 'task.update', ctx),
        review: mayWork && can(actor.role, 'task.review', ctx),
        accept: mayWork && can(actor.role, 'task.review', ctx) && task.approvals.length === 0,
        complete: task.lifecycleStatus === 'IN_PROGRESS' && this.canComplete(actor, task, task.approvals.length > 0),
        submit: mayWork && task.assigneeId === actor.sub && can(actor.role, 'task.update', ctx),
        logTime: mayWork && can(actor.role, 'time.log', ctx) &&
          Boolean(ctx.isAssignee || ctx.isSetter || task.assignees.some(({ userId }) => userId === actor.sub)),
      },
      parentId: task.parentTaskId,
      parent: task.parentTask
        ? {
            id: task.parentTask.id,
            title: task.parentTask.title,
            status: task.parentTask.lifecycleStatus,
            reviewComment: task.parentTask.reviewComment,
            assignee: task.parentTask.assignee
              ? {
                  id: task.parentTask.assignee.id,
                  name: `${task.parentTask.assignee.firstName} ${task.parentTask.assignee.lastName}`.trim(),
                }
              : null,
          }
        : null,
      subtasks: task.subtasks.map((sub) => ({
        id: sub.id,
        title: sub.title,
        status: sub.lifecycleStatus,
        deadline: sub.deadline,
        plannedHours: Number(sub.plannedHours),
        actualHours: Number(sub.actualHours),
        assignee: sub.assignee
          ? { id: sub.assignee.id, name: `${sub.assignee.firstName} ${sub.assignee.lastName}`.trim() }
          : null,
      })),
      createdAt: task.createdAt,
      statusHistory: task.statusHistory.map((h) => ({
        id: h.id,
        oldStatus: h.oldStatus,
        newStatus: h.newStatus,
        reason: h.reason,
        createdAt: h.createdAt,
        changedByName: h.changedBy ? `${h.changedBy.firstName} ${h.changedBy.lastName}`.trim() : null,
      })),
      comments: task.comments.map((comment) => ({
        id: comment.id,
        text: comment.text,
        isInReport: comment.isReportNote,
        attachments: normalizeAttachments(comment.attachments),
        createdAt: comment.createdAt,
        author: comment.author ? `${comment.author.firstName} ${comment.author.lastName}`.trim() : 'Сотрудник',
      })),
    };
  }

  async create(actor: AuthPayload, dto: CreateTaskDto) {
    const requestedStatus = dto.status ?? dto.lifecycleStatus;
    if (requestedStatus && requestedStatus !== 'PLANNED') {
      throw new BadRequestException('Новая задача создаётся в запланированном состоянии');
    }
    const projectId = resolveProjectId(dto.projectId);
    const result = await this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const liveActor = await currentActor(tx, actor);
      const project = await tx.project.findFirst({
        where: { ...projectWhere(liveActor, 'task.create'), id: projectId, archivedAt: null, status: { not: 'ARCHIVED' } },
        select: { id: true },
      });
      if (!project) throw new NotFoundException('Проект не найден');
      if (dto.requestId) {
        const saved = await tx.task.findUnique({
          where: { companyId_creatorId_requestId: { companyId: actor.companyId, creatorId: actor.sub, requestId: dto.requestId } },
        });
        if (saved) {
          if (saved.projectId !== projectId || saved.trashedAt) throw new ConflictException('Запрос уже использован');
          return { task: saved, created: false };
        }
      }
      if (dto.assigneeId) await this.ensureMember(actor.companyId, dto.assigneeId, tx);
      const links = await this.resolveRoadmapLinks(tx, projectId, dto.roadmapStageId, dto.roadmapItemId);
      const workflow = await this.resolveWorkflow(actor.companyId, dto.categoryId, dto.workflowStatusId, tx);
      const parentTaskId = await this.resolveParentTask(actor.companyId, projectId, dto.parentTaskId ?? dto.parentId, undefined, tx);
      let monthlyPlanId: string | undefined;
      if (dto.planMonth) {
        const periodMonth = new Date(metricMonth(dto.planMonth) + '-01T00:00:00Z');
        const existing = await tx.projectMonthlyPlan.findFirst({
          where: { projectId, periodMonth, archivedAt: null, trashedAt: null }, select: { id: true },
        });
        const plan = existing ?? await tx.projectMonthlyPlan.create({
          data: { projectId, periodMonth, monthIndex: 1, name: 'План ' + dto.planMonth }, select: { id: true },
        });
        monthlyPlanId = plan.id;
      }
      const created = await tx.task.create({
        data: {
          projectId,
          creatorId: actor.sub,
          reporterId: actor.sub,
          requestId: dto.requestId,
          assigneeId: dto.assigneeId || null,
          parentTaskId,
          monthlyPlanId,
          ...links,
          ...workflow,
          planMonth: dto.planMonth ?? null,
          title: dto.title.trim(),
          description: dto.description?.trim() || null,
          deadline: dto.deadline ? new Date(dto.deadline) : null,
          plannedHours: dto.estimatedHours ?? 0,
          isInReport: dto.isInReport ?? false,
          reportNote: dto.reportNote?.trim() || null,
          lifecycleStatus: 'PLANNED',
        },
      });
      await tx.$queryRaw`SELECT set_config('crm.task_actor_id', ${actor.sub}, true)`;
      await this.replaceParticipants(tx, created.id, actor.companyId, created.assigneeId, 'COLLABORATOR', dto.collaboratorIds);
      await this.replaceParticipants(tx, created.id, actor.companyId, created.assigneeId, 'WATCHER', dto.watcherIds);
      await this.recordStatusHistory(tx, created.id, actor.sub, null, 'PLANNED');
      if (created.isInReport && created.reportNote) await this.addReportNote(tx, created.id, actor.sub, created.reportNote);
      return { task: created, created: true };
    });
    const { task } = result;
    if (result.created) await this.notifyAssignment(actor, task, dto.assigneeId);
    return { ...this.present(task), parentId: task.parentTaskId };
  }

  async duplicate(actor: AuthPayload, id: string, requestId?: string) {
    const source = await this.prisma.task.findFirst({ where: { ...taskViewWhere(actor), id } });
    if (!source) throw new NotFoundException('Задача не найдена');
    return this.create(actor, {
      title: source.title + ' (копия)', description: source.description ?? undefined,
      projectId: source.projectId, categoryId: source.categoryId ?? undefined,
      estimatedHours: Number(source.plannedHours), requestId,
    });
  }

  async update(actor: AuthPayload, id: string, dto: UpdateTaskDto) {
    const result = await this.mutate(actor, id, async (tx, liveActor, current) => {
      const ctx = this.contextFor(liveActor, current);
      assertCanWithContext(liveActor, 'task.update', ctx);
      const nextStatus = dto.status ?? dto.lifecycleStatus;
      if (nextStatus && nextStatus !== current.lifecycleStatus) {
        throw new BadRequestException('Используйте отдельную команду перехода');
      }
      if (dto.reviewComment !== undefined && dto.reviewComment !== current.reviewComment) {
        throw new BadRequestException('Причина возврата записывается при переходе');
      }
      if (dto.spentHours !== undefined && dto.spentHours !== Number(current.actualHours)) {
        throw new BadRequestException('Фактические часы меняются через журнал времени');
      }
      if (dto.planMonth !== undefined && dto.planMonth !== current.planMonth) {
        throw new ConflictException('Первоначальный месяц задаёт рабочий план. Свободную задачу можно прикрепить к плану отдельно');
      }
      const deadline = dto.deadline === undefined ? undefined : dto.deadline ? new Date(dto.deadline) : null;
      if (deadline !== undefined && deadline?.getTime() !== current.deadline?.getTime() && !ctx.isSetter) {
        throw new ForbiddenException('Дедлайн изменяет текущий постановщик');
      }

      let assigned: string | null | undefined;
      if (dto.assigneeId !== undefined && (dto.assigneeId || null) !== current.assigneeId) {
        this.assertCanManage(liveActor, current);
        assigned = dto.assigneeId || null;
        if (assigned) await this.ensureMember(actor.companyId, assigned, tx);
        this.requireAssignee(current.lifecycleStatus, assigned);
        await this.removeDuplicateCollaborator(tx, id, assigned);
      }

      const rawParentId = dto.parentTaskId !== undefined ? dto.parentTaskId : dto.parentId;
      const parentTaskId = rawParentId === undefined ? undefined
        : await this.resolveParentTask(actor.companyId, current.projectId, rawParentId, current.id, tx);
      const links = dto.roadmapStageId === undefined && dto.roadmapItemId === undefined ? {}
        : await this.resolveRoadmapLinks(
          tx, current.projectId,
          dto.roadmapStageId === undefined ? current.roadmapStageId : dto.roadmapStageId || null,
          dto.roadmapItemId === undefined ? current.roadmapItemId : dto.roadmapItemId || null,
        );

      const categoryId = dto.categoryId === undefined ? current.categoryId : dto.categoryId || null;
      const changesProcess = categoryId !== current.categoryId;
      const changesStep = dto.workflowStatusId !== undefined && (dto.workflowStatusId || null) !== current.workflowStatusId;
      let workflow = {};
      if (changesProcess || changesStep) {
        if (changesProcess) this.assertCanManage(liveActor, current);
        else if (!ctx.isAssignee) throw new ForbiddenException('Этап меняет исполнитель или соисполнитель');
        workflow = await this.resolveWorkflow(actor.companyId, categoryId, dto.workflowStatusId, tx);
        await tx.activityLog.create({
          data: {
            companyId: actor.companyId, projectId: current.projectId, taskId: id, actorId: actor.sub,
            action: 'task.workflow.changed', entity: 'Task', entityId: id, summary: 'Изменён бизнес-процесс задачи',
            metadata: { previousCategoryId: current.categoryId, previousWorkflowStatusId: current.workflowStatusId, ...workflow },
          },
        });
      }
      const task = await tx.task.update({
        where: { id },
        data: {
          title: dto.title?.trim() || undefined,
          description: dto.description === undefined ? undefined : dto.description?.trim() || null,
          assigneeId: assigned,
          parentTaskId,
          ...links,
          ...workflow,
          deadline,
          plannedHours: dto.estimatedHours,
          isInReport: dto.isInReport,
          reportNote: dto.reportNote === undefined ? undefined : dto.reportNote?.trim() || null,
        },
      });
      if (task.isInReport && task.reportNote && (
        task.reportNote !== current.reportNote ||
        (!current.isInReport && !await tx.taskComment.findFirst({
          where: { taskId: id, isReportNote: true, text: task.reportNote }, select: { id: true },
        }))
      )) {
        await this.addReportNote(tx, id, liveActor.sub, task.reportNote);
      }
      const notices = [];
      if (assigned !== undefined) {
        for (const userId of new Set([assigned, current.assigneeId].filter((userId): userId is string => Boolean(userId)))) {
          notices.push({ companyId: liveActor.companyId, userId, actorId: liveActor.sub, objectId: id,
            type: 'TASK_PARTICIPANTS' as const, eventKey: `task:primary:${id}:${task.updatedAt.toISOString()}`,
            title: 'Изменён исполнитель', message: task.title, link: '/tasks/' + id,
          });
        }
      }
      if (deadline !== undefined && deadline?.getTime() !== current.deadline?.getTime()) {
        for (const userId of new Set([task.reporterId, task.assigneeId, ...current.assignees.map(person => person.userId)].filter((userId): userId is string => Boolean(userId)))) {
          notices.push({ companyId: liveActor.companyId, userId, actorId: liveActor.sub, objectId: id,
            type: 'TASK_DEADLINE' as const, eventKey: `task:deadline:changed:${id}:${task.updatedAt.toISOString()}`,
            title: 'Изменён срок задачи', message: task.title, link: '/tasks/' + id,
          });
        }
      }
      await this.notifications.record(tx, notices);
      return { task, assigned };
    });
    await this.notifyAssignment(actor, result.task, result.assigned);
    return this.present(result.task);
  }

  async setParticipants(actor: AuthPayload, id: string, dto: UpdateTaskParticipantsDto) {
    const result = await this.mutate(actor, id, async (tx, liveActor, current) => {
      this.assertCanManage(liveActor, current);
      const reporterId = dto.reporterId ?? current.reporterId;
      if (reporterId !== current.reporterId) {
        const member = await this.ensureMember(actor.companyId, reporterId, tx);
        const candidate = { ...liveActor, sub: reporterId, memberId: member.id, role: member.role };
        const scope = projectWhere(candidate, 'task.create');
        if (!await tx.project.findFirst({ where: { ...scope, id: current.projectId }, select: { id: true } })) {
          throw new ForbiddenException('Новый постановщик должен иметь право создавать задачи проекта');
        }
      }
      const assigneeId = dto.assigneeId === undefined ? current.assigneeId : dto.assigneeId;
      const changedAssignee = assigneeId !== current.assigneeId;
      if (changedAssignee && assigneeId) await this.ensureMember(actor.companyId, assigneeId, tx);
      this.requireAssignee(current.lifecycleStatus, assigneeId);
      await this.removeDuplicateCollaborator(tx, id, assigneeId);
      const updated = await tx.task.update({ where: { id }, data: { reporterId, assigneeId } });
      await this.replaceParticipants(tx, id, actor.companyId, assigneeId, 'COLLABORATOR', dto.collaboratorIds);
      await this.replaceParticipants(tx, id, actor.companyId, assigneeId, 'WATCHER', dto.watcherIds);
      const previous = new Set(current.assignees.map(person => `${person.role}:${person.userId}`));
      const changes = new Set<string>();
      for (const [role, ids] of [['COLLABORATOR', dto.collaboratorIds], ['WATCHER', dto.watcherIds]] as const) {
        if (!ids) continue;
        const after = new Set(ids);
        for (const userId of ids) if (!previous.has(`${role}:${userId}`)) changes.add(userId);
        for (const person of current.assignees) if (person.role === role && !after.has(person.userId)) changes.add(person.userId);
      }
      if (changedAssignee && current.assigneeId) changes.add(current.assigneeId);
      if (reporterId !== current.reporterId) { changes.add(reporterId); changes.add(current.reporterId); }
      await this.notifications.record(tx, [...changes].map(userId => ({ companyId: liveActor.companyId,
        userId, actorId: liveActor.sub, objectId: id, type: 'TASK_PARTICIPANTS',
        eventKey: `task:participants:${id}:${updated.updatedAt.toISOString()}`, title: 'Изменён состав задачи',
        message: 'Изменилось участие в задаче.', link: '/tasks/' + id,
      })));
      return { updated, assigned: changedAssignee ? assigneeId : null };
    });
    await this.notifyAssignment(actor, result.updated, result.assigned);
    return this.present(result.updated);
  }

  private assertCanManage(actor: AuthPayload, task: TaskRow) {
    const ctx = this.contextFor(actor, task);
    assertCanWithContext(actor, 'task.assign', ctx);
    if (!ctx.isSetter && !this.isLead(actor)) {
      throw new ForbiddenException('Составом задачи управляет постановщик или уполномоченный руководитель');
    }
  }

  private isLead(actor: AuthPayload) {
    return actor.role === 'owner' || actor.role === 'seo_head' || actor.role === 'mgr_head';
  }

  private async removeDuplicateCollaborator(tx: Prisma.TransactionClient, taskId: string, assigneeId: string | null) {
    if (assigneeId) await tx.taskAssignee.deleteMany({ where: { taskId, userId: assigneeId, role: 'COLLABORATOR' } });
  }

  private async replaceParticipants(
    tx: Prisma.TransactionClient, taskId: string, companyId: string, assigneeId: string | null,
    role: Extract<TaskParticipantRole, 'COLLABORATOR' | 'WATCHER'>, userIds?: string[],
  ) {
    if (!userIds) return;
    const ids = [...new Set(userIds)];
    if (role === 'COLLABORATOR' && assigneeId && ids.includes(assigneeId)) {
      throw new BadRequestException('Основной исполнитель уже участвует в выполнении задачи');
    }
    const current = await tx.taskAssignee.findMany({ where: { taskId, role }, select: { userId: true } });
    const additions = ids.filter((userId) => !current.some((member) => member.userId === userId));
    if (additions.length) {
      const eligible = await tx.companyMember.count({
        where: { companyId, userId: { in: additions }, isActive: true, blockedAt: null,
          role: { notIn: role === 'WATCHER' ? ['client', 'contractor'] : ['client'] }, user: { blockedAt: null } },
      });
      if (eligible !== additions.length) throw new NotFoundException('Доступный участник не найден');
    }
    await tx.taskAssignee.deleteMany({ where: { taskId, role, userId: { notIn: ids } } });
    if (additions.length) {
      await tx.taskAssignee.createMany({ data: additions.map((userId) => ({ companyId, taskId, role, userId })) });
    }
  }

  private async resolveRoadmapLinks(
    tx: Prisma.TransactionClient, projectId: string, stageId?: string | null, itemId?: string | null,
  ) {
    const item = itemId ? await tx.projectRoadmapItem.findFirst({
      where: { id: itemId, projectId, trashedAt: null, archivedAt: null }, select: { id: true, stageId: true },
    }) : null;
    if (itemId && (!item || (stageId && stageId !== item.stageId))) {
      throw new BadRequestException('Работа дорожной карты не относится к выбранному этапу проекта');
    }
    const roadmapStageId = item?.stageId ?? stageId ?? null;
    if (roadmapStageId && !await tx.projectRoadmapStage.findFirst({
      where: { id: roadmapStageId, projectId, trashedAt: null, archivedAt: null }, select: { id: true },
    })) throw new NotFoundException('Этап дорожной карты не найден');
    return { roadmapStageId, roadmapItemId: item?.id ?? null };
  }

  private async notifyAssignment(
    actor: AuthPayload, task: { id: string; title: string; updatedAt: Date }, userId?: string | null,
  ) {
    if (!userId || userId === actor.sub) return;
    await this.notifications.createNotification({
      companyId: actor.companyId, userId, type: 'TASK_ASSIGNED', title: 'Новая задача', actorId: actor.sub, objectId: task.id,
      eventKey: `task:assignment:${task.id}:${task.updatedAt.toISOString()}`,
      message: 'Вас назначили исполнителем задачи: ' + task.title, link: '/tasks/' + task.id,
    });
  }

  async comment(actor: AuthPayload, id: string, dto: CreateCommentDto) {
    const urls = (dto.attachments ?? []).map((attachment) => attachment.url);
    const text = (dto.text ?? '').trim() || (urls.length ? 'Вложение' : '');
    if (!text) throw new BadRequestException('Напишите сообщение или прикрепите файл');
    const { saved, recipients } = await this.mutate(actor, id, async (tx, liveActor, task) => {
      const ctx = this.contextFor(liveActor, task);
      assertCanWithContext(liveActor, 'comment.internal.write', ctx);
      const external = liveActor.role === 'contractor';
      if (external && (dto.isInReport || dto.audience === 'internal')) {
        throw new ForbiddenException('Подрядчик пишет в обсуждение участников задачи');
      }
      if (dto.isInReport) assertCanWithContext(liveActor, 'report.draft', ctx);
      const isInternal = !external && dto.audience !== 'participants';
      if (dto.requestId) {
        const existing = await tx.taskComment.findUnique({
          where: { taskId_authorId_requestId: { taskId: id, authorId: actor.sub, requestId: dto.requestId } },
          include: { author: { select: { firstName: true, lastName: true } } },
        });
        if (existing) return { saved: existing, recipients: [] };
      }
      if (dto.hours != null) {
        this.assertTimeParticipant(liveActor, task);
      }
      const attachments = await bindAttachments(tx, liveActor, 'TASK', id, urls);
      const saved = await tx.taskComment.create({
        data: {
          taskId: id, authorId: actor.sub, requestId: dto.requestId, text, isInternal, isReportNote: dto.isInReport ?? false,
          attachments: attachments.map((file) => ({ ...file })),
        },
        include: { author: { select: { firstName: true, lastName: true } } },
      });
      if (dto.hours != null) {
        await tx.taskTimeLog.create({
          data: {
            taskId: id, userId: actor.sub, enteredById: actor.sub, requestId: dto.requestId,
            hours: dto.hours, comment: text, loggedAt: new Date(),
          },
        });
      }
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
        const recipientContext = { ...liveActor, sub: recipient.userId, memberId: recipient.id, role: recipient.role };
        if (await tx.task.findFirst({ where: { ...taskViewWhere(recipientContext), id }, select: { id: true } })) {
          eligibleRecipients.push(recipient);
        }
      }
      return { saved, recipients: eligibleRecipients };
    });
    await Promise.all(recipients.map((recipient) => this.notifications.createNotification({
      companyId: actor.companyId,
      userId: recipient.userId,
      type: 'TASK_COMMENT', actorId: actor.sub, objectId: id, eventKey: 'task:comment:' + saved.id,
      title: 'Новый комментарий к задаче',
      message: 'Участник добавил комментарий к задаче.',
      link: recipient.role === 'contractor' ? '/tasks/assigned?task=' + id : '/tasks/' + id,
    })));
    return {
      id: saved.id,
      text: saved.text,
      isInReport: saved.isReportNote,
      audience: saved.isInternal ? 'internal' : 'participants',
      attachments: normalizeAttachments(saved.attachments),
      hours: dto.hours ?? null,
      author: saved.author ? [saved.author.firstName, saved.author.lastName].join(' ').trim() : 'Сотрудник',
      createdAt: saved.createdAt,
    };
  }

  async setCommentReport(actor: AuthPayload, id: string, commentId: string, isInReport: boolean) {
    return this.mutate(actor, id, async (tx, liveActor, task) => {
      assertCanWithContext(liveActor, 'report.draft', this.contextFor(liveActor, task));
      const result = await tx.taskComment.updateMany({ where: { id: commentId, taskId: id }, data: { isReportNote: isInReport } });
      if (!result.count) throw new NotFoundException('Комментарий не найден');
      return { id: commentId, isInReport };
    });
  }

  async listTime(actor: AuthPayload, id: string) {
    const task = await this.load(actor, id);
    const ctx = this.contextFor(actor, task);
    assertCanWithContext(actor, 'time.view', ctx);
    const entries = await this.prisma.taskTimeLog.findMany({
      where: { taskId: id, ...(actor.role === 'contractor' ? { userId: actor.sub } : {}) },
      orderBy: [{ loggedAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true, userId: true, enteredById: true, hours: true, comment: true, loggedAt: true, createdAt: true,
        user: { select: { firstName: true, lastName: true } },
      },
    });
    return entries.map((entry) => ({
      ...entry,
      hours: Number(entry.hours),
      canCorrect: !task.archivedAt && !task.project.archivedAt && task.project.status !== 'ARCHIVED' &&
        can(actor.role, 'time.approve', { ...ctx, isAuthor: entry.userId === actor.sub }),
    }));
  }

  async logTime(actor: AuthPayload, id: string, dto: TaskTimeDto) {
    return this.mutate(actor, id, async (tx, liveActor, task) => {
      this.assertTimeParticipant(liveActor, task);
      const previous = dto.requestId ? await tx.taskTimeLog.findUnique({
        where: { taskId_userId_requestId: { taskId: id, userId: actor.sub, requestId: dto.requestId } },
      }) : null;
      const entry = previous ?? await tx.taskTimeLog.create({
        data: {
          taskId: id, userId: actor.sub, enteredById: actor.sub, requestId: dto.requestId,
          hours: dto.hours, comment: dto.comment?.trim() || null, loggedAt: dto.loggedAt ? new Date(dto.loggedAt) : new Date(),
        },
      });
      return { ...entry, hours: Number(entry.hours) };
    });
  }

  async correctTime(actor: AuthPayload, id: string, entryId: string, dto: CorrectTaskTimeDto) {
    return this.mutate(actor, id, async (tx, liveActor, task) => {
      const reason = dto.reason.trim();
      if (!reason) throw new BadRequestException('Укажите причину корректировки');
      const original = await tx.taskTimeLog.findFirst({ where: { id: entryId, taskId: id } });
      if (!original) throw new NotFoundException('Запись времени не найдена');
      assertCanWithContext(liveActor, 'time.approve', { ...this.contextFor(liveActor, task), isAuthor: original.userId === actor.sub });
      const corrected = await tx.taskTimeLog.update({ where: { id: entryId }, data: { hours: dto.hours } });
      await tx.activityLog.create({
        data: {
          companyId: actor.companyId, projectId: task.projectId, taskId: id, actorId: actor.sub,
          entity: 'TaskTimeLog', entityId: entryId, action: 'task.time.corrected', summary: reason,
          metadata: { previousHours: original.hours.toFixed(2), hours: corrected.hours.toFixed(2), userId: original.userId },
        },
      });
      return { ...corrected, hours: Number(corrected.hours) };
    });
  }

  private assertTimeParticipant(actor: AuthPayload, task: TaskRow) {
    const ctx = this.contextFor(actor, task);
    assertCanWithContext(actor, 'time.log', ctx);
    if (!ctx.isAssignee && !ctx.isSetter && !task.assignees.some((member) => member.userId === actor.sub)) {
      throw new ForbiddenException('Время учитывают участники задачи');
    }
  }

  private contextFor(
    actor: AuthPayload,
    task: {
      creatorId: string | null;
      reporterId: string;
      assigneeId: string | null;
      assignees?: { userId: string; role: TaskParticipantRole }[];
      project: { members: { userId: string }[] };
    },
  ): AccessContext {
    return {
      isMember: task.project.members.some((m) => m.userId === actor.sub),
      isSetter: task.reporterId === actor.sub,
      isAssignee:
        task.assigneeId === actor.sub || (task.assignees?.some((a) => a.userId === actor.sub && (a.role === 'COLLABORATOR' || a.role === 'ASSIGNEE')) ?? false),
      isAuthor: task.creatorId === actor.sub,
    };
  }

  private requireAssignee(status: TaskLifecycleStatus, assigneeId?: string | null) {
    if (status !== TaskLifecycleStatus.PLANNED && !assigneeId) {
      throw new BadRequestException('Назначьте основного исполнителя перед началом работы');
    }
  }

  private canComplete(actor: AuthPayload, task: Pick<TaskRow, 'creatorId' | 'reporterId' | 'assigneeId' | 'project' | 'archivedAt'>,
    blockedByApproval: boolean) {
    if (blockedByApproval || task.archivedAt || task.project.archivedAt || task.project.status === 'ARCHIVED' ||
      task.reporterId !== actor.sub || task.assigneeId !== actor.sub ||
      !this.mayWork(actor, task.project.members)) return false;
    const ctx = this.contextFor(actor, task);
    return can(actor.role, 'task.update', ctx) && can(actor.role, 'task.review', ctx);
  }

  private mayWork(actor: AuthPayload, members: { userId: string; projectRole: string }[]) {
    return scopeFor(actor, 'task.update') !== 'member' || members.some(member => member.userId === actor.sub && member.projectRole !== 'GUEST');
  }

  private mutate<T>(
    actor: AuthPayload,
    taskId: string,
    work: (tx: Prisma.TransactionClient, actor: AuthPayload, task: TaskRow) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const activeActor = await currentActor(tx, actor);
      const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "Task" WHERE id = ${taskId} AND "companyId" = ${actor.companyId} FOR UPDATE
      `;
      if (!locked) throw new NotFoundException('Задача не найдена');
      const task = await this.load(activeActor, taskId, tx);
      if (!this.mayWork(activeActor, task.project.members)) throw new ForbiddenException('Гостю доступен просмотр проекта');
      if (task.archivedAt || task.project.archivedAt || task.project.status === 'ARCHIVED') {
        throw new ConflictException('Задача находится в архиве');
      }
      await tx.$queryRaw`SELECT set_config('crm.task_actor_id', ${activeActor.sub}, true)`;
      return work(tx, activeActor, task);
    });
  }

  private async load(actor: AuthPayload, taskId: string, db: Prisma.TransactionClient = this.prisma): Promise<TaskRow> {
    const task = await db.task.findFirst({
      where: { ...taskViewWhere(actor), id: taskId },
      include: {
        project: { select: { companyId: true, name: true, archivedAt: true, status: true, members: { select: { userId: true, projectRole: true } } } },
        assignees: { select: { userId: true, role: true } },
      },
    });
    if (!task) throw new NotFoundException('Задача не найдена');
    return task;
  }

  private async ensureMember(companyId: string, userId: string, db: Prisma.TransactionClient = this.prisma) {
    const member = await db.companyMember.findFirst({ where: { companyId, userId, isActive: true, blockedAt: null, role: { not: 'client' }, user: { blockedAt: null } } });
    if (!member) throw new NotFoundException('Сотрудник не найден');
    return member;
  }

  private async resolveWorkflow(
    companyId: string,
    categoryId?: string | null,
    workflowStatusId?: string | null,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<{ categoryId: string | null; workflowStatusId: string | null }> {
    if (!categoryId) {
      if (workflowStatusId) throw new BadRequestException('Сначала выберите бизнес-процесс');
      return { categoryId: null, workflowStatusId: null };
    }
    const cat = await db.workflowCategory.findFirst({
      where: { id: categoryId, companyId, archivedAt: null },
      include: { statuses: { where: { archivedAt: null }, orderBy: { sortOrder: 'asc' } } },
    });
    if (!cat) throw new NotFoundException('Бизнес-процесс не найден');
    const matched = workflowStatusId ? cat.statuses.find((s) => s.id === workflowStatusId) : undefined;
    if (workflowStatusId && !matched) throw new BadRequestException('Этап не относится к выбранному бизнес-процессу');
    const initial = cat.statuses.find((s) => s.isInitial) ?? cat.statuses[0];
    return {
      categoryId: cat.id,
      workflowStatusId: matched?.id ?? initial?.id ?? null,
    };
  }

  private present(task: { id: string; lifecycleStatus: TaskLifecycleStatus; assigneeId: string | null }) {
    return { id: task.id, status: task.lifecycleStatus, assigneeId: task.assigneeId };
  }

  private async resolveParentTask(
    companyId: string,
    projectId: string,
    rawParentId?: string | null,
    selfId?: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<string | null> {
    const parentId = rawParentId?.trim() || null;
    if (!parentId) return null;
    if (selfId && parentId === selfId) {
      throw new BadRequestException('Задача не может быть родителем самой себя');
    }
    const parent = await db.task.findFirst({
      where: { id: parentId, projectId, companyId, trashedAt: null, archivedAt: null },
      select: { id: true, parentTaskId: true },
    });
    if (!parent) {
      throw new BadRequestException('Родительская задача не найдена в выбранном проекте');
    }
    if (parent.parentTaskId) {
      throw new BadRequestException('Подзадача не может иметь собственные подзадачи (допустим только 1 уровень вложенности)');
    }
    if (selfId) {
      const childCount = await db.task.count({ where: { parentTaskId: selfId } });
      if (childCount > 0) {
        throw new BadRequestException('Задача с подзадачами не может стать подзадачей');
      }
    }
    return parent.id;
  }

  private async recordStatusHistory(
    tx: Prisma.TransactionClient,
    taskId: string,
    changedById: string | null,
    oldStatus: TaskLifecycleStatus | null,
    newStatus: TaskLifecycleStatus,
    reason?: string | null,
  ) {
    await tx.taskStatusHistory.create({
      data: {
        taskId,
        changedById,
        oldStatus,
        newStatus,
        reason: reason?.trim() || null,
      },
    });
  }

  private async addReportNote(tx: Prisma.TransactionClient, taskId: string, authorId: string, text: string) {
    await tx.taskComment.create({ data: { taskId, authorId, text, isInternal: true, isReportNote: true } });
  }
}

type TaskRow = {
  reporterId: string;
  id: string;
  title: string;
  projectId: string;
  lifecycleStatus: TaskLifecycleStatus;
  reviewComment: string | null;
  deadline: Date | null;
  planMonth: string | null;
  isInReport: boolean;
  reportNote: string | null;
  archivedAt: Date | null;
  actualHours: Prisma.Decimal;
  workflowStatusId: string | null;
  roadmapStageId: string | null;
  roadmapItemId: string | null;
  categoryId: string | null;
  creatorId: string | null;
  assigneeId: string | null;
  assignees: { userId: string; role: TaskParticipantRole }[];
  project: { companyId: string; name: string; archivedAt: Date | null; status: string; members: { userId: string; projectRole: string }[] };
};
