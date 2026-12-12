import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { type AccessContext } from '@crm/access';
import { NotificationType, Prisma, TaskLifecycleStatus } from '@prisma/client';
import { AuthPayload } from '../auth/auth.types';
import { assertCan, assertCanWithContext } from '../access';
import { throwIfForeignKeyConflict } from '../common/helpers';
import { bindAttachments, normalizeAttachments } from '../files/attachments';
import { NotificationsService } from '../notifications/notifications.service';
import { projectWhere, taskAssignmentWhere, taskViewWhere } from '../object-access';
import { PrismaService } from '../prisma/prisma.service';
import { resolveProjectId } from '../projects/slugs';
import { ChangeStatusDto, CreateCommentDto, CreateTaskDto, UpdateTaskDto } from './dto';

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async changeStatus(actor: AuthPayload, taskId: string, dto: ChangeStatusDto) {
    if (dto.action) {
      return this.transition(actor, taskId, dto.action, dto.reason);
    }
    if (!dto.status) {
      throw new BadRequestException('Укажите статус или переход');
    }
    return this.setStatus(actor, taskId, dto.status, dto.reason, dto.rework);
  }

  async setStatus(
    actor: AuthPayload,
    taskId: string,
    rawNextStatus: TaskLifecycleStatus | 'REWORK',
    reason?: string,
    reworkFlag?: boolean,
  ) {
    const task = await this.load(actor, taskId);
    const from = task.lifecycleStatus;
    const nextStatus =
      rawNextStatus === 'REWORK' ? TaskLifecycleStatus.IN_PROGRESS : rawNextStatus;
    this.requireAssignee(nextStatus, task.assigneeId);
    const isReturnToWork =
      rawNextStatus === 'REWORK' ||
      Boolean(reworkFlag) ||
      (from === TaskLifecycleStatus.ON_REVIEW && nextStatus === TaskLifecycleStatus.IN_PROGRESS);
    const wasInRework = from === TaskLifecycleStatus.IN_PROGRESS && Boolean(task.reviewComment);
    if (from === nextStatus && isReturnToWork === wasInRework) {
      return this.present(task);
    }
    const ctx = this.contextFor(actor, task);
    assertCanWithContext(actor, 'task.update', ctx);
    if (
      from === TaskLifecycleStatus.DONE ||
      nextStatus === TaskLifecycleStatus.DONE ||
      from === TaskLifecycleStatus.ON_REVIEW ||
      isReturnToWork
    ) {
      this.assertCanReview(actor, task, ctx);
    }
    const note = reason?.trim();
    const data: Prisma.TaskUpdateInput = {
      lifecycleStatus: nextStatus,
      ...(isReturnToWork
        ? { reviewComment: note || 'Возвращена на доработку' }
        : nextStatus === TaskLifecycleStatus.DONE ||
            nextStatus === TaskLifecycleStatus.PLANNED ||
            nextStatus === TaskLifecycleStatus.ON_REVIEW ||
            nextStatus === TaskLifecycleStatus.IN_PROGRESS
          ? { reviewComment: null }
          : note
            ? { reviewComment: note }
            : {}),
    };
    const updated = await this.prisma.task.update({
      where: { id: task.id },
      data,
    });
    await this.recordStatusHistory(task.id, actor.sub, from, nextStatus, note);
    if (nextStatus === TaskLifecycleStatus.ON_REVIEW && task.creatorId && task.creatorId !== actor.sub) {
      const actorName = await this.personName(actor.sub);
      await this.notifications.createNotification({
        companyId: task.project.companyId,
        userId: task.creatorId,
        type: NotificationType.TASK_SUBMITTED,
        title: 'Задача на проверке',
        message: `${actorName} сдал задачу «${task.title}».`,
        link: `/tasks/${task.id}`,
      });
    } else if (nextStatus === TaskLifecycleStatus.DONE && task.assigneeId && task.assigneeId !== actor.sub) {
      await this.notifications.createNotification({
        companyId: task.project.companyId,
        userId: task.assigneeId,
        type: NotificationType.TASK_DONE,
        title: 'Задача принята',
        message: `Задача «${task.title}» принята и завершена.`,
        link: `/tasks/${task.id}`,
      });
    } else if (isReturnToWork && task.assigneeId && task.assigneeId !== actor.sub) {
      await this.notifications.createNotification({
        companyId: task.project.companyId,
        userId: task.assigneeId,
        type: NotificationType.TASK_REWORK,
        title: 'Задача возвращена',
        message: `Задачу «${task.title}» вернули на доработку${note ? `: ${note}` : ''}`,
        link: `/tasks/${task.id}`,
      });
    }
    return this.present(updated);
  }

  async transition(
    actor: AuthPayload,
    taskId: string,
    action: 'submit' | 'accept' | 'rework' | 'assign',
    comment?: string,
    assigneeId?: string,
  ) {
    const task = await this.load(actor, taskId);
    const ctx = this.contextFor(actor, task);

    if (action === 'assign') {
      assertCanWithContext(actor, 'task.assign', ctx);
      return this.assign(actor, task, assigneeId);
    }
    if (action === 'submit') {
      assertCanWithContext(actor, 'task.update', ctx);
      return this.submit(actor, task);
    }
    if (action === 'accept') {
      this.assertCanReview(actor, task, ctx);
      return this.accept(actor, task);
    }
    this.assertCanReview(actor, task, ctx);
    return this.rework(actor, task, comment);
  }

  private assertCanReview(actor: AuthPayload, task: TaskRow, ctx: AccessContext) {
    // По ТЗ/правилам: исполнитель может закрыть задачу напрямую только если он же её постановщик.
    if (ctx.isAssignee && task.creatorId === actor.sub) {
      assertCanWithContext(actor, 'task.review', { ...ctx, isAssignee: false });
      return;
    }
    assertCanWithContext(actor, 'task.review', ctx);
  }

  private async submit(actor: AuthPayload, task: TaskRow) {
    this.requireAssignee(TaskLifecycleStatus.ON_REVIEW, task.assigneeId);
    if (task.lifecycleStatus === TaskLifecycleStatus.DONE) {
      throw new BadRequestException('Завершённую задачу нельзя сдать повторно');
    }
    if (task.lifecycleStatus === TaskLifecycleStatus.ON_REVIEW) {
      throw new BadRequestException('Задача уже на проверке');
    }
    const updated = await this.prisma.task.update({
      where: { id: task.id },
      data: { lifecycleStatus: TaskLifecycleStatus.ON_REVIEW, reviewComment: null },
    });
    await this.recordStatusHistory(task.id, actor.sub, task.lifecycleStatus, TaskLifecycleStatus.ON_REVIEW);
    if (task.creatorId && task.creatorId !== actor.sub) {
      const actorName = await this.personName(actor.sub);
      await this.notifications.createNotification({
        companyId: task.project.companyId,
        userId: task.creatorId,
        type: NotificationType.TASK_SUBMITTED,
        title: 'Задача на проверке',
        message: `${actorName} сдал задачу «${task.title}».`,
        link: `/tasks/${task.id}`,
      });
    }
    return this.present(updated);
  }

  private async accept(actor: AuthPayload, task: TaskRow) {
    if (task.lifecycleStatus !== TaskLifecycleStatus.ON_REVIEW) {
      throw new BadRequestException('Принять можно задачу на проверке');
    }
    const updated = await this.prisma.task.update({
      where: { id: task.id },
      data: { lifecycleStatus: TaskLifecycleStatus.DONE, reviewComment: null },
    });
    await this.recordStatusHistory(task.id, actor.sub, task.lifecycleStatus, TaskLifecycleStatus.DONE);
    if (task.assigneeId && task.assigneeId !== actor.sub) {
      await this.notifications.createNotification({
        companyId: task.project.companyId,
        userId: task.assigneeId,
        type: NotificationType.TASK_DONE,
        title: 'Задача принята',
        message: `Задача «${task.title}» принята и завершена.`,
        link: `/tasks/${task.id}`,
      });
    }
    return this.present(updated);
  }

  private async rework(actor: AuthPayload, task: TaskRow, comment?: string) {
    if (task.lifecycleStatus !== TaskLifecycleStatus.ON_REVIEW) {
      throw new BadRequestException('Вернуть можно задачу на проверке');
    }
    const note = comment?.trim();
    if (!note) throw new BadRequestException('Опишите, что исправить');
    const updated = await this.prisma.task.update({
      where: { id: task.id },
      data: { lifecycleStatus: TaskLifecycleStatus.IN_PROGRESS, reviewComment: note },
    });
    await this.recordStatusHistory(task.id, actor.sub, task.lifecycleStatus, TaskLifecycleStatus.IN_PROGRESS, note);
    if (task.assigneeId && task.assigneeId !== actor.sub) {
      await this.notifications.createNotification({
        companyId: task.project.companyId,
        userId: task.assigneeId,
        type: NotificationType.TASK_REWORK,
        title: 'Задача возвращена',
        message: `Задачу «${task.title}» вернули на доработку: ${note}`,
        link: `/tasks/${task.id}`,
      });
    }
    return this.present(updated);
  }

  private async assign(actor: AuthPayload, task: TaskRow, assigneeId?: string) {
    if (!assigneeId) throw new BadRequestException('Укажите исполнителя');
    const member = await this.prisma.companyMember.findFirst({
      where: { companyId: actor.companyId, userId: assigneeId, isActive: true },
    });
    if (!member) throw new NotFoundException('Сотрудник не найден');
    const updated = await this.updateWithParticipantHistory(actor.sub, task.id, { assigneeId });
    if (assigneeId !== actor.sub && assigneeId !== task.assigneeId) {
      await this.notifications.createNotification({
        companyId: task.project.companyId,
        userId: assigneeId,
        type: NotificationType.TASK_ASSIGNED,
        title: 'Новая задача',
        message: `Вас назначили исполнителем задачи: ${task.title}`,
        link: `/tasks/${task.id}`,
      });
    }
    return this.present(updated);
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
        timeLogs: {
          where: { userId: actor.sub },
          orderBy: [{ loggedAt: 'desc' }, { id: 'desc' }],
          select: { id: true, hours: true, loggedAt: true, comment: true },
        },
      },
    });
    if (!task) throw new NotFoundException('Задача не найдена');
    return {
      ...task,
      timeLogs: task.timeLogs.map((entry) => ({ ...entry, hours: Number(entry.hours) })),
    };
  }

  async list(actor: AuthPayload, filter?: { projectId?: string; planMonth?: string }) {
    const where: Prisma.TaskWhereInput = {
      ...taskViewWhere(actor),
      ...(filter?.projectId ? { projectId: resolveProjectId(filter.projectId) } : {}),
      ...(filter?.planMonth ? { planMonth: filter.planMonth } : {}),
    };

    const [rows, members] = await Promise.all([
      this.prisma.task.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 500,
        include: {
          project: { select: { id: true, name: true, domain: true } },
          assignee: { select: { id: true, firstName: true, lastName: true, email: true } },
          creator: { select: { id: true, firstName: true, lastName: true } },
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
            members: { select: { userId: true } },
            roadmapStages: { orderBy: [{ monthIndex: 'asc' }, { sortOrder: 'asc' }], select: { id: true, title: true } },
          },
        },
        assignee: { select: { id: true, firstName: true, lastName: true, email: true } },
        assignees: { where: { role: { in: ['ASSIGNEE', 'COLLABORATOR'] } }, select: { userId: true, role: true } },
        category: { select: { id: true, name: true, color: true } },
        workflowStatus: { select: { id: true, name: true, sortOrder: true } },
        creator: { select: { id: true, firstName: true, lastName: true } },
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
    assertCanWithContext(actor, 'task.view', this.contextFor(actor, task));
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
      plannedHours: Number(task.plannedHours),
      actualHours: Number(task.actualHours),
      deadline: task.deadline,
      reviewComment: task.reviewComment,
      assigneeId: task.assigneeId,
      planMonth: task.planMonth,
      roadmapStageId: task.roadmapStageId,
      roadmapItemId: task.roadmapItemId,
      roadmapStages: task.project.roadmapStages,
      lifecycleStatus: task.lifecycleStatus,
      assigneeName,
      assignee: task.assignee ? { id: task.assignee.id, name: assigneeName, email: task.assignee.email } : null,
      creatorId: task.creatorId,
      creatorName,
      creator: task.creator ? { id: task.creator.id, name: creatorName } : null,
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

  async remove(actor: AuthPayload, id: string) {
    assertCan(actor, 'task.delete');
    const task = await this.load(actor, id);
    assertCanWithContext(actor, 'task.delete', this.contextFor(actor, task));
    try {
      await this.prisma.task.delete({ where: { id: task.id } });
    } catch (error) {
      throwIfForeignKeyConflict(error, 'Задача содержит историю или связанные данные');
      throw error;
    }
    return { id: task.id };
  }

  async create(actor: AuthPayload, dto: CreateTaskDto) {
    assertCan(actor, 'task.create');
    const project = await this.prisma.project.findFirst({
      where: {
        ...projectWhere(actor, 'task.create'),
        id: resolveProjectId(dto.projectId),
        archivedAt: null,
        status: { not: 'ARCHIVED' },
      },
      select: { id: true },
    });
    if (!project) throw new NotFoundException('Проект не найден');
    if (dto.assigneeId) {
      await this.ensureMember(actor.companyId, dto.assigneeId);
    }
    const roadmapItem = dto.roadmapItemId
      ? await this.prisma.projectRoadmapItem.findFirst({
          where: { id: dto.roadmapItemId, projectId: project.id },
          select: { id: true, stageId: true },
        })
      : null;
    if (dto.roadmapItemId && !roadmapItem) {
      throw new NotFoundException('Пункт дорожной карты не найден');
    }
    const wf = await this.resolveWorkflow(actor.companyId, dto.categoryId, dto.workflowStatusId);
    const parentTaskId = await this.resolveParentTask(
      actor.companyId,
      project.id,
      dto.parentTaskId ?? dto.parentId,
    );
    const initialStatus = dto.status ?? dto.lifecycleStatus ?? TaskLifecycleStatus.PLANNED;
    this.requireAssignee(initialStatus, dto.assigneeId);
    const task = await this.prisma.task.create({
      data: {
        projectId: project.id,
        creatorId: actor.sub,
        assigneeId: dto.assigneeId || null,
        parentTaskId,
        roadmapStageId: dto.roadmapStageId || roadmapItem?.stageId || null,
        roadmapItemId: roadmapItem?.id ?? null,
        planMonth: dto.planMonth || (dto.deadline ? dto.deadline.slice(0, 7) : undefined) || null,
        categoryId: wf.categoryId ?? null,
        workflowStatusId: wf.workflowStatusId ?? null,
        title: dto.title.trim(),
        description: dto.description?.trim() || null,
        deadline: dto.deadline ? new Date(dto.deadline) : null,
        plannedHours: dto.estimatedHours ?? 0,
        isInReport: dto.isInReport ?? false,
        reportNote: dto.reportNote?.trim() || null,
        lifecycleStatus: initialStatus,
      },
    });
    await this.recordStatusHistory(task.id, actor.sub, null, initialStatus);
    if (dto.assigneeId && dto.assigneeId !== actor.sub) {
      await this.notifications.createNotification({
        companyId: actor.companyId,
        userId: dto.assigneeId,
        type: NotificationType.TASK_ASSIGNED,
        title: 'Новая задача',
        message: `Вас назначили исполнителем задачи: ${task.title}`,
        link: `/tasks/${task.id}`,
      });
    }
    return { ...this.present(task), parentId: task.parentTaskId };
  }

  async update(actor: AuthPayload, id: string, dto: UpdateTaskDto) {
    assertCan(actor, 'task.update');
    const current = await this.load(actor, id);
    const ctx = this.contextFor(actor, current);
    assertCanWithContext(actor, 'task.update', ctx);
    if (dto.assigneeId !== undefined && dto.assigneeId !== current.assigneeId) {
      assertCanWithContext(actor, 'task.assign', ctx);
    }
    if (dto.assigneeId) await this.ensureMember(actor.companyId, dto.assigneeId);
    const rawParentId = dto.parentTaskId !== undefined ? dto.parentTaskId : dto.parentId;
    const resolvedParentId =
      rawParentId !== undefined
        ? await this.resolveParentTask(actor.companyId, current.projectId, rawParentId, current.id)
        : undefined;
    const nextStatus = dto.status ?? dto.lifecycleStatus;
    const nextAssigneeId = dto.assigneeId === undefined ? current.assigneeId : dto.assigneeId;
    this.requireAssignee(nextStatus ?? current.lifecycleStatus, nextAssigneeId);
    if (nextStatus && nextStatus !== current.lifecycleStatus) {
      if (
        current.lifecycleStatus === TaskLifecycleStatus.DONE ||
        nextStatus === TaskLifecycleStatus.DONE ||
        current.lifecycleStatus === TaskLifecycleStatus.ON_REVIEW
      ) {
        this.assertCanReview(actor, current, ctx);
      }
    }
    const wf =
      dto.categoryId !== undefined || dto.workflowStatusId !== undefined
        ? await this.resolveWorkflow(
            actor.companyId,
            dto.categoryId === undefined ? current.categoryId : dto.categoryId,
            dto.workflowStatusId,
          )
        : undefined;
    const task = await this.updateWithParticipantHistory(actor.sub, current.id, {
      title: dto.title?.trim() || undefined,
      description: dto.description === undefined ? undefined : dto.description.trim() || null,
      assigneeId: dto.assigneeId === undefined ? undefined : dto.assigneeId || null,
      ...(resolvedParentId !== undefined ? { parentTaskId: resolvedParentId } : {}),
      roadmapStageId: dto.roadmapStageId === undefined ? undefined : dto.roadmapStageId || null,
      roadmapItemId: dto.roadmapItemId === undefined ? undefined : dto.roadmapItemId || null,
      planMonth: dto.planMonth === undefined ? undefined : dto.planMonth || null,
      ...(wf ? { categoryId: wf.categoryId, workflowStatusId: wf.workflowStatusId } : {}),
      ...(nextStatus && nextStatus !== current.lifecycleStatus ? { lifecycleStatus: nextStatus } : {}),
      deadline: dto.deadline === undefined ? undefined : dto.deadline ? new Date(dto.deadline) : null,
      plannedHours: dto.estimatedHours,
      actualHours: dto.spentHours === undefined ? undefined : new Prisma.Decimal(dto.spentHours),
      isInReport: dto.isInReport,
      reportNote: dto.reportNote === undefined ? undefined : dto.reportNote.trim() || null,
      reviewComment: dto.reviewComment === undefined ? undefined : dto.reviewComment.trim() || null,
    });
    if (nextStatus && nextStatus !== current.lifecycleStatus) {
      await this.recordStatusHistory(task.id, actor.sub, current.lifecycleStatus, nextStatus);
    }
    if (dto.assigneeId && dto.assigneeId !== actor.sub && dto.assigneeId !== current.assigneeId) {
      await this.notifications.createNotification({
        companyId: actor.companyId,
        userId: dto.assigneeId,
        type: NotificationType.TASK_ASSIGNED,
        title: 'Новая задача',
        message: `Вас назначили исполнителем задачи: ${task.title}`,
        link: `/tasks/${task.id}`,
      });
    }
    return this.present(task);
  }

  async comment(actor: AuthPayload, id: string, dto: CreateCommentDto) {
    assertCan(actor, 'comment.internal.write');
    const task = await this.load(actor, id);
    assertCanWithContext(actor, 'comment.internal.write', this.contextFor(actor, task));
    const urls = (dto.attachments ?? []).map((attachment) => attachment.url);
    const text = (dto.text ?? '').trim() || (urls.length ? 'Вложение' : '');
    if (!text) throw new BadRequestException('Напишите сообщение или прикрепите файл');
    const saved = await this.prisma.$transaction(async (tx) => {
      const attachments = await bindAttachments(tx, actor, 'TASK', task.id, urls);
      const row = await tx.taskComment.create({
        data: {
          taskId: task.id,
          authorId: actor.sub,
          text,
          isReportNote: dto.isInReport ?? false,
          attachments: attachments.map((file) => ({ ...file })),
        },
        include: { author: { select: { firstName: true, lastName: true } } },
      });
      if (dto.hours && dto.hours > 0) {
        await tx.taskTimeLog.create({
          data: { taskId: task.id, userId: actor.sub, hours: dto.hours, comment: text, loggedAt: new Date() },
        });
        await tx.task.update({
          where: { id: task.id },
          data: { actualHours: { increment: new Prisma.Decimal(dto.hours) } },
        });
      }
      if (dto.isInReport) {
        await tx.task.update({ where: { id: task.id }, data: { isInReport: true, reportNote: text } });
      }
      return row;
    });
    const recipient = task.assigneeId === actor.sub ? task.creatorId : task.assigneeId;
    if (recipient && recipient !== actor.sub) {
      await this.notifications.createNotification({
        companyId: actor.companyId,
        userId: recipient,
        type: NotificationType.TASK_COMMENT,
        title: 'Новый комментарий',
        message: `Комментарий к задаче «${task.title}»`,
        link: `/tasks/${task.id}`,
      });
    }
    return {
      id: saved.id,
      text: saved.text,
      isInReport: saved.isReportNote,
      attachments: normalizeAttachments(saved.attachments),
      hours: dto.hours ?? null,
      author: saved.author ? `${saved.author.firstName} ${saved.author.lastName}`.trim() : 'Сотрудник',
      createdAt: saved.createdAt,
    };
  }

  private contextFor(
    actor: AuthPayload,
    task: {
      creatorId: string | null;
      reporterId: string;
      assigneeId: string | null;
      assignees?: { userId: string }[];
      project: { members: { userId: string }[] };
    },
  ): AccessContext {
    return {
      isMember: task.project.members.some((m) => m.userId === actor.sub),
      isSetter: task.reporterId === actor.sub,
      isAssignee:
        task.assigneeId === actor.sub || (task.assignees?.some((a) => a.userId === actor.sub) ?? false),
      isAuthor: task.creatorId === actor.sub,
    };
  }

  private requireAssignee(status: TaskLifecycleStatus, assigneeId?: string | null) {
    if (status !== TaskLifecycleStatus.PLANNED && !assigneeId) {
      throw new BadRequestException('Назначьте основного исполнителя перед началом работы');
    }
  }

  private updateWithParticipantHistory(actorId: string, taskId: string, data: Prisma.TaskUncheckedUpdateInput) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('crm.task_actor_id', ${actorId}, true)`;
      return tx.task.update({ where: { id: taskId }, data });
    });
  }

  private async load(actor: AuthPayload, taskId: string): Promise<TaskRow> {
    const task = await this.prisma.task.findFirst({
      where: { ...taskViewWhere(actor), id: taskId },
      include: {
        project: { select: { companyId: true, name: true, members: { select: { userId: true } } } },
        assignees: { where: { role: { in: ['ASSIGNEE', 'COLLABORATOR'] } }, select: { userId: true, role: true } },
      },
    });
    if (!task) throw new NotFoundException('Задача не найдена');
    return task;
  }

  private async ensureMember(companyId: string, userId: string) {
    const member = await this.prisma.companyMember.findFirst({ where: { companyId, userId, isActive: true, blockedAt: null, role: { not: 'client' }, user: { blockedAt: null } } });
    if (!member) throw new NotFoundException('Сотрудник не найден');
  }

  private async resolveWorkflow(
    companyId: string,
    categoryId?: string | null,
    workflowStatusId?: string | null,
  ): Promise<{ categoryId: string | null; workflowStatusId: string | null }> {
    if (!categoryId) return { categoryId: null, workflowStatusId: null };
    const cat = await this.prisma.workflowCategory.findFirst({
      where: { id: categoryId, companyId },
      include: { statuses: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!cat) throw new NotFoundException('Бизнес-процесс не найден');
    const matched = workflowStatusId ? cat.statuses.find((s) => s.id === workflowStatusId) : undefined;
    const initial = cat.statuses.find((s) => s.isInitial) ?? cat.statuses[0];
    return {
      categoryId: cat.id,
      workflowStatusId: matched?.id ?? initial?.id ?? null,
    };
  }

  private async personName(userId: string): Promise<string> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true },
    });
    return user ? `${user.firstName} ${user.lastName}`.trim() : 'Сотрудник';
  }

  private present(task: { id: string; lifecycleStatus: TaskLifecycleStatus; assigneeId: string | null }) {
    return { id: task.id, status: task.lifecycleStatus, assigneeId: task.assigneeId };
  }

  private async resolveParentTask(
    companyId: string,
    projectId: string,
    rawParentId?: string | null,
    selfId?: string,
  ): Promise<string | null> {
    const parentId = rawParentId?.trim() || null;
    if (!parentId) return null;
    if (selfId && parentId === selfId) {
      throw new BadRequestException('Задача не может быть родителем самой себя');
    }
    const parent = await this.prisma.task.findFirst({
      where: { id: parentId, projectId, project: { companyId } },
      select: { id: true, parentTaskId: true },
    });
    if (!parent) {
      throw new BadRequestException('Родительская задача не найдена в выбранном проекте');
    }
    if (parent.parentTaskId) {
      throw new BadRequestException('Подзадача не может иметь собственные подзадачи (допустим только 1 уровень вложенности)');
    }
    if (selfId) {
      const childCount = await this.prisma.task.count({ where: { parentTaskId: selfId } });
      if (childCount > 0) {
        throw new BadRequestException('Задача с подзадачами не может стать подзадачей');
      }
    }
    return parent.id;
  }

  private async recordStatusHistory(
    taskId: string,
    changedById: string | null,
    oldStatus: TaskLifecycleStatus | null,
    newStatus: TaskLifecycleStatus,
    reason?: string | null,
  ) {
    await this.prisma.taskStatusHistory.create({
      data: {
        taskId,
        changedById,
        oldStatus,
        newStatus,
        reason: reason?.trim() || null,
      },
    });
  }
}

type TaskRow = {
  reporterId: string;
  id: string;
  title: string;
  projectId: string;
  lifecycleStatus: TaskLifecycleStatus;
  reviewComment: string | null;
  categoryId: string | null;
  creatorId: string | null;
  assigneeId: string | null;
  assignees: { userId: string }[];
  project: { companyId: string; name: string; members: { userId: string }[] };
};
