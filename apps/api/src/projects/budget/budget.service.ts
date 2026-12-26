import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { can, type Action } from '@crm/access';
import { Prisma, type ProjectExpense } from '@prisma/client';
import type { AuthPayload } from '../../auth/auth.types';
import { currentActor, lockCompany } from '../../auth/membership-policy';
import { bindAttachments } from '../../files/attachments';
import { projectWhere, taskViewWhere } from '../../object-access';
import { PrismaService } from '../../prisma/prisma.service';
import { resolveProjectId } from '../slugs';
import { MONTH, type BudgetConditionsDto, type CorrectExpenseDto, type CreateExpenseDto, type ExpenseInputDto } from './dto';

const zero = new Prisma.Decimal(0);

function monthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

function monthStart(month: string): Date {
  if (!MONTH.test(month)) throw new BadRequestException('Укажите месяц в формате ГГГГ-ММ');
  return new Date(month + '-01T00:00:00.000Z');
}

function money(value: Prisma.Decimal | null): string | null {
  return value?.toFixed(2) ?? null;
}

function expenseDto(expense: ProjectExpense) {
  return {
    id: expense.id, taskId: expense.taskId, commentId: expense.commentId, category: expense.category, source: expense.source,
    description: expense.description, amount: expense.amount.toFixed(2), incurredOn: expense.incurredOn.toISOString().slice(0, 10),
    attachment: expense.attachment, authorId: expense.authorId, createdAt: expense.createdAt, voidedAt: expense.voidedAt,
  };
}

@Injectable()
export class BudgetService {
  constructor(private readonly prisma: PrismaService) {}

  async readSummaries(actor: AuthPayload, projectIds: string[], month: string) {
    const summaries = new Map<string, Awaited<ReturnType<BudgetService['read']>>>();
    for (let index = 0; index < projectIds.length; index += 8) {
      await Promise.all(projectIds.slice(index, index + 8).map(async id => {
        summaries.set(id, await this.read(actor, id, month, undefined, true));
      }));
    }
    return summaries;
  }

  async read(actor: AuthPayload, rawId: string, rawMonth?: string, taskId?: string, summaryOnly = false) {
    const now = monthKey(new Date());
    const month = rawMonth ?? now;
    const periodMonth = monthStart(month);
    const nextMonth = new Date(periodMonth);
    nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
    return this.prisma.$transaction(async (tx) => {
      const project = await this.project(tx, actor, rawId, 'finance.hours.view');
      const task = taskId ? await this.task(tx, actor, project.id, taskId, false) : null;
      const isMember = project.members.length > 0;
      const showBudget = can(actor.role, 'finance.fee.view', { isMember });
      const showRate = can(actor.role, 'finance.rate.view', { isMember });
      const showExpenses = can(actor.role, 'finance.expense.view', { isMember });
      const canWrite = Boolean(task && !task.archivedAt && can(actor.role, 'finance.expense.write', { isMember }));
      const scope = { companyId: actor.companyId, projectId: project.id, periodMonth };
      const period = await tx.projectBudgetPeriod.findUnique({ where: { companyId_projectId_periodMonth: scope } });
      const budget = period ? period.budget : month >= now ? project.monthlyBudget : null;
      const rate = period ? period.hourlyRate : month >= now ? project.hourlyRate ?? project.client?.hourlyRate ?? null : null;
      const [groups, time] = await Promise.all([
        tx.projectExpense.groupBy({
          by: ['source', 'category'], where: { ...scope, voidedAt: null }, _sum: { amount: true },
        }),
        tx.taskTimeLog.aggregate({
          where: { task: { companyId: actor.companyId, projectId: project.id }, loggedAt: { gte: periodMonth, lt: nextMonth } },
          _sum: { hours: true },
        }),
      ]);
      const charged = groups.filter((group) => group.source === 'PROJECT_BUDGET')
        .reduce((total, group) => total.add(group._sum.amount ?? zero), zero);
      const separately = groups.filter((group) => group.source === 'CLIENT_SEPARATE')
        .reduce((total, group) => total.add(group._sum.amount ?? zero), zero);
      const hours = time._sum.hours ?? zero;
      const originalHours = budget !== null && rate?.gt(0) ? budget.div(rate) : null;
      const availableHours = budget !== null && rate?.gt(0) ? budget.minus(charged).div(rate) : null;
      const remainingHours = availableHours?.minus(hours) ?? null;
      const remainingBudget = budget !== null && rate?.gt(0) ? budget.minus(charged).minus(hours.mul(rate)) : null;
      const expenses = !summaryOnly && (showExpenses || canWrite) ? await tx.projectExpense.findMany({
        where: { ...scope, ...(taskId && { taskId }), ...(!showExpenses && { authorId: actor.sub }) },
        orderBy: [{ incurredOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      }) : [];
      const taskExpenseTotals = !summaryOnly && taskId && (showExpenses || canWrite)
        ? await tx.projectExpense.groupBy({
          by: ['source'],
          where: { companyId: actor.companyId, projectId: project.id, taskId, voidedAt: null,
            ...(!showExpenses && { authorId: actor.sub }) },
          _sum: { amount: true },
        })
        : null;
      const taskEntries = taskId && !summaryOnly && (showExpenses || canWrite) ? await tx.projectExpense.findMany({
        where: { companyId: actor.companyId, projectId: project.id, taskId, ...(!showExpenses && { authorId: actor.sub }) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }) : [];
      const history = expenses.length ? await tx.activityLog.findMany({
        where: { companyId: actor.companyId, projectId: project.id, entity: 'ProjectExpense',
          entityId: { in: expenses.map(({ id }) => id) } },
        select: { id: true, entityId: true, actorId: true, action: true, summary: true, metadata: true, createdAt: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }) : [];
      return {
        month, currency: period?.currency ?? 'RUB',
        budget: showBudget ? money(budget) : null,
        hourlyRate: showRate ? money(rate) : null,
        originalHours: money(originalHours),
        projectManualHoursLimit: money(project.monthlyHoursLimit),
        budgetExpenses: showExpenses ? money(charged) : null,
        separateExpenses: showExpenses ? money(separately) : null,
        spentHours: money(hours),
        availableHours: money(availableHours),
        remainingHours: money(remainingHours),
        remainingBudget: showBudget && showRate ? money(remainingBudget) : null,
        budgetAfterExpenses: showBudget && showExpenses && budget !== null ? money(budget.minus(charged)) : null,
        usedBudget: showRate && showExpenses && rate?.gt(0) ? money(charged.plus(hours.mul(rate))) : null,
        budgetOverrun: remainingHours?.lt(0) ?? false,
        hasBudget: budget !== null,
        hasRate: rate?.gt(0) ?? false,
        breakdown: showExpenses ? groups.map((group) => ({
          category: group.category, source: group.source, amount: money(group._sum.amount),
        })) : [],
        expenses: expenses.map(expenseDto),
        taskEntries: taskEntries.map(expenseDto),
        taskExpenses: taskExpenseTotals && {
          ownOnly: !showExpenses,
          month: Object.fromEntries((['PROJECT_BUDGET', 'CLIENT_SEPARATE'] as const).map(source => [
            source, money(expenses.filter(expense => !expense.voidedAt && expense.source === source)
              .reduce((sum, expense) => sum.add(expense.amount), zero)),
          ])),
          total: Object.fromEntries((['PROJECT_BUDGET', 'CLIENT_SEPARATE'] as const).map(source => [
            source, money(taskExpenseTotals.find(group => group.source === source)?._sum.amount ?? zero),
          ])),
        },
        history,
        canWrite: canWrite && !project.archivedAt && project.status !== 'ARCHIVED',
        canCorrect: Boolean(task && !task.archivedAt) && can(actor.role, 'finance.expense.correct', { isMember }) && !project.archivedAt && project.status !== 'ARCHIVED',
        canManage: can(actor.role, 'finance.budget.manage', { isMember }) && !project.archivedAt && project.status !== 'ARCHIVED' && month >= now,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async setConditions(actor: AuthPayload, projectId: string, dto: BudgetConditionsDto) {
    const periodMonth = monthStart(dto.month);
    return this.transact(actor, projectId, 'finance.budget.manage', async (tx, project) => {
      if (dto.month < monthKey(new Date())) throw new ConflictException('Исторический бюджетный период закрыт для редактирования');
      const key = { companyId: actor.companyId, projectId: project.id, periodMonth };
      const previous = await tx.projectBudgetPeriod.findUnique({ where: { companyId_projectId_periodMonth: key } });
      const values = { budget: dto.budget, hourlyRate: dto.hourlyRate };
      await tx.projectBudgetPeriod.upsert({
        where: { companyId_projectId_periodMonth: key }, create: { ...key, ...values }, update: values,
      });
      await tx.activityLog.create({ data: {
        companyId: actor.companyId, projectId: project.id, actorId: actor.sub, entity: 'ProjectBudgetPeriod',
        entityId: dto.month, action: 'budget.conditions.updated', summary: 'Изменены бюджетные условия',
        metadata: { previous: previous ? { budget: money(previous.budget), hourlyRate: money(previous.hourlyRate) } : null, ...values },
      }});
      return { month: dto.month, ...values };
    });
  }

  async create(actor: AuthPayload, rawId: string, dto: CreateExpenseDto) {
    return this.transact(actor, rawId, 'finance.expense.write',
      (tx, project, liveActor) => this.saveExpense(tx, liveActor, project, dto));
  }

  async createCommentExpenses(tx: Prisma.TransactionClient, actor: AuthPayload, projectId: string,
    taskId: string, commentId: string, expenses: ExpenseInputDto[],
  ) {
    const project = await this.project(tx, actor, projectId, 'finance.expense.write');
    for (const expense of expenses) {
      await this.saveExpense(tx, actor, project, { ...expense, taskId, commentId });
    }
  }

  private async saveExpense(tx: Prisma.TransactionClient, actor: AuthPayload,
    project: Awaited<ReturnType<BudgetService['project']>>, dto: CreateExpenseDto,
  ) {
    const incurredOn = new Date(dto.incurredOn + 'T00:00:00Z');
    if (!Number.isFinite(incurredOn.getTime()) || incurredOn.toISOString().slice(0, 10) !== dto.incurredOn) {
      throw new BadRequestException('Некорректная дата расхода');
    }
    const description = dto.description.trim();
    if (!description) throw new BadRequestException('Опишите расход');
    const month = monthKey(incurredOn);
    const periodMonth = monthStart(month);
    if (!dto.taskId) throw new ForbiddenException('Добавьте расход из задачи');
    await this.task(tx, actor, project.id, dto.taskId);
    if (dto.requestId) {
      const existing = await tx.projectExpense.findUnique({
        where: { companyId_authorId_requestId: { companyId: actor.companyId, authorId: actor.sub, requestId: dto.requestId } },
      });
      if (existing) {
        if (existing.projectId !== project.id || existing.taskId !== dto.taskId || existing.commentId !== (dto.commentId ?? null)) {
          throw new ConflictException('Запрос уже использован');
        }
        return expenseDto(existing);
      }
    }
    if (dto.commentId && !await tx.taskComment.findFirst({
      where: { id: dto.commentId, taskId: dto.taskId, removedAt: null }, select: { id: true },
    })) throw new NotFoundException('Комментарий не найден');
    const key = { companyId: actor.companyId, projectId: project.id, periodMonth };
    const openPeriod = month >= monthKey(new Date());
    await tx.projectBudgetPeriod.upsert({
      where: { companyId_projectId_periodMonth: key }, update: {},
      create: { ...key,
        budget: openPeriod ? project.monthlyBudget : null,
        hourlyRate: openPeriod ? project.hourlyRate ?? project.client?.hourlyRate ?? null : null },
    });
    const expense = await tx.projectExpense.create({
      data: {
        ...key, authorId: actor.sub, taskId: dto.taskId, commentId: dto.commentId, incurredOn, category: dto.category, source: dto.source,
        description, amount: dto.amount, requestId: dto.requestId,
      },
    });
    if (!dto.attachmentUrl) return expenseDto(expense);
    const [attachment] = await bindAttachments(tx, actor, 'EXPENSE', expense.id, [dto.attachmentUrl]);
    return expenseDto(await tx.projectExpense.update({
      where: { id: expense.id }, data: { attachment: { ...attachment } },
    }));
  }

  async correct(actor: AuthPayload, rawId: string, id: string, dto: CorrectExpenseDto) {
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException('Укажите причину корректировки');
    if (!dto.taskId) throw new ForbiddenException('Измените расход из задачи');
    if (dto.amount == null && !dto.source && !dto.voided && !dto.incurredOn && !dto.category &&
      dto.description === undefined && dto.attachmentUrl === undefined) throw new BadRequestException('Укажите изменение или отмену расхода');
    const incurredOn = dto.incurredOn ? new Date(dto.incurredOn + 'T00:00:00Z') : undefined;
    if (incurredOn && (!Number.isFinite(incurredOn.getTime()) || incurredOn.toISOString().slice(0, 10) !== dto.incurredOn)) {
      throw new BadRequestException('Некорректная дата расхода');
    }
    const description = dto.description?.trim();
    if (description === '') throw new BadRequestException('Опишите расход');
    return this.transact(actor, rawId, 'finance.expense.correct', async (tx, project, liveActor) => {
      const prior = await tx.projectExpense.findFirst({ where: { id, companyId: actor.companyId, projectId: project.id, taskId: dto.taskId } });
      if (!prior || !prior.taskId) throw new NotFoundException('Расход не найден');
      await this.task(tx, liveActor, project.id, prior.taskId);
      if (prior.voidedAt) throw new ConflictException('Расход уже отменён');
      const periodMonth = incurredOn ? monthStart(monthKey(incurredOn)) : undefined;
      if (periodMonth && periodMonth.getTime() !== prior.periodMonth.getTime()) {
        const key = { companyId: actor.companyId, projectId: project.id, periodMonth };
        const openPeriod = monthKey(periodMonth) >= monthKey(new Date());
        await tx.projectBudgetPeriod.upsert({ where: { companyId_projectId_periodMonth: key }, update: {}, create: {
          ...key, budget: openPeriod ? project.monthlyBudget : null,
          hourlyRate: openPeriod ? project.hourlyRate ?? project.client?.hourlyRate ?? null : null,
        } });
      }
      const existing = prior.attachment as { url?: string } | null;
      let attachment;
      if (dto.attachmentUrl === null) attachment = Prisma.DbNull;
      else if (dto.attachmentUrl && dto.attachmentUrl !== existing?.url) {
        const [file] = await bindAttachments(tx, liveActor, 'EXPENSE', id, [dto.attachmentUrl]);
        attachment = { ...file };
      }
      const updated = await tx.projectExpense.update({ where: { id }, data: dto.voided ? { voidedAt: new Date() } : {
        amount: dto.amount, source: dto.source, category: dto.category, description, incurredOn, periodMonth, attachment,
      } });
      await tx.activityLog.create({ data: {
        companyId: actor.companyId, projectId: project.id, actorId: actor.sub, taskId: prior.taskId,
        entity: 'ProjectExpense', entityId: id, action: dto.voided ? 'expense.voided' : 'expense.corrected', summary: reason,
        metadata: { previousAmount: money(prior.amount), amount: money(updated.amount), previousSource: prior.source, source: updated.source,
          previousDate: prior.incurredOn.toISOString(), date: updated.incurredOn.toISOString(), previousCategory: prior.category, category: updated.category },
      }});
      return expenseDto(updated);
    });
  }

  private async project(tx: Prisma.TransactionClient, actor: AuthPayload, id: string, action: Action) {
    const project = await tx.project.findFirst({
      where: { ...projectWhere(actor, action), id: resolveProjectId(id) },
      include: { client: { select: { hourlyRate: true } }, members: { where: { userId: actor.sub }, select: { id: true }, take: 1 } },
    });
    if (!project) throw new NotFoundException('Проект не найден');
    return project;
  }

  private async task(tx: Prisma.TransactionClient, actor: AuthPayload, projectId: string, id: string, mutable = true) {
    const task = await tx.task.findFirst({
      where: { ...taskViewWhere(actor), id, projectId, ...(mutable && { archivedAt: null }) }, select: { id: true, archivedAt: true },
    });
    if (!task) throw new NotFoundException('Задача не найдена');
    return task;
  }

  private transact<T>(
    actor: AuthPayload, projectId: string, action: Action,
    work: (tx: Prisma.TransactionClient, project: Awaited<ReturnType<BudgetService['project']>>, liveActor: AuthPayload) => Promise<T>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const liveActor = await currentActor(tx, actor);
      const project = await this.project(tx, liveActor, projectId, action);
      if (project.archivedAt || project.status === 'ARCHIVED') throw new ConflictException('Проект находится в архиве');
      return work(tx, project, liveActor);
    });
  }
}
