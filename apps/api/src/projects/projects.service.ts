import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { can, canGrantRole, ROLE_INFO } from '@crm/access';
import { Prisma, ProjectRole, ProjectStatus, TaskLifecycleStatus } from '@prisma/client';
import { AuthPayload } from '../auth/auth.types';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { assertCan, assertCanWithContext, scopeFor } from '../access';
import { calendarMonth, metricMonth, percentage } from '../analytics/metrics';
import { BillingService, countsAsStaff } from '../billing/billing.service';
import { resolveClientId } from '../clients/clients.service';
import { personFullName } from '../common/helpers';
import { NotificationsService } from '../notifications/notifications.service';
import { projectWhere, reportWhere, taskViewWhere } from '../object-access';
import { PrismaService } from '../prisma/prisma.service';
import {
  AddRoadmapItemDto,
  ApplyMonthlyPlanDto,
  AttachPlanTaskDto,
  CreateWorkingRoadmapDto,
  RoadmapWorkflowDto,
  WorkingRoadmapItemDto,
  WorkingRoadmapStageDto,
  CreateProjectDto,
  LoadPlanTemplateDto,
  ProjectMemberDto,
  ProjectMetricFactDto,
  ScheduleRoadmapItemDto,
  UpdateProjectDto,
  UpdateProjectMemberDto,
  UpsertMetricFactsDto,
  UpsertMetricPlansDto,
} from './dto';
import { projectSlug, resolveProjectId } from './slugs';
import { responsibleMember } from './team';
import { BudgetService } from './budget/budget.service';
import { firstTaskCompletion, taskMonthOrigin, taskMonthlyCounts, taskPeriod } from '../tasks/task-period';

function monthDate(value?: string): Date {
  return new Date(metricMonth(value) + '-01T00:00:00.000Z');
}

function monthEndDate(value: string): Date {
  const last = monthDate(value);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  return last;
}

function toPlanMonth(date: Date | null | undefined): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 7);
}

function addMonths(base: Date, offset: number): Date {
  const month = monthDate(calendarMonth(base));
  month.setUTCMonth(month.getUTCMonth() + offset);
  return month;
}

function money(value: Prisma.Decimal | null): number | null {
  return value == null ? null : Number(value);
}

type PlanWork = {
  key: string;
  title: string;
  hours: number;
  description?: string;
  role?: string | null;
  roadmapItemId?: string | null;
  roadmapTaskTemplateId?: string | null;
};

const projectRoleNames: Record<ProjectRole, string> = {
  PM: 'Менеджер проекта',
  SEO_LEAD: 'Руководитель SEO',
  EXECUTOR: 'SEO-специалист',
  GUEST: 'Гость',
};

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
    private readonly budget: BudgetService,
    private readonly notifications: NotificationsService,
  ) {}

  async list(actor: AuthPayload, rawKpiMonth?: string, scopeParam?: string) {
    const role = assertCan(actor, 'project.view');
    const accessScope = scopeFor(actor, 'project.view');
    const allProjects = scopeParam === 'all' && countsAsStaff(role);
    const onlyMine = scopeParam === 'my' || scopeParam === 'mine';
    const kpiMonth = metricMonth(rawKpiMonth);
    const period = taskPeriod(kpiMonth, actor);

    const rows = await this.prisma.project.findMany({
      where: {
        ...(allProjects
          ? { companyId: actor.companyId, trashedAt: null }
          : projectWhere(actor, 'project.view', onlyMine)),
        archivedAt: null,
        status: { not: ProjectStatus.ARCHIVED },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        client: { select: { name: true } },
        members: { select: { userId: true } },
        _count: { select: { tasks: { where: taskViewWhere(actor) } } },
        monthlyMetrics: { where: { month: kpiMonth }, take: 1 },
        tasks: {
          where: { ...taskViewWhere(actor), AND: [period.visible] },
          select: { monthlyPlanId: true, planMonth: true, statusHistory: firstTaskCompletion },
        },
      },
    });
    const mayOpen = (row: (typeof rows)[number]) =>
      accessScope === 'workspace' ||
      row.members.some((m) => m.userId === actor.sub);
    const summaries = await this.budget.readSummaries(
      actor,
      rows.filter(mayOpen).map((row) => row.id),
      kpiMonth,
    );
    return rows.map((row) => {
      const base = {
        id: row.id,
        name: row.name,
        domain: row.domain,
        slug: projectSlug(row.id),
        status: row.status,
        kpiMonth,
      };
      if (!mayOpen(row))
        return {
          ...base,
          canOpen: false,
          clientName: '',
          monthlyBudget: null,
          taskCount: null,
          targetTraffic: null,
          targetLeads: null,
          startDate: null,
          metrics: null,
        };
      const isMember = row.members.some((m) => m.userId === actor.sub);
      const showFee = can(role, 'finance.fee.view', { isMember });
      const mm = row.monthlyMetrics[0] ?? null;
      const { done: worksDone, total: worksTotal, planned: worksPlanned } = taskMonthlyCounts(row.tasks, kpiMonth);
      const summary = summaries.get(row.id)!;
      const spentHours = Number(summary.spentHours);
      const limit = summary.availableHours ?? summary.projectManualHoursLimit;
      const hoursLimit = limit === null ? null : Number(limit);

      return {
        ...base,
        canOpen: true,
        clientName: row.client?.name ?? '',
        monthlyBudget: showFee ? money(row.monthlyBudget) : null,
        taskCount: row._count.tasks,
        targetTraffic: mm?.plannedTraffic ?? null,
        targetLeads: mm?.plannedLeads ?? null,
        startDate: row.startDate,
        metrics: {
          traffic: { actual: mm?.actualTraffic ?? null, plan: mm?.plannedTraffic ?? null },
          leads: { actual: mm?.actualLeads ?? null, plan: mm?.plannedLeads ?? null },
          top10: { actual: mm?.actualTop10 ?? null, plan: mm?.plannedTop10 ?? null },
          works: { done: worksDone, total: worksTotal, planned: worksPlanned },
          hours: { spent: spentHours, limit: hoursLimit },
        },
      };
    });
  }

  async getAnalyticsOverview(
    actor: AuthPayload,
    params: { kpiMonth?: string; fromMonth?: string; toMonth?: string; scope?: string },
  ) {
    const accessScope = scopeFor(actor, 'metrics.view');
    const onlyMine = accessScope === 'member' || params.scope === 'my' || params.scope === 'mine';
    const kpiMonth = metricMonth(params.kpiMonth);
    const period = taskPeriod(kpiMonth, actor);
    const fromMonth = params.fromMonth && metricMonth(params.fromMonth);
    const toMonth = params.toMonth && metricMonth(params.toMonth);
    const [rangeFrom, rangeTo] =
      fromMonth && toMonth && fromMonth > toMonth ? [toMonth, fromMonth] : [fromMonth, toMonth];

    const activeProjects = await this.prisma.project.findMany({
      where: {
        ...projectWhere(actor, 'metrics.view', onlyMine),
        status: ProjectStatus.ACTIVE,
        archivedAt: null,
      },
      select: {
        id: true,
      },
    });

    const projectIds = activeProjects.map((p) => p.id);
    if (!projectIds.length) {
      return {
        kpiMonth,
        scope: onlyMine ? 'my' : 'all',
        activeProjectsCount: 0,
        kpi: {
          traffic: { actual: null, plan: null },
          leads: { actual: null, plan: null },
          top10: { actual: null, plan: null },
          works: { done: 0, total: 0, planned: 0 },
          hours: { spent: 0, limit: 0 },
        },
        availableMonths: [],
        series: [],
      };
    }

    const [kpiMetricRows, allMetricRows, tasks, summaries] = await Promise.all([
      this.prisma.projectMonthlyMetric.findMany({
        where: { projectId: { in: projectIds }, month: kpiMonth },
      }),
      this.prisma.projectMonthlyMetric.findMany({
        where: { projectId: { in: projectIds } },
        orderBy: { month: 'asc' },
      }),
      this.prisma.task.findMany({
        where: { ...taskViewWhere(actor), projectId: { in: projectIds }, AND: [period.visible] },
        select: { monthlyPlanId: true, planMonth: true, statusHistory: firstTaskCompletion },
      }),
      this.budget.readSummaries(actor, projectIds, kpiMonth),
    ]);

    const sumNullable = (vals: (number | null | undefined)[]): number | null => {
      const present = vals.filter((v): v is number => v != null);
      return present.length ? present.reduce((a, b) => a + b, 0) : null;
    };
    const avgNullable = (vals: (number | null | undefined)[]): number | null => {
      const present = vals.filter((v): v is number => v != null);
      if (!present.length) return null;
      return Math.round((present.reduce((a, b) => a + b, 0) / present.length) * 10) / 10;
    };

    const trafficActual = sumNullable(kpiMetricRows.map((r) => r.actualTraffic));
    const trafficPlan = sumNullable(kpiMetricRows.map((r) => r.plannedTraffic));
    const leadsActual = sumNullable(kpiMetricRows.map((r) => r.actualLeads));
    const leadsPlan = sumNullable(kpiMetricRows.map((r) => r.plannedLeads));
    const top10Actual = avgNullable(kpiMetricRows.map((r) => r.actualTop10));
    const top10Plan = avgNullable(kpiMetricRows.map((r) => r.plannedTop10));

    const { done: worksDone, total: worksTotal, planned: worksPlanned } = taskMonthlyCounts(tasks, kpiMonth);
    const spentHours = Math.round([...summaries.values()].reduce((sum, row) => sum + Number(row.spentHours), 0) * 100) / 100;
    const availableHours = [...summaries.values()].map(row => row.availableHours ?? row.projectManualHoursLimit);
    const limit = sumNullable(availableHours.map(value => value === null ? null : Number(value)));

    const byMonth = new Map<string, typeof allMetricRows>();
    for (const row of allMetricRows) {
      const bucket = byMonth.get(row.month);
      if (bucket) bucket.push(row);
      else byMonth.set(row.month, [row]);
    }
    const availableMonths = [...byMonth.keys()].sort((a, b) => a.localeCompare(b));
    const seriesMonths = availableMonths.filter(
      (m) => (!rangeFrom || m >= rangeFrom) && (!rangeTo || m <= rangeTo),
    );

    const series = seriesMonths.map((month) => {
      const rows = byMonth.get(month) ?? [];
      return {
        month,
        trafficActual: sumNullable(rows.map((r) => r.actualTraffic)),
        trafficPlan: sumNullable(rows.map((r) => r.plannedTraffic)),
        leadsActual: sumNullable(rows.map((r) => r.actualLeads)),
        leadsPlan: sumNullable(rows.map((r) => r.plannedLeads)),
        top10Actual: avgNullable(rows.map((r) => r.actualTop10)),
        top10Plan: avgNullable(rows.map((r) => r.plannedTop10)),
      };
    });

    return {
      kpiMonth,
      scope: onlyMine ? 'my' : 'all',
      activeProjectsCount: activeProjects.length,
      kpi: {
        traffic: { actual: trafficActual, plan: trafficPlan },
        leads: { actual: leadsActual, plan: leadsPlan },
        top10: { actual: top10Actual, plan: top10Plan },
        works: { done: worksDone, total: worksTotal, planned: worksPlanned },
        hours: { spent: spentHours, limit: limit === null ? null : Math.round(limit * 100) / 100 },
      },
      availableMonths,
      series,
    };
  }

  async get(actor: AuthPayload, id: string) {
    const authorizedProject = await this.ownedProject(actor, id, 'project.view');
    if (authorizedProject.status !== ProjectStatus.ARCHIVED && !authorizedProject.archivedAt) {
      await this.ensureProjectRoadmapItems(authorizedProject.id);
    }
    const project = await this.prisma.project.findFirst({
      where: { ...projectWhere(actor, 'project.view'), id: authorizedProject.id },
      include: {
        client: { select: { id: true, name: true, hourlyRate: true } },
        projectType: { select: { id: true, name: true } },
        tasks: {
          where: taskViewWhere(actor),
          orderBy: { createdAt: 'asc' },
          include: {
            assignee: { select: { id: true, firstName: true, lastName: true } },
            roadmapStage: { select: { id: true, title: true } },
          },
        },
        roadmapStages: {
          where: this.liveStages(),
          orderBy: [{ monthIndex: 'asc' }, { sortOrder: 'asc' }],
          include: {
            roadmapItems: {
              where: { archivedAt: null, trashedAt: null },
              orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
              include: {
                tasks: {
                  where: taskViewWhere(actor),
                  orderBy: { createdAt: 'asc' },
                  select: {
                    id: true,
                    title: true,
                    lifecycleStatus: true,
                    planMonth: true,
                    deadline: true,
                    plannedHours: true,
                  },
                },
              },
            },
          },
        },
        monthlyPlans: { where: { archivedAt: null, trashedAt: null }, orderBy: [{ monthIndex: 'asc' }, { sortOrder: 'asc' }] },
        metricPlans: { orderBy: { periodMonth: 'asc' } },
        metricFacts: { orderBy: { periodMonth: 'asc' } },
        reports: { where: reportWhere(actor, 'report.view'), orderBy: { periodMonth: 'desc' }, select: { id: true, month: true, title: true, status: true, sentAt: true, sentToEmail: true, createdAt: true } },
        members: {
          include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
        },
      },
    });
    if (!project) throw new NotFoundException('Проект не найден');
    const isMember = project.members.some((m) => m.userId === actor.sub);
    const role = assertCanWithContext(actor, 'project.view', { isMember });
    const showFee = can(role, 'finance.fee.view', { isMember });
    const showRate = can(role, 'finance.rate.view', { isMember });
    const showHours = can(role, 'finance.hours.view', { isMember });
    const showCost = can(role, 'finance.cost.view', { isMember });

    const planTemplates = await this.prisma.monthlyPlanTemplate.findMany({
      where: project.projectTypeId
        ? { projectTypeId: project.projectTypeId, projectType: { companyId: actor.companyId } }
        : { projectType: { companyId: actor.companyId } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { tasks: { orderBy: { sortOrder: 'asc' } } },
    });

    const memberIds = project.members.map((m) => m.userId);
    const companyMembers = memberIds.length
      ? await this.prisma.companyMember.findMany({
          where: { companyId: actor.companyId, userId: { in: memberIds } },
          select: { userId: true, role: true, hourlyRate: true, isActive: true, blockedAt: true, user: { select: { blockedAt: true } } },
        })
      : [];
    const cmMap = new Map(companyMembers.map((cm) => [cm.userId, cm]));
    const liveTeam = project.members.filter((item) => {
      const member = cmMap.get(item.userId);
      return member && member.isActive && !member.blockedAt && !member.user.blockedAt && countsAsStaff(member.role);
    });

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
      canEditSettings: !project.archivedAt && project.status !== ProjectStatus.ARCHIVED &&
        can(role, 'project.settings.update', { isMember: project.members.some(member => member.userId === actor.sub && member.projectRole !== 'GUEST') }),
      id: project.id,
      slug: projectSlug(project.id),
      name: project.name,
      domain: project.domain,
      status: project.status,
      startDate: project.startDate,
      roadmapTemplateId: project.roadmapTemplateId,
      budgetMonthly: showFee ? budget : null,
      monthlyBudget: showFee ? budget : null,
      ratePerHour: showRate ? ratePerHour : null,
      hoursLimit: showHours ? money(project.monthlyHoursLimit) : null,
      monthlyHoursLimit: showHours ? money(project.monthlyHoursLimit) : null,
      spentHoursTotal,
      plannedHoursTotal,
      finances: showFee || showRate || showCost
        ? {
            budgetMonthly: showFee ? budget : null,
            ratePerHour: showRate ? ratePerHour : null,
            cost: showCost ? costRounded : null,
            margin: showCost ? margin : null,
            marginPct: showCost ? marginPct : null,
          }
        : null,
      targetKpis: project.targetKpis,
      pmId: responsibleMember(liveTeam, 'PM')?.userId ?? null,
      seoId: responsibleMember(liveTeam, 'SEO_LEAD')?.userId ?? null,
      client: project.client ? { id: project.client.id, name: project.client.name } : null,
      projectType: project.projectType,
      members: project.members
        .filter((m) => cmMap.get(m.userId)?.role !== 'client')
        .map((m) => {
        const cm = cmMap.get(m.userId);
        const fullName = `${m.user.firstName} ${m.user.lastName}`.trim();
        const initials = `${m.user.firstName?.[0] ?? ''}${m.user.lastName?.[0] ?? ''}`.toUpperCase() || '?';
        return {
          id: m.id,
          userId: m.userId,
          isPrimary: m.isPrimary,
          isActive: Boolean(cm?.isActive && !cm.blockedAt && !cm.user.blockedAt),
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
        sortOrder: stage.sortOrder,
        items: stage.roadmapItems.map((item) => ({
          id: item.id,
          stageId: item.stageId,
          sourceTemplateItemId: item.sourceTemplateItemId,
          title: item.title,
          hours: Number(item.hours),
          sortOrder: item.sortOrder,
          role: item.role ?? 'seo',
          tasks: item.tasks.map((t) => ({
            id: t.id,
            title: t.title,
            status: t.lifecycleStatus,
            planMonth: t.planMonth,
            deadline: t.deadline,
            plannedHours: Number(t.plannedHours),
          })),
        })),
      })),
      monthlyPlans: project.monthlyPlans.map((mp) => ({
        id: mp.id,
        name: mp.name,
        description: mp.description,
        monthIndex: mp.monthIndex,
        periodMonth: mp.periodMonth,
        items: mp.items,
      })),
      planTemplates: planTemplates.map((tpl, idx) => ({
        id: tpl.id,
        name: tpl.name,
        description: tpl.description ?? '',
        monthIndex: idx + 1,
        items: tpl.tasks.map((t) => ({
          id: t.id,
          roadmapTaskTemplateId: t.roadmapTaskTemplateId,
          title: t.title,
          hours: Number(t.defaultHours),
          role: t.assigneeRole ?? 'seo',
        })),
      })),
      tasks: project.tasks.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.lifecycleStatus,
        plannedHours: Number(task.plannedHours),
        actualHours: Number(task.actualHours),
        deadline: task.deadline,
        planMonth: task.planMonth,
        originMonth: taskMonthOrigin(task),
        roadmapStageId: task.roadmapStageId,
        roadmapStageTitle: task.roadmapStage?.title ?? null,
        roadmapItemId: task.roadmapItemId,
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
    const start = monthDate(dto.startMonth);
    const status = dto.status ?? ProjectStatus.ACTIVE;
    const created = await this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const actingMember = await currentActor(tx, actor);
      const role = assertCan(actingMember, 'project.create');
      if (status === ProjectStatus.ACTIVE) await this.billing.assertProjectCapacity(actor.companyId, tx);
      const client = dto.clientId ? await this.ownedClient(tx, actor.companyId, dto.clientId) : null;
      const resolvedRoadmap = dto.roadmapTemplateId
        ? await this.ownedRoadmap(tx, actor.companyId, dto.roadmapTemplateId)
        : null;
      const projectTypeId = dto.projectTypeId
        ? await this.ownedType(tx, actor.companyId, dto.projectTypeId)
        : resolvedRoadmap?.projectTypeId ?? null;
      if (resolvedRoadmap && resolvedRoadmap.projectTypeId !== projectTypeId) {
        throw new BadRequestException('Шаблон дорожной карты должен соответствовать типу проекта');
      }

      const project = await tx.project.create({
        data: {
          companyId: actor.companyId,
          name: dto.name.trim(),
          domain: (dto.siteUrl ?? dto.domain)?.trim() || null,
          clientId: client?.id ?? null,
          projectTypeId,
          roadmapTemplateId: resolvedRoadmap?.id ?? null,
          status,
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

      const monthlyPlanCount = 0;

      if (dto.targetTraffic !== undefined || dto.targetLeads !== undefined) {
        await tx.projectMetricPlan.create({
          data: {
            projectId: project.id,
            periodMonth: start,
            targetTraffic: dto.targetTraffic,
            targetLeads: dto.targetLeads,
          },
        });
      }
      const authorRelation = ROLE_INFO[role].projectRelation;
      if (authorRelation) {
        const explicitRole = dto.pmId === actor.sub || dto.seoId === actor.sub;
        if (!explicitRole || role === 'account_manager') {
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
      await this.setResponsibleMember(
        tx,
        actingMember,
        project,
        dto.pmId,
        'PM',
      );
      await this.setResponsibleMember(
        tx,
        actingMember,
        project,
        dto.seoId,
        'SEO_LEAD',
      );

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
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const actingMember = await currentActor(tx, actor);
      await this.ownedProject(actingMember, id, 'project.update', tx);
      const current = await this.ownedProject(actingMember, id, 'project.settings.update', tx);
      const changesBudget = dto.budgetMonthly !== undefined && dto.budgetMonthly !== money(current.monthlyBudget);
      const changesRate = dto.ratePerHour !== undefined && dto.ratePerHour !== money(current.hourlyRate);
      if (changesBudget || changesRate) {
        await this.ownedProject(actingMember, id, 'finance.budget.manage', tx);
      }
      const wasArchived = current.status === ProjectStatus.ARCHIVED || current.archivedAt !== null;
      const archiveChanged = dto.status !== undefined && (dto.status === ProjectStatus.ARCHIVED) !== wasArchived;
      if (archiveChanged) {
        await this.ownedProject(actingMember, id, 'project.archive', tx);
        throw new ConflictException('Используйте архивирование или восстановление проекта');
      }
      if (dto.status === ProjectStatus.ACTIVE && (current.status !== ProjectStatus.ACTIVE || current.archivedAt)) {
        await this.billing.assertProjectCapacity(actor.companyId, tx);
      }
      const start = dto.startMonth ? monthDate(dto.startMonth) : current.startDate;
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
          ...(projectTypeId !== current.projectTypeId ? { roadmapTemplateId: null } : {}),
          ...(dto.status ? { status: dto.status } : {}),
          startDate: start,
          monthlyBudget: dto.budgetMonthly === undefined ? current.monthlyBudget : dto.budgetMonthly,
          hourlyRate: dto.ratePerHour === undefined ? current.hourlyRate : dto.ratePerHour,
          monthlyHoursLimit: dto.hoursLimit === undefined ? current.monthlyHoursLimit : dto.hoursLimit,
          targetKpis: dto.kpis ?? current.targetKpis ?? [],
        },
      });
      await this.setResponsibleMember(
        tx,
        actingMember,
        project,
        dto.pmId,
        'PM',
      );
      await this.setResponsibleMember(
        tx,
        actingMember,
        project,
        dto.seoId,
        'SEO_LEAD',
      );
      if (start && (dto.targetTraffic !== undefined || dto.targetLeads !== undefined)) {
        const values = { targetTraffic: dto.targetTraffic, targetLeads: dto.targetLeads };
        const key = { projectId: project.id, periodMonth: start };
        await tx.projectMetricPlan.upsert({
          where: { projectId_periodMonth: key },
          update: values,
          create: { ...key, ...values },
        });
      }
      return project;
    });
    return { id: updated.id, name: updated.name, domain: updated.domain, slug: projectSlug(updated.id) };
  }

  private async setResponsibleMember(
    tx: Prisma.TransactionClient,
    actor: AuthPayload,
    project: { id: string; name: string },
    userId: string | undefined,
    role: 'PM' | 'SEO_LEAD',
  ) {
    if (!userId) return;
    const projectId = project.id;
    const assignments = await tx.projectMember.findMany({ where: { projectId, projectRole: role } });
    const previous = responsibleMember(assignments, role);
    if (previous?.userId === userId) return;
    await this.ownedProject(actor, projectId, 'project.assign_team', tx);
    await this.teamCandidate(tx, actor, userId, role);
    await tx.projectMember.updateMany({
      where: { projectId, projectRole: role, isPrimary: true },
      data: { isPrimary: false },
    });
    const saved = await tx.projectMember.upsert({
      where: { projectId_userId_projectRole: { projectId, userId, projectRole: role } },
      create: { companyId: actor.companyId, projectId, userId, projectRole: role, isPrimary: true },
      update: { isPrimary: true },
    });
    await this.logTeam(tx, actor, projectId, saved.id, 'project.team.primary', {
      userId, role, previousUserId: previous?.userId ?? null,
    });
    if (!assignments.some((assignment) => assignment.userId === userId)) {
      await this.notifyProjectAssignment(tx, actor, project, saved);
    }
  }

  private async notifyProjectAssignment(
    tx: Prisma.TransactionClient,
    actor: AuthPayload,
    project: { id: string; name: string },
    assignment: { id: string; userId: string; projectRole: ProjectRole },
  ) {
    if (assignment.userId === actor.sub) return;
    const initiator = await tx.user.findUnique({
      where: { id: actor.sub },
      select: { firstName: true, lastName: true },
    });
    await this.notifications.record(tx, [
      {
        companyId: actor.companyId,
        userId: assignment.userId,
        actorId: actor.sub,
        objectId: project.id,
        type: 'PROJECT_ASSIGNED',
        eventKey: 'project:assignment:' + assignment.id,
        title: 'Назначение на проект',
        message: `«${project.name}» · ${projectRoleNames[assignment.projectRole]} · Инициатор — ${personFullName(initiator)}`,
        link: '/projects/' + projectSlug(project.id),
      },
    ]);
  }

  private async teamCandidate(tx: Prisma.TransactionClient, actor: AuthPayload, userId: string, role: ProjectRole) {
    const candidate = await tx.companyMember.findFirst({
      where: { companyId: actor.companyId, userId, isActive: true, blockedAt: null, user: { blockedAt: null } },
      include: { user: { select: { firstName: true, lastName: true, email: true } } },
    });
    if (!candidate || !countsAsStaff(candidate.role)) throw new NotFoundException('Действующий сотрудник не найден');
    const staffRole = candidate.role;
    const functionalRole = staffRole === 'owner' ||
      (role === 'PM' ? staffRole === 'account_manager' || staffRole === 'mgr_head'
        : role === 'SEO_LEAD' ? staffRole === 'seo_specialist' || staffRole === 'seo_head' : true);
    const leadershipAllowed = (actor.role !== 'mgr_head' && actor.role !== 'seo_head') ||
      actor.sub === userId || canGrantRole(actor.role, staffRole);
    if (!functionalRole || !leadershipAllowed) throw new ForbiddenException('Эта проектная роль недоступна для сотрудника');
    return candidate;
  }

  private async teamAssignment(tx: Prisma.TransactionClient, projectId: string, memberKey: string) {
    const assignment = await tx.projectMember.findFirst({ where: { id: memberKey, projectId } });
    if (assignment) return assignment;
    const legacy = await tx.projectMember.findMany({ where: { projectId, userId: memberKey }, take: 2 });
    if (legacy.length > 1) throw new ConflictException('Укажите конкретное назначение в команде');
    if (!legacy.length) throw new NotFoundException('Участник не найден в проекте');
    return legacy[0];
  }

  private logTeam(
    tx: Prisma.TransactionClient, actor: AuthPayload, projectId: string, id: string, action: string,
    metadata: Prisma.InputJsonObject,
  ) {
    return tx.activityLog.create({
      data: { companyId: actor.companyId, projectId, actorId: actor.sub, entity: 'ProjectMember', entityId: id, action, summary: action, metadata },
    });
  }

  async teamHistory(actor: AuthPayload, id: string, before?: string) {
    const project = await this.ownedProject(actor, id, 'project.view');
    const where = { companyId: actor.companyId, projectId: project.id, entity: 'ProjectMember',
      action: { in: ['project.team.primary', 'project.team.added', 'project.team.changed', 'project.team.removed'] },
    };
    const cursor = before ? await this.prisma.activityLog.findFirst({ where: { ...where, id: before },
      select: { id: true, createdAt: true },
    }) : null;
    if (before && !cursor) throw new NotFoundException('Запись истории не найдена');
    const history = await this.prisma.activityLog.findMany({ where: { ...where, ...(cursor && {
      OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }],
    }) }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 26,
      select: { id: true, action: true, metadata: true, createdAt: true, actor: { select: { firstName: true, lastName: true } } },
    });
    const raw = history.slice(0, 25).map(({ metadata, ...entry }) => {
      const facts = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};
      const field = (key: string) => typeof facts[key] === 'string' ? facts[key] as string : null;
      return { ...entry, userId: field('userId'), previousUserId: field('previousUserId'),
        role: field('projectRole') ?? field('role'), previousRole: field('previousRole') };
    });
    const people = await this.prisma.companyMember.findMany({ where: { companyId: actor.companyId,
      userId: { in: [...new Set(raw.flatMap(row => [row.userId, row.previousUserId]).filter((userId): userId is string => Boolean(userId)))] },
    }, select: { userId: true, user: { select: { firstName: true, lastName: true } } } });
    const names = new Map(people.map(row => [row.userId, personFullName(row.user)]));
    return {
      items: raw.map(({ actor: by, userId, previousUserId, ...row }) => ({ ...row, actor: by ? personFullName(by) : null,
        member: userId ? names.get(userId) ?? null : null, previousMember: previousUserId ? names.get(previousUserId) ?? null : null })),
      before: history.length > 25 ? raw.at(-1)?.id ?? null : null,
    };
  }

  private async ownedProject(
    actor: AuthPayload,
    id: string,
    action: Parameters<typeof assertCanWithContext>[1],
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const project = await db.project.findFirst({
      where: { ...projectWhere(actor, action), id: resolveProjectId(id) },
    });
    if (!project) throw new NotFoundException('Проект не найден');
    return project;
  }

  async addMember(actor: AuthPayload, id: string, dto: ProjectMemberDto) {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const current = await currentActor(tx, actor);
      const project = await this.ownedProject(current, id, 'project.assign_team', tx);
      if (project.archivedAt || project.status === 'ARCHIVED') throw new ConflictException('Проект находится в архиве');
      const candidate = await this.teamCandidate(tx, current, dto.userId, dto.projectRole);
      const key = { projectId: project.id, userId: candidate.userId, projectRole: dto.projectRole };
      const existing = await tx.projectMember.findUnique({ where: { projectId_userId_projectRole: key } });
      const saved = existing ?? await tx.projectMember.create({ data: { ...key, companyId: actor.companyId } });
      if (!existing) {
        await this.logTeam(
          tx,
          current,
          project.id,
          saved.id,
          'project.team.added',
          key,
        );
        await this.notifyProjectAssignment(tx, current, project, saved);
      }
      const { firstName, lastName, email } = candidate.user;
      return {
        id: saved.id,
        userId: saved.userId,
        name: [firstName, lastName].join(' ').trim(),
        initials: [firstName[0], lastName[0]].join('').toUpperCase() || '?',
        email,
        companyRole: candidate.role,
        projectRole: saved.projectRole,
      };
    });
  }

  async updateMemberRole(actor: AuthPayload, id: string, memberKey: string, dto: UpdateProjectMemberDto) {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const current = await currentActor(tx, actor);
      const project = await this.ownedProject(current, id, 'project.assign_team', tx);
      if (project.archivedAt || project.status === 'ARCHIVED') throw new ConflictException('Проект находится в архиве');
      const existing = await this.teamAssignment(tx, project.id, memberKey);
      if (existing.projectRole === dto.projectRole) return { userId: existing.userId, projectRole: existing.projectRole };
      await this.teamCandidate(tx, current, existing.userId, dto.projectRole);
      const duplicate = await tx.projectMember.findUnique({
        where: { projectId_userId_projectRole: { projectId: project.id, userId: existing.userId, projectRole: dto.projectRole } },
      });
      if (duplicate) throw new ConflictException('Эта роль уже назначена сотруднику');
      const updated = await tx.projectMember.update({
        where: { id: existing.id },
        data: { projectRole: dto.projectRole, isPrimary: false },
      });
      await this.logTeam(tx, current, project.id, existing.id, 'project.team.changed', {
        userId: existing.userId, previousRole: existing.projectRole, role: updated.projectRole,
      });
      return { id: updated.id, userId: updated.userId, projectRole: updated.projectRole };
    });
  }

  async removeMember(actor: AuthPayload, id: string, memberKey: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const current = await currentActor(tx, actor);
      const project = await this.ownedProject(current, id, 'project.assign_team', tx);
      if (project.archivedAt || project.status === 'ARCHIVED') throw new ConflictException('Проект находится в архиве');
      const existing = await this.teamAssignment(tx, project.id, memberKey);
      const target = await tx.companyMember.findUniqueOrThrow({
        where: { companyId_userId: { companyId: actor.companyId, userId: existing.userId } },
        select: { role: true },
      });
      if ((current.role === 'seo_head' || current.role === 'mgr_head') && current.sub !== existing.userId &&
          !canGrantRole(current.role, target.role)) {
        throw new ForbiddenException('Изменение команды недоступно');
      }
      await tx.projectMember.delete({ where: { id: existing.id } });
      await this.logTeam(tx, current, project.id, existing.id, 'project.team.removed', {
        userId: existing.userId, role: existing.projectRole, wasPrimary: existing.isPrimary,
      });
      return { id: existing.id, userId: existing.userId };
    });
  }

  async listMonthlyMetrics(actor: AuthPayload, id: string) {
    const project = await this.ownedProject(actor, id, 'project.view');
    const rows = await this.prisma.projectMonthlyMetric.findMany({
      where: {
        projectId: project.id,
        OR: [
          { plannedTraffic: { not: null } },
          { plannedLeads: { not: null } },
          { plannedTop10: { not: null } },
          { actualTraffic: { not: null } },
          { actualLeads: { not: null } },
          { actualTop10: { not: null } },
        ],
      },
      orderBy: { month: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      month: row.month,
      plannedTraffic: row.plannedTraffic,
      plannedLeads: row.plannedLeads,
      plannedTop10: row.plannedTop10,
      actualTraffic: row.actualTraffic,
      actualLeads: row.actualLeads,
      actualTop10: row.actualTop10,
      updatedAt: row.updatedAt,
    }));
  }

  async upsertMetricPlans(actor: AuthPayload, id: string, dto: UpsertMetricPlansDto) {
    const projectId = await this.planning(actor, id, async (tx, _, project) => {
      for (const item of dto.items) {
        const values = {
          targetTraffic: item.plannedTraffic,
          targetLeads: item.plannedLeads,
          targetTop10: item.plannedTop10,
        };
        if (Object.values(values).every((value) => value === undefined)) continue;
        const key = { projectId: project.id, periodMonth: monthDate(item.month) };
        await tx.projectMetricPlan.upsert({
          where: { projectId_periodMonth: key },
          update: values,
          create: { ...key, ...values },
        });
      }
      return project.id;
    });
    return this.listMonthlyMetrics(actor, projectId);
  }

  async upsertMetricFacts(actor: AuthPayload, id: string, dto: UpsertMetricFactsDto) {
    const projectId = await this.planning(actor, id, async (tx, _, project) => {
      for (const item of dto.items) {
        const values = {
          factTraffic: item.actualTraffic,
          factLeads: item.actualLeads,
          factTop10: item.actualTop10,
        };
        if (Object.values(values).every((value) => value === undefined)) continue;
        const key = { projectId: project.id, periodMonth: monthDate(item.month) };
        const prior = await tx.projectMetricFact.findUnique({
          where: { projectId_periodMonth: key }, select: { manualFields: true },
        });
        const fields = new Set(prior?.manualFields ?? []);
        for (const [field, value] of [['traffic', item.actualTraffic], ['leads', item.actualLeads], ['top10', item.actualTop10]] as const) {
          if (value === null) fields.delete(field);
          else if (value !== undefined) fields.add(field);
        }
        const manual = { ...values, isManualInput: fields.size > 0, manualFields: [...fields] };
        await tx.projectMetricFact.upsert({
          where: { projectId_periodMonth: key },
          update: manual,
          create: { ...key, ...manual },
        });
      }
      return project.id;
    });
    return this.listMonthlyMetrics(actor, projectId);
  }

  async upsertFact(actor: AuthPayload, id: string, dto: ProjectMetricFactDto) {
    const actualTraffic = dto.actualTraffic !== undefined ? dto.actualTraffic : dto.factTraffic;
    const actualLeads = dto.actualLeads !== undefined ? dto.actualLeads : dto.factLeads;
    const actualTop10 = dto.actualTop10 !== undefined ? dto.actualTop10 : dto.factTop10;

    const list = await this.upsertMetricFacts(actor, id, {
      items: [{ month: dto.month, actualTraffic, actualLeads, actualTop10 }],
    });
    const savedMonthly = list.find((row) => row.month === dto.month) ?? null;

    return {
      month: dto.month,
      plannedTraffic: savedMonthly?.plannedTraffic ?? null,
      plannedLeads: savedMonthly?.plannedLeads ?? null,
      plannedTop10: savedMonthly?.plannedTop10 ?? null,
      actualTraffic: savedMonthly?.actualTraffic ?? null,
      actualLeads: savedMonthly?.actualLeads ?? null,
      actualTop10: savedMonthly?.actualTop10 ?? null,
      periodMonth: monthDate(dto.month),
      factTraffic: savedMonthly?.actualTraffic ?? null,
      factLeads: savedMonthly?.actualLeads ?? null,
      factTop10: savedMonthly?.actualTop10 ?? null,
    };
  }

  async getKpiForMonth(actor: AuthPayload, id: string, rawMonth?: string) {
    const projectRow = await this.ownedProject(actor, id, 'metrics.view');
    const month = metricMonth(rawMonth);
    const period = taskPeriod(month, actor);

    const [budget, monthlyMetric, tasks] = await Promise.all([
      this.budget.read(actor, projectRow.id, month, undefined, true),
      this.prisma.projectMonthlyMetric.findUnique({
        where: { projectId_month: { projectId: projectRow.id, month } },
      }),
      this.prisma.task.findMany({
        where: { ...taskViewWhere(actor), projectId: projectRow.id, AND: [period.visible] },
        select: { monthlyPlanId: true, planMonth: true, statusHistory: firstTaskCompletion },
      }),
    ]);

    const { done: tasksDone, total: tasksTotal, planned } = taskMonthlyCounts(tasks, month);
    const spentHours = Number(budget.spentHours);
    const displayedLimit = budget.availableHours ?? budget.projectManualHoursLimit;
    const hoursLimit = displayedLimit === null ? null : Number(displayedLimit);

    return {
      month,
      traffic: {
        actual: monthlyMetric?.actualTraffic ?? null,
        planned: monthlyMetric?.plannedTraffic ?? null,
        pct: percentage(monthlyMetric?.actualTraffic, monthlyMetric?.plannedTraffic),
      },
      leads: {
        actual: monthlyMetric?.actualLeads ?? null,
        planned: monthlyMetric?.plannedLeads ?? null,
        pct: percentage(monthlyMetric?.actualLeads, monthlyMetric?.plannedLeads),
      },
      top10: {
        actual: monthlyMetric?.actualTop10 ?? null,
        planned: monthlyMetric?.plannedTop10 ?? null,
        pct: percentage(monthlyMetric?.actualTop10, monthlyMetric?.plannedTop10),
      },
      tasks: {
        done: tasksDone,
        total: tasksTotal,
        planned,
        pct: tasksTotal > 0 ? Math.round((tasksDone / tasksTotal) * 100) : null,
      },
      hours: {
        spent: spentHours,
        limit: hoursLimit,
        pct: hoursLimit != null && hoursLimit > 0 ? Math.round((spentHours / hoursLimit) * 100) : null,
      },
    };
  }

  async listTasks(actor: AuthPayload, id: string, planMonth?: string) {
    const period = planMonth ? taskPeriod(planMonth, actor) : null;
    const project = await this.ownedProject(actor, id, 'project.view');
    const rows = await this.prisma.task.findMany({
      where: {
        ...taskViewWhere(actor),
        projectId: project.id,
        ...(period ? { AND: [period.visible] } : {}),
      },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: {
        timeLogs: { where: { loggedAt: period?.dates }, take: period ? undefined : 0, select: { hours: true } },
        statusHistory: firstTaskCompletion,
        assignee: { select: { id: true, firstName: true, lastName: true } },
        roadmapStage: { select: { id: true, title: true } },
      },
    });
    return rows.map((task) => ({
      id: task.id,
      title: task.title,
      status: task.lifecycleStatus,
      plannedHours: Number(task.plannedHours),
      actualHours: Number(task.actualHours),
      deadline: task.deadline,
      planMonth: task.planMonth,
      originMonth: taskMonthOrigin(task),
      ...(period && {
        isCarryover: taskMonthOrigin(task) < period.month,
        plannedInPeriod: task.monthlyPlanId !== null && task.planMonth === period.month,
        completedInPeriod: Boolean(task.statusHistory[0] && calendarMonth(task.statusHistory[0].createdAt) === period.month),
        periodActualHours: Number(task.timeLogs.reduce((sum, { hours }) => sum.add(hours), new Prisma.Decimal(0))),
      }),
      roadmapStageId: task.roadmapStageId,
      roadmapStageTitle: task.roadmapStage?.title ?? null,
      roadmapItemId: task.roadmapItemId,
      monthlyPlanId: task.monthlyPlanId,
      assigneeId: task.assigneeId,
      assigneeName: task.assignee ? `${task.assignee.firstName} ${task.assignee.lastName}`.trim() : null,
      assigneeInitials: task.assignee
        ? `${task.assignee.firstName?.[0] ?? ''}${task.assignee.lastName?.[0] ?? ''}`.toUpperCase()
        : null,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    }));
  }

  async planHours(actor: AuthPayload, id: string, month: string) {
    const project = await this.ownedProject(actor, id, 'project.view');
    const [budget, estimate] = await Promise.all([
      this.budget.read(actor, project.id, month, undefined, true),
      this.prisma.task.aggregate({
        where: { ...taskViewWhere(actor), projectId: project.id, ...taskPeriod(month).planned, archivedAt: null },
        _sum: { plannedHours: true },
      }),
    ]);
    const planned = estimate._sum.plannedHours ?? new Prisma.Decimal(0);
    return {
      plannedHours: planned.toFixed(2), availableHours: budget.availableHours,
      spentHours: budget.spentHours, remainingHours: budget.remainingHours,
      exceedsBudget: budget.availableHours === null ? null : planned.gt(budget.availableHours),
    };
  }

  async loadPlanTemplate(actor: AuthPayload, id: string, dto: LoadPlanTemplateDto) {
    if (dto.planTemplateId && dto.templateStageId) throw new BadRequestException('Выберите один источник плана');
    const authorized = await this.ownedProject(actor, id, 'project.update');
    await this.ensureProjectRoadmapItems(authorized.id);
    return this.planning(actor, id, async (tx, liveActor, project) => {
      const source = await this.planSource(tx, project, dto);
      const selectable = new Set(source.items.map((item) => item.key));
      if (dto.selectedItemIds?.some((item) => !selectable.has(item))) {
        throw new BadRequestException('Выбрана работа вне источника плана');
      }
      const selection = dto.selectedItemIds?.length
        ? source.items.filter((item) => dto.selectedItemIds!.includes(item.key))
        : source.items;
      const plan = await this.workingPlan(tx, project.id, dto.planMonth, {
        name: dto.name?.trim() || source.name,
        replace: dto.mode === 'replace',
        sourceTemplateId: source.templateId,
      });
      const createdIds = await this.materializePlanTasks(tx, liveActor, plan, selection);
      return { monthlyPlanId: plan.id, createdCount: createdIds.length, planMonth: dto.planMonth, createdTaskIds: createdIds };
    });
  }

  private async planSource(
    tx: Prisma.TransactionClient,
    project: { id: string; companyId: string; projectTypeId: string | null },
    dto: LoadPlanTemplateDto,
  ): Promise<{ name?: string; templateId?: string; items: PlanWork[] }> {
    if (dto.planTemplateId) {
      const template = await tx.monthlyPlanTemplate.findFirst({
        where: { id: dto.planTemplateId, projectType: { companyId: project.companyId },
          ...(project.projectTypeId && { projectTypeId: project.projectTypeId }) },
        include: { tasks: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      });
      if (template) {
        return {
          name: template.name,
          templateId: template.id,
          items: template.tasks.map((item) => ({
            key: item.id, roadmapTaskTemplateId: item.roadmapTaskTemplateId, title: item.title,
            hours: Number(item.defaultHours), description: template.name, role: item.assigneeRole,
          })),
        };
      }
      const plan = await tx.projectMonthlyPlan.findFirst({
        where: { id: dto.planTemplateId, projectId: project.id, archivedAt: null, trashedAt: null },
      });
      if (!plan) throw new NotFoundException('Шаблон или план не найден');
      const legacy = Array.isArray(plan.items) ? plan.items as unknown as Array<Partial<PlanWork> & { id?: string }> : [];
      return {
        name: plan.name, templateId: plan.monthlyPlanTemplateId ?? undefined,
        items: legacy.flatMap((item, index) => item?.title ? [{
          key: item.id || item.key || plan.id + '__' + index,
          title: item.title, hours: Number(item.hours) || 0, description: plan.name,
          roadmapTaskTemplateId: item.roadmapTaskTemplateId, role: item.role,
        }] : []),
      };
    }
    if (dto.templateStageId) {
      const stage = await tx.projectRoadmapStage.findFirst({
        where: { id: dto.templateStageId, projectId: project.id, ...this.liveStages() },
        include: { roadmapItems: { where: { archivedAt: null, trashedAt: null }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      });
      if (stage) return { name: stage.title, items: this.worksOf(stage) };
      const templateStage = await tx.roadmapStageTemplate.findFirst({
        where: { id: dto.templateStageId, template: { projectType: { companyId: project.companyId },
          ...(project.projectTypeId && { projectTypeId: project.projectTypeId }) } },
        include: { tasks: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      });
      if (!templateStage) throw new NotFoundException('Этап шаблона не найден');
      return {
        name: templateStage.title,
        items: templateStage.tasks.map((item) => ({
          key: item.id, roadmapTaskTemplateId: item.id, title: item.title, hours: Number(item.defaultHours),
          role: item.assigneeRole, description: templateStage.title,
        })),
      };
    }
    return { items: [] };
  }

  private async workingPlan(
    tx: Prisma.TransactionClient,
    projectId: string,
    month: string,
    options: { name?: string; replace?: boolean; sourceTemplateId?: string } = {},
  ) {
    const periodMonth = monthDate(month);
    const current = await tx.projectMonthlyPlan.findFirst({ where: { projectId, periodMonth, archivedAt: null, trashedAt: null } });
    if (current && !options.replace) return current;
    if (current) await tx.projectMonthlyPlan.update({ where: { id: current.id }, data: { archivedAt: new Date() } });
    return tx.projectMonthlyPlan.create({
      data: { projectId, periodMonth, monthIndex: 1, name: options.name || 'План ' + month,
        monthlyPlanTemplateId: options.sourceTemplateId },
    });
  }

  private async materializePlanTasks(
    tx: Prisma.TransactionClient, actor: AuthPayload,
    plan: { id: string; projectId: string; periodMonth: Date; items: Prisma.JsonValue },
    items: PlanWork[],
  ) {
    const month = toPlanMonth(plan.periodMonth)!;
    const workflow = await this.defaultRoadmapWorkflow(tx, plan.projectId);
    const works = await tx.projectRoadmapItem.findMany({
      where: { projectId: plan.projectId, archivedAt: null, trashedAt: null, stage: this.liveStages() },
      select: { id: true, stageId: true, sourceTemplateItemId: true },
    });
    const ids: string[] = [];
    const keys = new Set<string>();
    const snapshot = [...(Array.isArray(plan.items) ? plan.items : [])];
    for (const item of items) {
      const matched = this.matchRoadmapItem(works, item);
      const key = matched ? 'work:' + matched.id : 'source:' + item.key;
      if (keys.has(key)) continue;
      keys.add(key);
      const existing = await tx.task.findFirst({
        where: {
          projectId: plan.projectId, planMonth: month,
          OR: [{ planSourceKey: key }, ...(matched ? [{ roadmapItemId: matched.id }] : [])],
        },
        select: { id: true },
      });
      if (existing) continue;
      const created = await tx.task.create({
        data: {
          projectId: plan.projectId, creatorId: actor.sub, reporterId: actor.sub,
          roadmapItemId: matched?.id ?? null, roadmapStageId: matched?.stageId ?? null,
          monthlyPlanId: plan.id, planMonth: month, planSourceKey: key,
          title: item.title, description: item.description,
          ...workflow,
          plannedHours: item.hours, deadline: monthEndDate(month),
          isInReport: true,
          statusHistory: { create: { changedById: actor.sub, newStatus: 'PLANNED' } },
        },
      });
      snapshot.push({ id: item.key, title: item.title, hours: item.hours, role: item.role ?? 'seo',
        roadmapTaskTemplateId: item.roadmapTaskTemplateId ?? null });
      ids.push(created.id);
    }
    if (ids.length) await tx.projectMonthlyPlan.update({
      where: { id: plan.id }, data: { items: snapshot as Prisma.InputJsonValue },
    });
    return ids;
  }

  private worksOf(stage: { title: string; roadmapItems: Array<{ id: string; title: string; hours: Prisma.Decimal; role: string | null; sourceTemplateItemId: string | null }> }) {
    return stage.roadmapItems.map((item): PlanWork => ({
      key: item.id, title: item.title, description: stage.title, roadmapItemId: item.id,
      roadmapTaskTemplateId: item.sourceTemplateItemId, hours: Number(item.hours), role: item.role,
    }));
  }

  private liveStages(): Prisma.ProjectRoadmapStageWhereInput {
    return { archivedAt: null, trashedAt: null,
      OR: [{ roadmapId: null }, { roadmap: { archivedAt: null, trashedAt: null } }] };
  }

  private planning<T>(
    actor: AuthPayload, id: string,
    work: (tx: Prisma.TransactionClient, actor: AuthPayload, project: Awaited<ReturnType<ProjectsService['ownedProject']>>) => Promise<T>,
    action: Parameters<typeof assertCanWithContext>[1] = 'project.update',
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const activeActor = await currentActor(tx, actor);
      const project = await this.ownedProject(activeActor, id, action, tx);
      if (project.archivedAt || project.status === 'ARCHIVED') throw new ConflictException('Проект находится в архиве');
      return work(tx, activeActor, project);
    });
  }

  async addRoadmapItem(actor: AuthPayload, id: string, dto: AddRoadmapItemDto) {
    const title = dto.title.trim();
    if (!title) throw new BadRequestException('Укажите название работы');
    return this.planning(actor, id, async (tx, liveActor, project) => {
      if (dto.assigneeId) await this.validateTaskAssignee(tx, liveActor, dto.assigneeId);
      const stage = await this.resolveOrCreateStage(tx, project.id, dto.stageId, dto.newStageTitle);
      const lastOrder = await tx.projectRoadmapItem.aggregate({ where: { stageId: stage.id }, _max: { sortOrder: true } });
      const item = await tx.projectRoadmapItem.create({
        data: { projectId: project.id, stageId: stage.id, title, hours: dto.hours ?? 0, sortOrder: (lastOrder._max.sortOrder ?? 0) + 1 },
      });
      let taskId: string | null = null;
      if (dto.planMonth) {
        const plan = await this.workingPlan(tx, project.id, dto.planMonth);
        const workflow = await this.defaultRoadmapWorkflow(tx, project.id);
        const task = await tx.task.create({
          data: {
            projectId: project.id, creatorId: liveActor.sub, reporterId: liveActor.sub, assigneeId: dto.assigneeId || null,
            roadmapStageId: stage.id, roadmapItemId: item.id, monthlyPlanId: plan.id, planSourceKey: 'work:' + item.id,
            planMonth: dto.planMonth, title, description: stage.title, plannedHours: item.hours,
            ...workflow,
            deadline: monthEndDate(dto.planMonth), isInReport: true,
            statusHistory: { create: { changedById: liveActor.sub, newStatus: 'PLANNED' } },
          },
        });
        taskId = task.id;
      }
      return { item: { id: item.id, stageId: item.stageId, title, hours: Number(item.hours) }, taskId };
    }, 'task.create');
  }

  async scheduleRoadmapItem(actor: AuthPayload, id: string, itemId: string, dto: ScheduleRoadmapItemDto) {
    const authorized = await this.ownedProject(actor, id, 'task.create');
    await this.ensureProjectRoadmapItems(authorized.id);
    return this.planning(actor, id, async (tx, liveActor, project) => {
      const item = await tx.projectRoadmapItem.findFirst({
        where: { id: itemId, projectId: project.id, archivedAt: null, trashedAt: null, stage: this.liveStages() },
        include: { stage: { select: { id: true, title: true } } },
      });
      if (!item) throw new NotFoundException('Пункт дорожной карты не найден');
      const previous = await tx.task.findFirst({
        where: { projectId: project.id, planMonth: dto.planMonth, roadmapItemId: item.id },
      });
      if (previous?.trashedAt) throw new ConflictException('Работа уже связана с задачей в корзине');
      if (dto.assigneeId && !previous) await this.validateTaskAssignee(tx, liveActor, dto.assigneeId);
      const plan = previous ? null : await this.workingPlan(tx, project.id, dto.planMonth);
      const workflow = previous ? {} : await this.defaultRoadmapWorkflow(tx, project.id);
      const task = previous ?? await tx.task.create({
        data: {
          projectId: project.id, creatorId: liveActor.sub, reporterId: liveActor.sub,
          assigneeId: dto.assigneeId || null, roadmapStageId: item.stageId, roadmapItemId: item.id,
          monthlyPlanId: plan!.id, planMonth: dto.planMonth, planSourceKey: 'work:' + item.id,
          title: item.title, description: item.stage.title, plannedHours: dto.plannedHours ?? item.hours,
          ...workflow,
          deadline: dto.dueDate ? new Date(dto.dueDate) : monthEndDate(dto.planMonth), isInReport: true,
          statusHistory: { create: { changedById: liveActor.sub, newStatus: 'PLANNED' } },
        },
      });
      return { id: task.id, title: task.title, status: task.lifecycleStatus, planMonth: task.planMonth,
        roadmapItemId: task.roadmapItemId, roadmapStageId: task.roadmapStageId };
    }, 'task.create');
  }

  async updateRoadmapItem(actor: AuthPayload, id: string, itemId: string, dto: WorkingRoadmapItemDto) {
    const title = dto.title.trim();
    if (!title) throw new BadRequestException('Укажите название работы');
    return this.planning(actor, id, async (tx, _, project) => {
      const item = await tx.projectRoadmapItem.findFirst({
        where: { id: itemId, projectId: project.id, archivedAt: null, trashedAt: null, stage: this.liveStages() },
        select: { id: true },
      });
      if (!item) throw new NotFoundException('Действующая работа карты не найдена');
      return tx.projectRoadmapItem.update({ where: { id: item.id }, data: { ...dto, title } });
    });
  }

  private async defaultRoadmapWorkflow(tx: Prisma.TransactionClient, projectId: string) {
    const roadmap = await tx.projectRoadmap.findFirst({
      where: { projectId, archivedAt: null, trashedAt: null },
      select: { defaultWorkflow: { select: { id: true, archivedAt: true, statuses: {
        where: { archivedAt: null },
        orderBy: [{ isInitial: 'desc' }, { sortOrder: 'asc' }, { id: 'asc' }], take: 1, select: { id: true },
      } } } },
    });
    const workflow = roadmap?.defaultWorkflow?.archivedAt ? null : roadmap?.defaultWorkflow;
    return {
      categoryId: workflow?.id ?? null,
      workflowStatusId: workflow?.statuses[0]?.id ?? null,
    };
  }

  private async validateTaskAssignee(tx: Prisma.TransactionClient, actor: AuthPayload, id: string) {
    if (!await tx.companyMember.findFirst({
      where: { companyId: actor.companyId, userId: id, isActive: true, blockedAt: null,
        role: { not: 'client' }, user: { blockedAt: null } },
      select: { id: true },
    })) throw new NotFoundException('Сотрудник не найден');
  }

  async configureRoadmap(actor: AuthPayload, id: string, dto: CreateWorkingRoadmapDto) {
    return this.planning(actor, id, async (tx, liveActor, project) => {
      const active = await tx.projectRoadmap.findFirst({
        where: { projectId: project.id, archivedAt: null, trashedAt: null },
      });
      if (active && !dto.replace) {
        if (active.sourceTemplateId === (dto.templateId ?? null)) return { id: active.id, created: false };
        throw new ConflictException('Подтвердите замену рабочей карты');
      }
      const template = dto.templateId ? await this.ownedRoadmap(tx, actor.companyId, dto.templateId) : null;
      if (template && project.projectTypeId !== null && project.projectTypeId !== template.projectTypeId) {
        throw new BadRequestException('Шаблон должен соответствовать типу проекта');
      }
      if (active) {
        await tx.projectRoadmap.update({ where: { id: active.id }, data: { archivedAt: new Date() } });
      }
      if (template) {
        await this.copyRoadmapAndSpawnTasks(tx, liveActor, project.id, project.startDate ?? monthDate(), template, false);
      } else {
        await tx.projectRoadmap.create({ data: { projectId: project.id } });
      }
      const roadmap = await tx.projectRoadmap.findFirstOrThrow({ where: { projectId: project.id, archivedAt: null, trashedAt: null } });
      await tx.activityLog.create({ data: {
        companyId: actor.companyId, projectId: project.id, actorId: actor.sub, action: 'project.roadmap.created',
        entity: 'ProjectRoadmap', entityId: roadmap.id, summary: 'Создана рабочая карта',
        metadata: { previousRoadmapId: active?.id ?? null, templateId: dto.templateId ?? null },
      }});
      return { id: roadmap.id, created: true };
    }, 'project.apply_template');
  }

  async roadmapState(actor: AuthPayload, id: string) {
    const project = await this.ownedProject(actor, id, 'project.view');
    return this.prisma.projectRoadmap.findMany({
      where: { projectId: project.id, trashedAt: null },
      select: { id: true, sourceTemplateId: true, defaultWorkflowId: true, createdAt: true, archivedAt: true, _count: { select: { stages: true } } },
      orderBy: [{ archivedAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  async setRoadmapWorkflow(actor: AuthPayload, id: string, roadmapId: string, dto: RoadmapWorkflowDto) {
    return this.planning(actor, id, async (tx, liveActor, project) => {
      const roadmap = await tx.projectRoadmap.findFirst({
        where: { id: roadmapId, projectId: project.id, archivedAt: null, trashedAt: null },
      });
      if (!roadmap) throw new NotFoundException('Действующая карта не найдена');
      const workflowId = dto.workflowId || null;
      if (workflowId && !await tx.workflowCategory.findFirst({
        where: { id: workflowId, companyId: liveActor.companyId, archivedAt: null }, select: { id: true },
      })) throw new NotFoundException('Бизнес-процесс не найден');
      if (roadmap.defaultWorkflowId !== workflowId) {
        await tx.projectRoadmap.update({ where: { id: roadmap.id }, data: { defaultWorkflowId: workflowId } });
        await tx.activityLog.create({ data: {
          companyId: liveActor.companyId, projectId: project.id, actorId: liveActor.sub, entity: 'ProjectRoadmap', entityId: roadmap.id,
          action: 'project.roadmap.workflow', summary: 'Изменён процесс рабочей карты',
          metadata: { previous: roadmap.defaultWorkflowId, workflowId },
        } });
      }
      return { id: roadmap.id, defaultWorkflowId: workflowId };
    });
  }

  async setRoadmapArchive(actor: AuthPayload, id: string, roadmapId: string, restore: boolean) {
    return this.planning(actor, id, async (tx, liveActor, project) => {
      const roadmap = await tx.projectRoadmap.findFirst({ where: { id: roadmapId, projectId: project.id, trashedAt: null } });
      if (!roadmap) throw new NotFoundException('Карта не найдена');
      if (restore) {
        const existing = await tx.projectRoadmap.findFirst({
          where: { projectId: project.id, id: { not: roadmapId }, archivedAt: null, trashedAt: null }, select: { id: true },
        });
        if (existing) throw new ConflictException('Сначала архивируйте действующую карту');
      }
      const saved = await tx.projectRoadmap.update({
        where: { id: roadmapId }, data: { archivedAt: restore ? null : roadmap.archivedAt ?? new Date() },
      });
      if (Boolean(roadmap.archivedAt) !== Boolean(saved.archivedAt)) await tx.activityLog.create({ data: {
        companyId: actor.companyId, projectId: project.id, actorId: liveActor.sub, entity: 'ProjectRoadmap', entityId: roadmap.id,
        action: restore ? 'project.roadmap.restored' : 'project.roadmap.archived', summary: restore ? 'Карта восстановлена' : 'Карта архивирована',
      }});
      return { id: saved.id, archivedAt: saved.archivedAt };
    }, 'project.apply_template');
  }

  async saveWorkingStage(actor: AuthPayload, id: string, dto: WorkingRoadmapStageDto, stageId?: string) {
    const title = dto.title.trim();
    if (!title) throw new BadRequestException('Укажите название этапа');
    return this.planning(actor, id, async (tx, _, project) => {
      const periodMonth = monthDate(dto.month);
      const start = project.startDate ?? periodMonth;
      const monthIndex = Math.max(1, (periodMonth.getUTCFullYear() - start.getUTCFullYear()) * 12
        + periodMonth.getUTCMonth() - start.getUTCMonth() + 1);
      if (stageId) {
        const stage = await tx.projectRoadmapStage.findFirst({ where: { id: stageId, projectId: project.id, ...this.liveStages() } });
        if (!stage) throw new NotFoundException('Действующий этап карты не найден');
        return tx.projectRoadmapStage.update({ where: { id: stageId }, data: { title, periodMonth, monthIndex, sortOrder: dto.sortOrder } });
      }
      const roadmap = await this.workingRoadmap(tx, project.id);
      const order = await tx.projectRoadmapStage.aggregate({ where: { roadmapId: roadmap.id }, _max: { sortOrder: true } });
      return tx.projectRoadmapStage.create({
        data: { projectId: project.id, roadmapId: roadmap.id, title, periodMonth, monthIndex,
          sortOrder: dto.sortOrder ?? (order._max.sortOrder ?? 0) + 1 },
      });
    });
  }

  private async workingRoadmap(tx: Prisma.TransactionClient, projectId: string) {
    const scope = { projectId, archivedAt: null, trashedAt: null };
    return await tx.projectRoadmap.findFirst({ where: scope }) ?? tx.projectRoadmap.create({ data: { projectId } });
  }

  async applyMonthlyPlan(actor: AuthPayload, id: string, dto: ApplyMonthlyPlanDto) {
    if (dto.monthlyPlanId) {
      return this.loadPlanTemplate(actor, id, { planTemplateId: dto.monthlyPlanId, planMonth: dto.month });
    }
    const project = await this.ownedProject(actor, id, 'project.update');
    await this.ensureProjectRoadmapItems(project.id);
    return this.planning(actor, id, async (tx, activeActor, current) => {
      const plan = await this.workingPlan(tx, current.id, dto.month);
      const stages = await tx.projectRoadmapStage.findMany({
        where: { projectId: current.id, periodMonth: plan.periodMonth, ...this.liveStages() },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        include: { roadmapItems: { where: { archivedAt: null, trashedAt: null }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      });
      const ids = await this.materializePlanTasks(tx, activeActor, plan, stages.flatMap((stage) => this.worksOf(stage)));
      return { monthlyPlanId: plan.id, createdCount: ids.length, planMonth: dto.month };
    });
  }

  async attachPlanTask(actor: AuthPayload, id: string, month: string, dto: AttachPlanTaskDto) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new BadRequestException('Укажите месяц плана');
    return this.planning(actor, id, async (tx, liveActor, project) => {
      const task = await tx.task.findFirst({
        where: { ...taskViewWhere(liveActor), id: dto.taskId, projectId: project.id, archivedAt: null },
      });
      if (!task) throw new NotFoundException('Задача не найдена');
      const plan = await this.workingPlan(tx, project.id, month);
      if (task.monthlyPlanId === plan.id) return { id: task.id, monthlyPlanId: plan.id, planMonth: month };
      if (task.monthlyPlanId) throw new ConflictException('Задача уже прикреплена к рабочему плану');
      return tx.task.update({ where: { id: task.id }, data: { monthlyPlanId: plan.id, planMonth: month },
        select: { id: true, monthlyPlanId: true, planMonth: true } });
    });
  }

  private matchRoadmapItem(
    roadmapItems: Array<{ id: string; stageId: string; sourceTemplateItemId: string | null }>,
    candidate: { roadmapItemId?: string | null; roadmapTaskTemplateId?: string | null },
  ) {
    if (candidate.roadmapItemId) {
      return roadmapItems.find((item) => item.id === candidate.roadmapItemId);
    }
    if (!candidate.roadmapTaskTemplateId) return undefined;
    const candidates = roadmapItems.filter((item) => item.sourceTemplateItemId === candidate.roadmapTaskTemplateId);
    return candidates.length === 1 ? candidates[0] : undefined;
  }

  private async resolveOrCreateStage(tx: Prisma.TransactionClient, projectId: string, stageId?: string, newStageTitle?: string) {
    if (stageId) {
      const found = await tx.projectRoadmapStage.findFirst({
        where: { id: stageId, projectId, ...this.liveStages() },
        select: { id: true, title: true },
      });
      if (!found) throw new NotFoundException('Направление дорожной карты не найдено');
      return found;
    }
    const roadmap = await this.workingRoadmap(tx, projectId);
    const firstExisting = await tx.projectRoadmapStage.findFirst({
      where: { projectId, roadmapId: roadmap.id, ...this.liveStages() },
      orderBy: [{ monthIndex: 'asc' }, { sortOrder: 'asc' }],
      select: { id: true, title: true },
    });
    if (firstExisting && !newStageTitle?.trim()) return firstExisting;
    const lastStage = await tx.projectRoadmapStage.aggregate({
      where: { projectId, roadmapId: roadmap.id, ...this.liveStages() },
      _max: { monthIndex: true, sortOrder: true },
    });
    return tx.projectRoadmapStage.create({
      data: {
        projectId,
        roadmapId: roadmap.id,
        title: newStageTitle?.trim() || 'Дополнительные работы',
        monthIndex: Math.max(1, lastStage._max.monthIndex ?? 1),
        periodMonth: monthDate(),
        sortOrder: (lastStage._max.sortOrder ?? 0) + 1,
      },
      select: { id: true, title: true },
    });
  }

  private async ensureProjectRoadmapItems(projectId: string) {
    const stages = await this.prisma.projectRoadmapStage.findMany({
      where: { projectId, ...this.liveStages() },
      include: { _count: { select: { roadmapItems: true } } },
    });
    for (const stage of stages) {
      if (stage._count.roadmapItems > 0 || !Array.isArray(stage.items)) continue;
      const rawItems = stage.items as Array<{ roadmapTaskTemplateId?: string | null; title?: string; hours?: number; role?: string }>;
      const rows = rawItems.flatMap((item, index) => item?.title ? [{
        projectId,
        stageId: stage.id,
        sourceTemplateItemId: item.roadmapTaskTemplateId ?? null,
        title: item.title,
        hours: Number(item.hours) || 0,
        role: item.role ?? 'seo',
        sortOrder: index + 1,
      }] : []);
      if (!rows.length) continue;
      await this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "ProjectRoadmapStage" WHERE id = ${stage.id} AND "projectId" = ${projectId} FOR UPDATE
        `;
        if (!locked.length) return;
        const existing = await tx.projectRoadmapItem.count({ where: { projectId, stageId: stage.id } });
        if (existing === 0) await tx.projectRoadmapItem.createMany({ data: rows });
      });
    }
  }

  private async ownedClient(tx: Prisma.TransactionClient, companyId: string, clientId: string) {
    const client = await tx.client.findFirst({
      where: { id: resolveClientId(clientId), companyId, archivedAt: null, trashedAt: null },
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

  /** Копирует этапы дорожной карты в автономные ProjectRoadmapStage/Item и разворачивает задачи 1-го месяца. */
  private async copyRoadmapAndSpawnTasks(
    tx: Prisma.TransactionClient,
    actor: AuthPayload,
    projectId: string,
    start: Date,
    template: Awaited<ReturnType<ProjectsService['ownedRoadmap']>>,
    spawn = true,
  ) {
    const roadmap = await tx.projectRoadmap.create({
      data: { projectId, sourceTemplateId: template.id },
      select: { id: true },
    });
    const firstMonth = Math.min(...template.stages.map((stage) => stage.monthIndex));
    let count = 0;
    for (const stage of template.stages) {
      const periodMonth = addMonths(start, Math.max(0, stage.monthIndex - 1));
      const planMonthStr = toPlanMonth(periodMonth);
      const items = stage.tasks.map((work) => ({
        roadmapTaskTemplateId: work.id,
        title: work.title,
        hours: Number(work.defaultHours),
        role: work.assigneeRole ?? 'seo',
      }));
      const createdStage = await tx.projectRoadmapStage.create({
        data: {
          projectId,
          roadmapId: roadmap.id,
          roadmapTemplateId: template.id,
          stageTemplateId: stage.id,
          title: stage.title,
          monthIndex: stage.monthIndex,
          periodMonth,
          sortOrder: stage.sortOrder,
          items,
        },
      });
      for (let idx = 0; idx < stage.tasks.length; idx++) {
        const work = stage.tasks[idx]!;
        const createdItem = await tx.projectRoadmapItem.create({
          data: {
            projectId,
            stageId: createdStage.id,
            sourceTemplateItemId: work.id,
            title: work.title,
            hours: work.defaultHours,
            role: work.assigneeRole ?? 'seo',
            sortOrder: idx + 1,
          },
        });
        if (spawn && stage.monthIndex === firstMonth && planMonthStr) {
          const plan = await this.workingPlan(tx, projectId, planMonthStr);
          await tx.task.create({
            data: {
              projectId,
              roadmapStageId: createdStage.id,
              roadmapItemId: createdItem.id,
              monthlyPlanId: plan.id,
              planSourceKey: 'work:' + createdItem.id,
              planMonth: planMonthStr,
              creatorId: actor.sub,
              title: work.title,
              description: stage.title,
              plannedHours: work.defaultHours,
              deadline: planMonthStr ? monthEndDate(planMonthStr) : null,
              lifecycleStatus: TaskLifecycleStatus.PLANNED,
              isInReport: true,
              statusHistory: { create: { changedById: actor.sub, newStatus: 'PLANNED' } },
            },
          });
          count += 1;
        }
      }
    }
    return count;
  }

}
