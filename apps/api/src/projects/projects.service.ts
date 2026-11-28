import { Injectable, NotFoundException } from '@nestjs/common';
import { can, ROLE_INFO } from '@crm/access';
import { Prisma, ProjectRole, ProjectStatus, TaskLifecycleStatus } from '@prisma/client';
import { AuthPayload } from '../auth/auth.types';
import { assertCan, assertCanWithContext, scopeFor } from '../access';
import { BillingService } from '../billing/billing.service';
import { resolveClientId } from '../clients/clients.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ApplyMonthlyPlanDto,
  CreateProjectDto,
  ProjectMemberDto,
  ProjectMetricFactDto,
  UpdateProjectDto,
  UpdateProjectMemberDto,
} from './dto';
import { projectSlug, resolveProjectId } from './slugs';

function monthDate(value?: string): Date {
  const match = value?.match(/^(\d{4})-(\d{2})$/);
  if (!match) return new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
}

function addMonths(base: Date, offset: number): Date {
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + offset, 1));
}

function money(value: Prisma.Decimal | null): number | null {
  return value == null ? null : Number(value);
}

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
  ) {}

  async list(actor: AuthPayload) {
    const role = assertCan(actor, 'project.view');
    const scope = scopeFor(actor, 'project.view');
    const rows = await this.prisma.project.findMany({
      where: {
        companyId: actor.companyId,
        ...(scope === 'member' ? { members: { some: { userId: actor.sub } } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        client: { select: { name: true } },
        members: { select: { userId: true } },
        _count: { select: { tasks: true } },
        metricPlans: { orderBy: { periodMonth: 'asc' }, take: 1 },
      },
    });
    return rows.map((row) => {
      const isMember = row.members.some((m) => m.userId === actor.sub);
      const showFee = can(role, 'finance.fee.view', { isMember });
      return {
        id: row.id,
        name: row.name,
        domain: row.domain,
        clientName: row.client?.name ?? '',
        slug: projectSlug(row.id),
        status: row.status,
        monthlyBudget: showFee ? money(row.monthlyBudget) : null,
        taskCount: row._count.tasks,
        targetTraffic: row.metricPlans[0]?.targetTraffic ?? 0,
        targetLeads: row.metricPlans[0]?.targetLeads ?? 0,
        startDate: row.startDate,
      };
    });
  }

  async get(actor: AuthPayload, id: string) {
    assertCan(actor, 'project.view');
    const project = await this.prisma.project.findFirst({
      where: { id: resolveProjectId(id), companyId: actor.companyId },
      include: {
        client: { select: { id: true, name: true, hourlyRate: true } },
        projectType: { select: { id: true, name: true } },
        tasks: {
          orderBy: { createdAt: 'asc' },
          include: {
            assignee: { select: { id: true, firstName: true, lastName: true } },
            roadmapStage: { select: { id: true, title: true } },
          },
        },
        roadmapStages: { orderBy: [{ monthIndex: 'asc' }, { sortOrder: 'asc' }] },
        monthlyPlans: { orderBy: [{ monthIndex: 'asc' }, { sortOrder: 'asc' }] },
        metricPlans: { orderBy: { periodMonth: 'asc' } },
        metricFacts: { orderBy: { periodMonth: 'asc' } },
        reports: { orderBy: { periodMonth: 'desc' }, select: { id: true, month: true, title: true, status: true, sentAt: true, sentToEmail: true, createdAt: true } },
        members: {
          include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
        },
      },
    });
    if (!project) throw new NotFoundException('Проект не найден');
    const isMember = project.members.some((m) => m.userId === actor.sub);
    const role = assertCanWithContext(actor, 'project.view', { isMember });
    const showFee = can(role, 'finance.fee.view', { isMember });
    const showCost = can(role, 'finance.cost.view', { isMember });

    const memberIds = project.members.map((m) => m.userId);
    const companyMembers = memberIds.length
      ? await this.prisma.companyMember.findMany({
          where: { companyId: actor.companyId, userId: { in: memberIds } },
          select: { userId: true, role: true, hourlyRate: true },
        })
      : [];
    const cmMap = new Map(companyMembers.map((cm) => [cm.userId, cm]));

    const memberRates = new Map<string, number>();
    for (const cm of companyMembers) {
      if (cm.hourlyRate != null) memberRates.set(cm.userId, Number(cm.hourlyRate));
    }

    const totalCost = project.tasks.reduce((sum, task) => {
      const h = Number(task.actualHours) > 0 ? Number(task.actualHours) : Number(task.plannedHours);
      const r = task.assigneeId ? (memberRates.get(task.assigneeId) ?? 1500) : 1500;
      return sum + h * r;
    }, 0);
    const budget = money(project.monthlyBudget);
    const ratePerHour = money(project.hourlyRate) ?? money(project.client?.hourlyRate ?? null);
    const costRounded = Math.round(totalCost);
    const margin = budget != null ? budget - costRounded : null;
    const marginPct = budget && margin != null ? Math.round((margin / budget) * 100) : null;

    const plan = project.metricPlans[0] ?? null;
    const spentHoursTotal = project.tasks.reduce((sum, t) => sum + Number(t.actualHours), 0);
    const plannedHoursTotal = project.tasks.reduce((sum, t) => sum + Number(t.plannedHours), 0);

    return {
      id: project.id,
      slug: projectSlug(project.id),
      name: project.name,
      domain: project.domain,
      status: project.status,
      startDate: project.startDate,
      roadmapTemplateId: project.roadmapTemplateId,
      budgetMonthly: showFee ? budget : null,
      monthlyBudget: showFee ? budget : null,
      ratePerHour: showFee ? ratePerHour : null,
      hoursLimit: money(project.monthlyHoursLimit),
      monthlyHoursLimit: money(project.monthlyHoursLimit),
      spentHoursTotal,
      plannedHoursTotal,
      finances: showFee
        ? {
            budgetMonthly: budget,
            ratePerHour,
            cost: showCost ? costRounded : null,
            margin: showCost ? margin : null,
            marginPct: showCost ? marginPct : null,
          }
        : null,
      targetKpis: project.targetKpis,
      pmId: project.members.find((member) => member.projectRole === ProjectRole.PM)?.userId ?? null,
      seoId: project.members.find((member) => member.projectRole === ProjectRole.SEO_LEAD)?.userId ?? null,
      client: project.client ? { id: project.client.id, name: project.client.name } : null,
      projectType: project.projectType,
      members: project.members.map((m) => {
        const cm = cmMap.get(m.userId);
        const fullName = `${m.user.firstName} ${m.user.lastName}`.trim();
        const initials = `${m.user.firstName?.[0] ?? ''}${m.user.lastName?.[0] ?? ''}`.toUpperCase() || '?';
        return {
          userId: m.userId,
          name: fullName,
          initials,
          email: m.user.email,
          companyRole: cm?.role ?? null,
          projectRole: m.projectRole,
          hourlyRate: showCost && cm?.hourlyRate != null ? Number(cm.hourlyRate) : null,
        };
      }),
      roadmapStages: project.roadmapStages.map((stage) => ({
        id: stage.id,
        title: stage.title,
        monthIndex: stage.monthIndex,
        periodMonth: stage.periodMonth,
        items: stage.items,
      })),
      monthlyPlans: project.monthlyPlans.map((mp) => ({
        id: mp.id,
        name: mp.name,
        description: mp.description,
        monthIndex: mp.monthIndex,
        periodMonth: mp.periodMonth,
        items: mp.items,
      })),
      tasks: project.tasks.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.lifecycleStatus,
        plannedHours: Number(task.plannedHours),
        actualHours: Number(task.actualHours),
        deadline: task.deadline,
        roadmapStageId: task.roadmapStageId,
        roadmapStageTitle: task.roadmapStage?.title ?? null,
        monthlyPlanId: task.monthlyPlanId,
        assigneeId: task.assigneeId,
        assigneeName: task.assignee ? `${task.assignee.firstName} ${task.assignee.lastName}`.trim() : null,
        assigneeInitials: task.assignee
          ? `${task.assignee.firstName?.[0] ?? ''}${task.assignee.lastName?.[0] ?? ''}`.toUpperCase()
          : null,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
      })),
      reports: project.reports,
      metricPlans: project.metricPlans.map((mp) => ({
        periodMonth: mp.periodMonth,
        targetTraffic: mp.targetTraffic,
        targetLeads: mp.targetLeads,
        targetTop10: Number(mp.targetTop10),
        plannedHours: Number(mp.plannedHours),
      })),
      metricFacts: project.metricFacts.map((mf) => ({
        periodMonth: mf.periodMonth,
        factTraffic: mf.factTraffic,
        factLeads: mf.factLeads,
        factTop10: Number(mf.factTop10),
        spentHours: Number(mf.spentHours),
      })),
      plan: plan
        ? {
            periodMonth: plan.periodMonth,
            targetTraffic: plan.targetTraffic,
            targetLeads: plan.targetLeads,
          }
        : null,
    };
  }

  async create(actor: AuthPayload, dto: CreateProjectDto) {
    const role = assertCan(actor, 'project.create');
    await this.billing.assertProjectCapacity(actor.companyId);
    const start = monthDate(dto.startMonth);
    const created = await this.prisma.$transaction(async (tx) => {
      const client = dto.clientId ? await this.ownedClient(tx, actor.companyId, dto.clientId) : null;
      const resolvedRoadmap = dto.roadmapTemplateId
        ? await this.ownedRoadmap(tx, actor.companyId, dto.roadmapTemplateId)
        : null;
      const projectTypeId = dto.projectTypeId
        ? await this.ownedType(tx, actor.companyId, dto.projectTypeId)
        : resolvedRoadmap?.projectTypeId ?? null;

      const project = await tx.project.create({
        data: {
          companyId: actor.companyId,
          name: dto.name.trim(),
          domain: (dto.siteUrl ?? dto.domain)?.trim() || null,
          clientId: client?.id ?? null,
          projectTypeId,
          roadmapTemplateId: resolvedRoadmap?.id ?? null,
          status: dto.status ?? ProjectStatus.ACTIVE,
          startDate: start,
          monthlyBudget: dto.budgetMonthly ?? null,
          hourlyRate: dto.ratePerHour ?? client?.hourlyRate ?? null,
          monthlyHoursLimit: dto.hoursLimit ?? null,
          targetKpis: dto.kpis ?? [],
        },
      });

      const taskCount = resolvedRoadmap
        ? await this.copyRoadmapAndSpawnTasks(tx, actor, project.id, start, resolvedRoadmap)
        : 0;

      const monthlyPlanCount = projectTypeId
        ? await this.copyMonthlyPlans(tx, actor.companyId, project.id, start, projectTypeId)
        : 0;

      await tx.projectMetricPlan.create({
        data: {
          projectId: project.id,
          periodMonth: start,
          targetTraffic: dto.targetTraffic ?? 0,
          targetLeads: dto.targetLeads ?? 0,
        },
      });
      await this.setMember(tx, actor.companyId, project.id, dto.pmId, ProjectRole.PM);
      await this.setMember(tx, actor.companyId, project.id, dto.seoId, ProjectRole.SEO_LEAD);

      const authorRelation = ROLE_INFO[role].projectRelation;
      if (authorRelation) {
        const alreadyMember = await tx.projectMember.findUnique({
          where: { projectId_userId: { projectId: project.id, userId: actor.sub } },
        });
        if (!alreadyMember) {
          const mappedRole =
            authorRelation === 'seo_lead'
              ? ProjectRole.SEO_LEAD
              : authorRelation === 'account_manager'
                ? ProjectRole.PM
                : ProjectRole.EXECUTOR;
          await tx.projectMember.create({
            data: { projectId: project.id, userId: actor.sub, projectRole: mappedRole },
          });
        }
      }

      await tx.activityLog.create({
        data: {
          companyId: actor.companyId,
          projectId: project.id,
          actorId: actor.sub,
          action: 'project.create',
          entity: 'Project',
          entityId: project.id,
          summary: `Создан проект «${project.name}»`,
          metadata: { taskCount, monthlyPlanCount, startMonth: start.toISOString().slice(0, 7) },
        },
      });

      return { id: project.id, name: project.name, domain: project.domain, taskCount, monthlyPlanCount };
    });
    return { ...created, slug: projectSlug(created.id) };
  }

  async update(actor: AuthPayload, id: string, dto: UpdateProjectDto) {
    assertCan(actor, 'project.update');
    const current = await this.prisma.project.findFirst({
      where: { id: resolveProjectId(id), companyId: actor.companyId },
      include: { members: { select: { userId: true } } },
    });
    if (!current) throw new NotFoundException('Проект не найден');
    assertCanWithContext(actor, 'project.update', {
      isMember: current.members.some((m) => m.userId === actor.sub),
    });
    const start = dto.startMonth ? monthDate(dto.startMonth) : current.startDate;
    const updated = await this.prisma.$transaction(async (tx) => {
      const client = dto.clientId ? await this.ownedClient(tx, actor.companyId, dto.clientId) : null;
      const clientId = client?.id ?? current.clientId;
      const projectTypeId = dto.projectTypeId
        ? await this.ownedType(tx, actor.companyId, dto.projectTypeId)
        : current.projectTypeId;
      const project = await tx.project.update({
        where: { id: current.id },
        data: {
          name: dto.name.trim(),
          domain: (dto.siteUrl ?? dto.domain)?.trim() || null,
          clientId,
          projectTypeId,
          ...(dto.status ? { status: dto.status } : {}),
          startDate: start,
          monthlyBudget: dto.budgetMonthly === undefined ? current.monthlyBudget : dto.budgetMonthly,
          hourlyRate: dto.ratePerHour === undefined ? current.hourlyRate : dto.ratePerHour,
          monthlyHoursLimit: dto.hoursLimit === undefined ? current.monthlyHoursLimit : dto.hoursLimit,
          targetKpis: dto.kpis ?? current.targetKpis ?? [],
        },
      });
      await this.setMember(tx, actor.companyId, project.id, dto.pmId, ProjectRole.PM);
      await this.setMember(tx, actor.companyId, project.id, dto.seoId, ProjectRole.SEO_LEAD);
      if (start) {
        await tx.projectMetricPlan.upsert({
          where: { projectId_periodMonth: { projectId: project.id, periodMonth: start } },
          update: { targetTraffic: dto.targetTraffic ?? 0, targetLeads: dto.targetLeads ?? 0 },
          create: {
            projectId: project.id,
            periodMonth: start,
            targetTraffic: dto.targetTraffic ?? 0,
            targetLeads: dto.targetLeads ?? 0,
          },
        });
      }
      return project;
    });
    return { id: updated.id, name: updated.name, domain: updated.domain, slug: projectSlug(updated.id) };
  }

  private async setMember(
    tx: Prisma.TransactionClient,
    companyId: string,
    projectId: string,
    userId: string | undefined,
    role: ProjectRole,
  ) {
    if (!userId) return;
    const member = await tx.companyMember.findFirst({
      where: { companyId, userId, isActive: true },
      select: { userId: true },
    });
    if (!member) throw new NotFoundException('Сотрудник не найден');
    await tx.projectMember.deleteMany({ where: { projectId, projectRole: role, NOT: { userId } } });
    await tx.projectMember.upsert({
      where: { projectId_userId: { projectId, userId } },
      create: { projectId, userId, projectRole: role },
      update: { projectRole: role },
    });
  }

  private async ownedProject(actor: AuthPayload, id: string, action: Parameters<typeof assertCanWithContext>[1]) {
    const project = await this.prisma.project.findFirst({
      where: { id: resolveProjectId(id), companyId: actor.companyId },
      include: { members: { select: { userId: true } } },
    });
    if (!project) throw new NotFoundException('Проект не найден');
    assertCanWithContext(actor, action, {
      isMember: project.members.some((m) => m.userId === actor.sub),
    });
    return project;
  }

  async archive(actor: AuthPayload, id: string) {
    const project = await this.ownedProject(actor, id, 'project.archive');
    await this.prisma.project.update({
      where: { id: project.id },
      data: { status: ProjectStatus.ARCHIVED },
    });
    return { id: project.id, status: ProjectStatus.ARCHIVED };
  }

  async remove(actor: AuthPayload, id: string) {
    const project = await this.ownedProject(actor, id, 'project.delete');
    await this.prisma.project.delete({ where: { id: project.id } });
    return { id: project.id };
  }

  async addMember(actor: AuthPayload, id: string, dto: ProjectMemberDto) {
    const project = await this.ownedProject(actor, id, 'project.assign_team');
    const cm = await this.prisma.companyMember.findFirst({
      where: { companyId: actor.companyId, userId: dto.userId, isActive: true },
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
    });
    if (!cm) throw new NotFoundException('Сотрудник не найден');
    const saved = await this.prisma.projectMember.upsert({
      where: { projectId_userId: { projectId: project.id, userId: dto.userId } },
      create: { projectId: project.id, userId: dto.userId, projectRole: dto.projectRole },
      update: { projectRole: dto.projectRole },
    });
    return {
      userId: cm.user.id,
      name: `${cm.user.firstName} ${cm.user.lastName}`.trim(),
      initials: `${cm.user.firstName?.[0] ?? ''}${cm.user.lastName?.[0] ?? ''}`.toUpperCase() || '?',
      email: cm.user.email,
      companyRole: cm.role,
      projectRole: saved.projectRole,
    };
  }

  async updateMemberRole(actor: AuthPayload, id: string, userId: string, dto: UpdateProjectMemberDto) {
    const project = await this.ownedProject(actor, id, 'project.assign_team');
    const existing = await this.prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId: project.id, userId } },
    });
    if (!existing) throw new NotFoundException('Участник не найден в проекте');
    const updated = await this.prisma.projectMember.update({
      where: { projectId_userId: { projectId: project.id, userId } },
      data: { projectRole: dto.projectRole },
    });
    return { userId: updated.userId, projectRole: updated.projectRole };
  }

  async removeMember(actor: AuthPayload, id: string, userId: string) {
    const project = await this.ownedProject(actor, id, 'project.assign_team');
    await this.prisma.projectMember.deleteMany({ where: { projectId: project.id, userId } });
    return { userId };
  }

  async upsertFact(actor: AuthPayload, id: string, dto: ProjectMetricFactDto) {
    const project = await this.ownedProject(actor, id, 'project.update');
    const periodMonth = monthDate(dto.month);
    const saved = await this.prisma.projectMetricFact.upsert({
      where: { projectId_periodMonth: { projectId: project.id, periodMonth } },
      update: {
        factTraffic: dto.factTraffic,
        factLeads: dto.factLeads,
        factTop10: dto.factTop10,
        isManualInput: true,
      },
      create: {
        projectId: project.id,
        periodMonth,
        factTraffic: dto.factTraffic,
        factLeads: dto.factLeads,
        factTop10: dto.factTop10,
        isManualInput: true,
      },
    });
    return {
      periodMonth: saved.periodMonth,
      factTraffic: saved.factTraffic,
      factLeads: saved.factLeads,
      factTop10: Number(saved.factTop10),
    };
  }

  async applyMonthlyPlan(actor: AuthPayload, id: string, dto: ApplyMonthlyPlanDto) {
    const project = await this.ownedProject(actor, id, 'project.update');
    const targetMonth = monthDate(dto.month);
    const monthlyPlan = dto.monthlyPlanId
      ? await this.prisma.projectMonthlyPlan.findFirst({ where: { id: dto.monthlyPlanId, projectId: project.id } })
      : await this.prisma.projectMonthlyPlan.findFirst({
          where: { projectId: project.id, periodMonth: targetMonth },
        });
    const stages = await this.prisma.projectRoadmapStage.findMany({
      where: { projectId: project.id, periodMonth: targetMonth },
      orderBy: { sortOrder: 'asc' },
    });
    const createdTasks: string[] = [];
    if (monthlyPlan && Array.isArray(monthlyPlan.items)) {
      for (const raw of monthlyPlan.items as Array<{ title?: string; hours?: number }>) {
        if (!raw?.title) continue;
        const t = await this.prisma.task.create({
          data: {
            projectId: project.id,
            monthlyPlanId: monthlyPlan.id,
            creatorId: actor.sub,
            title: raw.title,
            plannedHours: raw.hours ?? 0,
            deadline: addMonths(targetMonth, 1),
            lifecycleStatus: TaskLifecycleStatus.PLANNED,
            isInReport: true,
          },
        });
        createdTasks.push(t.id);
      }
    } else {
      for (const stage of stages) {
        const items = Array.isArray(stage.items) ? (stage.items as Array<{ title?: string; hours?: number }>) : [];
        for (const raw of items) {
          if (!raw?.title) continue;
          const t = await this.prisma.task.create({
            data: {
              projectId: project.id,
              roadmapStageId: stage.id,
              creatorId: actor.sub,
              title: raw.title,
              description: stage.title,
              plannedHours: raw.hours ?? 0,
              deadline: addMonths(targetMonth, 1),
              lifecycleStatus: TaskLifecycleStatus.PLANNED,
              isInReport: true,
            },
          });
          createdTasks.push(t.id);
        }
      }
    }
    return { createdCount: createdTasks.length };
  }

  private async ownedClient(tx: Prisma.TransactionClient, companyId: string, clientId: string) {
    const client = await tx.client.findFirst({
      where: { id: resolveClientId(clientId), companyId },
      select: { id: true, hourlyRate: true },
    });
    if (!client) throw new NotFoundException('Клиент не найден');
    return client;
  }

  private async ownedType(tx: Prisma.TransactionClient, companyId: string, typeId: string) {
    const type = await tx.projectType.findFirst({ where: { id: typeId, companyId }, select: { id: true } });
    if (!type) throw new NotFoundException('Тип проекта не найден');
    return type.id;
  }

  private async ownedRoadmap(tx: Prisma.TransactionClient, companyId: string, templateId: string) {
    const template = await tx.roadmapTemplate.findFirst({
      where: { id: templateId, projectType: { companyId } },
      include: { stages: { orderBy: [{ monthIndex: 'asc' }, { sortOrder: 'asc' }], include: { tasks: { orderBy: { sortOrder: 'asc' } } } } },
    });
    if (!template) throw new NotFoundException('Дорожная карта не найдена');
    return template;
  }

  /** Копирует этапы дорожной карты в ProjectRoadmapStage с привязкой к startDate и разворачивает задачи 1-го месяца. */
  private async copyRoadmapAndSpawnTasks(
    tx: Prisma.TransactionClient,
    actor: AuthPayload,
    projectId: string,
    start: Date,
    template: Awaited<ReturnType<ProjectsService['ownedRoadmap']>>,
  ) {
    if (!template.stages.length) return 0;
    const firstMonth = Math.min(...template.stages.map((stage) => stage.monthIndex));
    let count = 0;
    for (const stage of template.stages) {
      const periodMonth = addMonths(start, Math.max(0, stage.monthIndex - 1));
      const items = stage.tasks.map((work) => ({
        roadmapTaskTemplateId: work.id,
        title: work.title,
        hours: Number(work.defaultHours),
        role: work.assigneeRole ?? 'seo',
      }));
      const createdStage = await tx.projectRoadmapStage.create({
        data: {
          projectId,
          roadmapTemplateId: template.id,
          stageTemplateId: stage.id,
          title: stage.title,
          monthIndex: stage.monthIndex,
          periodMonth,
          sortOrder: stage.sortOrder,
          items,
        },
      });
      if (stage.monthIndex === firstMonth) {
        for (const work of stage.tasks) {
          await tx.task.create({
            data: {
              projectId,
              roadmapStageId: createdStage.id,
              creatorId: actor.sub,
              title: work.title,
              description: stage.title,
              plannedHours: work.defaultHours,
              lifecycleStatus: TaskLifecycleStatus.PLANNED,
              isInReport: true,
            },
          });
          count += 1;
        }
      }
    }
    return count;
  }

  /** Копирует все месячные планы типа проекта в ProjectMonthlyPlan с привязкой к дате старта. */
  private async copyMonthlyPlans(
    tx: Prisma.TransactionClient,
    companyId: string,
    projectId: string,
    start: Date,
    projectTypeId: string,
  ) {
    const templates = await tx.monthlyPlanTemplate.findMany({
      where: { projectTypeId, projectType: { companyId } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { tasks: { orderBy: { sortOrder: 'asc' } } },
    });
    let count = 0;
    for (let idx = 0; idx < templates.length; idx++) {
      const plan = templates[idx]!;
      const monthIndex = idx + 1;
      const periodMonth = addMonths(start, monthIndex - 1);
      const items = plan.tasks.map((item) => ({
        roadmapTaskTemplateId: item.roadmapTaskTemplateId,
        title: item.title,
        hours: Number(item.defaultHours),
        role: item.assigneeRole ?? 'seo',
      }));
      await tx.projectMonthlyPlan.create({
        data: {
          projectId,
          monthlyPlanTemplateId: plan.id,
          name: plan.name,
          description: plan.description,
          monthIndex,
          periodMonth,
          sortOrder: plan.sortOrder,
          items,
        },
      });
      count += 1;
    }
    return count;
  }
}
