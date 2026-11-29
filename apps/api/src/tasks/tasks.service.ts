import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { type AccessContext } from '@crm/access';
import { NotificationType, Prisma, TaskLifecycleStatus } from '@prisma/client';
import { AuthPayload } from '../auth/auth.types';
import { assertCan, assertCanWithContext, scopeFor } from '../access';
import { normalizeAttachments, normalizeAttachmentsInput } from '../files/attachments';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { resolveProjectId } from '../projects/slugs';
import { CreateCommentDto, CreateTaskDto, UpdateTaskDto } from './dto';

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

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
    if (task.lifecycleStatus === TaskLifecycleStatus.DONE) {
      throw new BadRequestException('Завершённую задачу нельзя сдать повторно');
    }
    if (task.lifecycleStatus === TaskLifecycleStatus.ON_REVIEW) {
      throw new BadRequestException('Задача уже на проверке');
    }
    const updated = await this.prisma.task.update({
      where: { id: task.id },
      data: { lifecycleStatus: TaskLifecycleStatus.ON_REVIEW },
    });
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
      data: { lifecycleStatus: TaskLifecycleStatus.DONE },
    });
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
    const updated = await this.prisma.task.update({
      where: { id: task.id },
      data: { assigneeId },
    });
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

  async list(actor: AuthPayload, filter?: { projectId?: string; planMonth?: string }) {
    assertCan(actor, 'task.view');
    const scope = scopeFor(actor, 'task.view');
    const baseWhere: Prisma.TaskWhereInput =
      scope === 'assigned'
        ? {
            project: { companyId: actor.companyId },
            OR: [{ assigneeId: actor.sub }, { assignees: { some: { userId: actor.sub } } }],
          }
        : scope === 'member'
          ? { project: { companyId: actor.companyId, members: { some: { userId: actor.sub } } } }
          : { project: { companyId: actor.companyId } };

    const where: Prisma.TaskWhereInput = {
      ...baseWhere,
      ...(filter?.projectId ? { projectId: resolveProjectId(filter.projectId) } : {}),
      ...(filter?.planMonth ? { planMonth: filter.planMonth } : {}),
    };

    const rows = await this.prisma.task.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 500,
      include: {
        project: { select: { id: true, name: true } },
        assignee: { select: { id: true, firstName: true, lastName: true } },
        category: { select: { id: true, name: true, color: true } },
        workflowStatus: { select: { id: true, name: true, sortOrder: true } },
      },
    });
    return rows.map((row) => ({
      ...this.present(row),
      title: row.title,
      projectId: row.project.id,
      projectName: row.project.name,
      creatorId: row.creatorId,
      categoryId: row.categoryId,
      categoryName: row.category?.name ?? null,
      categoryColor: row.category?.color ?? null,
      workflowStatusId: row.workflowStatusId,
      workflowStatusName: row.workflowStatus?.name ?? null,
      workflowStatusOrder: row.workflowStatus?.sortOrder ?? null,
      assigneeName: row.assignee ? `${row.assignee.firstName} ${row.assignee.lastName}`.trim() : '',
      deadline: row.deadline,
      planMonth: row.planMonth,
      roadmapStageId: row.roadmapStageId,
      roadmapItemId: row.roadmapItemId,
      isInReport: row.isInReport,
      plannedHours: Number(row.plannedHours),
    }));
  }

  async get(actor: AuthPayload, id: string) {
    assertCan(actor, 'task.view');
    const task = await this.prisma.task.findFirst({
      where: { id, project: { companyId: actor.companyId } },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            companyId: true,
            members: { select: { userId: true } },
            roadmapStages: { orderBy: [{ monthIndex: 'asc' }, { sortOrder: 'asc' }], select: { id: true, title: true } },
          },
        },
        assignee: { select: { id: true, firstName: true, lastName: true } },
        assignees: { select: { userId: true } },
        category: { select: { id: true, name: true, color: true } },
        workflowStatus: { select: { id: true, name: true, sortOrder: true } },
        creator: { select: { id: true, firstName: true, lastName: true } },
        comments: { orderBy: { createdAt: 'asc' }, include: { author: { select: { firstName: true, lastName: true } } } },
      },
    });
    if (!task) throw new NotFoundException('Задача не найдена');
    assertCanWithContext(actor, 'task.view', this.contextFor(actor, task));
    return {
      ...this.present(task),
      title: task.title,
      description: task.description,
      projectId: task.project.id,
      projectName: task.project.name,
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
      assigneeName: task.assignee ? `${task.assignee.firstName} ${task.assignee.lastName}`.trim() : '',
      creatorName: task.creator ? `${task.creator.firstName} ${task.creator.lastName}`.trim() : '',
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
    await this.prisma.task.delete({ where: { id: task.id } });
    return { id: task.id };
  }

  async create(actor: AuthPayload, dto: CreateTaskDto) {
    assertCan(actor, 'task.create');
    const project = await this.prisma.project.findFirst({
      where: { id: resolveProjectId(dto.projectId), companyId: actor.companyId },
      select: { id: true, members: { select: { userId: true } } },
    });
    if (!project) throw new NotFoundException('Проект не найден');
    assertCanWithContext(actor, 'task.create', {
      isMember: project.members.some((m) => m.userId === actor.sub),
    });
    if (dto.assigneeId) await this.ensureMember(actor.companyId, dto.assigneeId);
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
    const task = await this.prisma.task.create({
      data: {
        projectId: project.id,
        creatorId: actor.sub,
        assigneeId: dto.assigneeId || null,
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
        lifecycleStatus: TaskLifecycleStatus.PLANNED,
      },
    });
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
    return this.present(task);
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
    const wf =
      dto.categoryId !== undefined || dto.workflowStatusId !== undefined
        ? await this.resolveWorkflow(
            actor.companyId,
            dto.categoryId === undefined ? current.categoryId : dto.categoryId,
            dto.workflowStatusId,
          )
        : undefined;
    const task = await this.prisma.task.update({
      where: { id: current.id },
      data: {
        title: dto.title?.trim() || undefined,
        description: dto.description === undefined ? undefined : dto.description.trim() || null,
        assigneeId: dto.assigneeId === undefined ? undefined : dto.assigneeId || null,
        roadmapStageId: dto.roadmapStageId === undefined ? undefined : dto.roadmapStageId || null,
        roadmapItemId: dto.roadmapItemId === undefined ? undefined : dto.roadmapItemId || null,
        planMonth: dto.planMonth === undefined ? undefined : dto.planMonth || null,
        ...(wf ? { categoryId: wf.categoryId, workflowStatusId: wf.workflowStatusId } : {}),
        deadline: dto.deadline === undefined ? undefined : dto.deadline ? new Date(dto.deadline) : null,
        plannedHours: dto.estimatedHours,
        actualHours: dto.spentHours === undefined ? undefined : new Prisma.Decimal(dto.spentHours),
        isInReport: dto.isInReport,
        reportNote: dto.reportNote === undefined ? undefined : dto.reportNote.trim() || null,
        reviewComment: dto.reviewComment === undefined ? undefined : dto.reviewComment.trim() || null,
      },
    });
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
    const attachments = normalizeAttachmentsInput(dto.attachments);
    const text = (dto.text ?? '').trim() || (attachments.length ? 'Вложение' : '');
    if (!text) throw new BadRequestException('Напишите сообщение или прикрепите файл');
    const saved = await this.prisma.$transaction(async (tx) => {
      const row = await tx.taskComment.create({
        data: {
          taskId: task.id,
          authorId: actor.sub,
          text,
          isReportNote: dto.isInReport ?? false,
          attachments: attachments as unknown as Prisma.InputJsonValue,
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
      assigneeId: string | null;
      assignees?: { userId: string }[];
      project: { members: { userId: string }[] };
    },
  ): AccessContext {
    return {
      isMember: task.project.members.some((m) => m.userId === actor.sub),
      isSetter: task.creatorId === actor.sub,
      isAssignee:
        task.assigneeId === actor.sub || (task.assignees?.some((a) => a.userId === actor.sub) ?? false),
      isAuthor: task.creatorId === actor.sub,
    };
  }

  private async load(actor: AuthPayload, taskId: string): Promise<TaskRow> {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, project: { companyId: actor.companyId } },
      include: {
        project: { select: { companyId: true, name: true, members: { select: { userId: true } } } },
        assignees: { select: { userId: true } },
      },
    });
    if (!task) throw new NotFoundException('Задача не найдена');
    return task;
  }

  private async ensureMember(companyId: string, userId: string) {
    const member = await this.prisma.companyMember.findFirst({ where: { companyId, userId, isActive: true } });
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
}

type TaskRow = {
  id: string;
  title: string;
  lifecycleStatus: TaskLifecycleStatus;
  categoryId: string | null;
  creatorId: string | null;
  assigneeId: string | null;
  assignees: { userId: string }[];
  project: { companyId: string; name: string; members: { userId: string }[] };
};
