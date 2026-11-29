import { Injectable, NotFoundException } from '@nestjs/common';
import { can, ROLE_INFO } from '@crm/access';
import { Prisma, ProjectRole, ProjectStatus, TaskLifecycleStatus } from '@prisma/client';
import { AuthPayload } from '../auth/auth.types';
import { assertCan, assertCanWithContext, scopeFor } from '../access';
import { BillingService } from '../billing/billing.service';
import { resolveClientId } from '../clients/clients.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  AddRoadmapItemDto,
  ApplyMonthlyPlanDto,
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

function monthDate(value?: string): Date {
  const match = value?.match(/^(\d{4})-(\d{2})$/);
  if (!match) return new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
}

function monthEndDate(value: string): Date {
  const match = value.match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthDate(value);
  return new Date(Date.UTC(Number(match[1]), Number(match[2]), 0));
}

function toPlanMonth(date: Date | null | undefined): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 7);
}

function addMonths(base: Date, offset: number): Date {
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + offset, 1));
}

function money(value: Prisma.Decimal | null): number | null {
  return value == null ? null : Number(value);
}

function normalizeMonthParam(raw?: string): string {
  if (raw && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) return raw;
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
  ) {}

  async list(actor: AuthPayload, rawKpiMonth?: string, scopeParam?: string) {
    const role = assertCan(actor, 'project.view');
    const accessScope = scopeFor(actor, 'project.view');
    const onlyMine = accessScope === 'member' || scopeParam === 'my' || scopeParam === 'mine';
    const kpiMonth = normalizeMonthParam(rawKpiMonth);

    const rows = await this.prisma.project.findMany({
      where: {
        companyId: actor.companyId,
        ...(onlyMine ? { members: { some: { userId: actor.sub } } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        client: { select: { name: true, hourlyRate: true } },
        members: { select: { userId: true } },
        _count: { select: { tasks: true } },
        metricPlans: { orderBy: { periodMonth: 'asc' }, take: 1 },
        monthlyMetrics: { where: { month: kpiMonth }, take: 1 },
        tasks: {
          select: { lifecycleStatus: true, planMonth: true, deadline: true, actualHours: true },
        },
      },
    });
    return rows.map((row) => {
      const isMember = row.members.some((m) => m.userId === actor.sub);
      const showFee = can(role, 'finance.fee.view', { isMember });
      const mm = row.monthlyMetrics[0] ?? null;
      const monthTasks = row.tasks.filter((t) => (t.planMonth ?? toPlanMonth(t.deadline)) === kpiMonth);
      const worksDone = monthTasks.filter((t) => t.lifecycleStatus === TaskLifecycleStatus.DONE).length;
      const worksTotal = monthTasks.length;
      const spentHours =
        Math.round(monthTasks.reduce((sum, t) => sum + (Number(t.actualHours) || 0), 0) * 100) / 100;
      const budget = money(row.monthlyBudget);
      const rate = money(row.hourlyRate) ?? money(row.client?.hourlyRate ?? null);
      const hoursLimit =
        money(row.monthlyHoursLimit) ??
        (budget != null && rate != null && rate > 0 ? Math.round(budget / rate) : null);

      return {
        id: row.id,
        name: row.name,
        domain: row.domain,
        clientName: row.client?.name ?? '',
        slug: projectSlug(row.id),
        status: row.status,
        monthlyBudget: showFee ? money(row.monthlyBudget) : null,
        taskCount: row._count.tasks,
        targetTraffic: mm?.plannedTraffic ?? row.metricPlans[0]?.targetTraffic ?? 0,
        targetLeads: mm?.plannedLeads ?? row.metricPlans[0]?.targetLeads ?? 0,
        startDate: row.startDate,
        kpiMonth,
        metrics: {
          traffic: { actual: mm?.actualTraffic ?? null, plan: mm?.plannedTraffic ?? null },
          leads: { actual: mm?.actualLeads ?? null, plan: mm?.plannedLeads ?? null },
          top10: { actual: mm?.actualTop10 ?? null, plan: mm?.plannedTop10 ?? null },
          works: { done: worksDone, total: worksTotal },
          hours: { spent: spentHours, limit: hoursLimit },
        },
      };
    });
  }

  async getAnalyticsOverview(
    actor: AuthPayload,
    params: { kpiMonth?: string; fromMonth?: string; toMonth?: string; scope?: string },
  ) {
    assertCan(actor, 'project.view');
    const accessScope = scopeFor(actor, 'project.view');
    const onlyMine = accessScope === 'member' || params.scope === 'my' || params.scope === 'mine';
    const kpiMonth = normalizeMonthParam(params.kpiMonth);
    const fromMonth =
      params.fromMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(params.fromMonth) ? params.fromMonth : undefined;
    const toMonth =
      params.toMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(params.toMonth) ? params.toMonth : undefined;
    const [rangeFrom, rangeTo] =
      fromMonth && toMonth && fromMonth > toMonth ? [toMonth, fromMonth] : [fromMonth, toMonth];

    const activeProjects = await this.prisma.project.findMany({
      where: {
        companyId: actor.companyId,
        status: ProjectStatus.ACTIVE,
        ...(onlyMine ? { members: { some: { userId: actor.sub } } } : {}),
      },
      select: {
        id: true,
        monthlyBudget: true,
        hourlyRate: true,
        monthlyHoursLimit: true,
        client: { select: { hourlyRate: true } },
      },
    });

    const projectIds = activeProjects.map((p) => p.id);
    if (!projectIds.length) {
      return {
        kpiMonth,
        scope: onlyMine ? 'my' : 'all',
        activeProjectsCount: 0,
        kpi: {
          traffic: { actual: null, plan: 0 },
          leads: { actual: null, plan: 0 },
          top10: { actual: null, plan: 0 },
          works: { done: 0, total: 0 },
          hours: { spent: 0, limit: 0 },
        },
        availableMonths: [],
        series: [],
      };
    }

    const [kpiMetricRows, allMetricRows, tasks] = await Promise.all([
      this.prisma.projectMonthlyMetric.findMany({
        where: { projectId: { in: projectIds }, month: kpiMonth },
      }),
      this.prisma.projectMonthlyMetric.findMany({
        where: { projectId: { in: projectIds } },
        orderBy: { month: 'asc' },
      }),
      this.prisma.task.findMany({
        where: { projectId: { in: projectIds } },
        select: { lifecycleStatus: true, planMonth: true, deadline: true, actualHours: true },
      }),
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
    const trafficPlan = sumNullable(kpiMetricRows.map((r) => r.plannedTraffic)) ?? 0;
    const leadsActual = sumNullable(kpiMetricRows.map((r) => r.actualLeads));
    const leadsPlan = sumNullable(kpiMetricRows.map((r) => r.plannedLeads)) ?? 0;
    const top10ActualRaw = avgNullable(kpiMetricRows.map((r) => r.actualTop10));
    const top10PlanRaw = avgNullable(kpiMetricRows.map((r) => r.plannedTop10));
    const top10Actual = top10ActualRaw != null ? Math.round(top10ActualRaw) : null;
    const top10Plan = top10PlanRaw != null ? Math.round(top10PlanRaw) : 0;

    const monthTasks = tasks.filter((t) => (t.planMonth ?? toPlanMonth(t.deadline)) === kpiMonth);
    const worksDone = monthTasks.filter((t) => t.lifecycleStatus === TaskLifecycleStatus.DONE).length;
    const worksTotal = monthTasks.length;
    const spentHours =
      Math.round(monthTasks.reduce((sum, t) => sum + (Number(t.actualHours) || 0), 0) * 100) / 100;

    let hoursLimitTotal = 0;
    for (const p of activeProjects) {
      const budget = money(p.monthlyBudget);
      const rate = money(p.hourlyRate) ?? money(p.client?.hourlyRate ?? null);
      const lim =
        money(p.monthlyHoursLimit) ??
        (budget != null && rate != null && rate > 0 ? Math.round(budget / rate) : 0);
      hoursLimitTotal += lim;
    }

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
        works: { done: worksDone, total: worksTotal },
        hours: { spent: spentHours, limit: Math.round(hoursLimitTotal * 100) / 100 },
      },
      availableMonths,
      series,
    };
  }

  async get(actor: AuthPayload, id: string) {
    assertCan(actor, 'project.view');
    const targetProjectId = resolveProjectId(id);
    await this.ensureProjectRoadmapItems(targetProjectId);
    const project = await this.prisma.project.findFirst({
      where: { id: targetProjectId, companyId: actor.companyId },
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
        roadmapStages: {
          orderBy: [{ monthIndex: 'asc' }, { sortOrder: 'asc' }],
          include: {
            roadmapItems: {
              orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
              include: {
                tasks: {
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
        items: stage.roadmapItems.map((item) => ({
          id: item.id,
          stageId: item.stageId,
          sourceTemplateItemId: item.sourceTemplateItemId,
          title: item.title,
          hours: Number(item.hours),
          role: item.role ?? 'seo',
          tasks: item.tasks.map((t) => ({
            id: t.id,
            title: t.title,
            status: t.lifecycleStatus,
            planMonth: t.planMonth ?? toPlanMonth(t.deadline),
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
        planMonth: task.planMonth ?? toPlanMonth(task.deadline),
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
      if ((dto.targetTraffic ?? 0) > 0 || (dto.targetLeads ?? 0) > 0) {
        await tx.projectMonthlyMetric.upsert({
          where: { projectId_month: { projectId: project.id, month: start.toISOString().slice(0, 7) } },
          update: {
            ...(dto.targetTraffic ? { plannedTraffic: dto.targetTraffic } : {}),
            ...(dto.targetLeads ? { plannedLeads: dto.targetLeads } : {}),
          },
          create: {
            projectId: project.id,
            month: start.toISOString().slice(0, 7),
            plannedTraffic: dto.targetTraffic ? dto.targetTraffic : null,
            plannedLeads: dto.targetLeads ? dto.targetLeads : null,
          },
        });
      }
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
        if (dto.targetTraffic !== undefined || dto.targetLeads !== undefined) {
          await tx.projectMonthlyMetric.upsert({
            where: { projectId_month: { projectId: project.id, month: start.toISOString().slice(0, 7) } },
            update: {
              ...(dto.targetTraffic !== undefined ? { plannedTraffic: dto.targetTraffic || null } : {}),
              ...(dto.targetLeads !== undefined ? { plannedLeads: dto.targetLeads || null } : {}),
            },
            create: {
              projectId: project.id,
              month: start.toISOString().slice(0, 7),
              plannedTraffic: dto.targetTraffic ? dto.targetTraffic : null,
              plannedLeads: dto.targetLeads ? dto.targetLeads : null,
            },
          });
        }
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

  async listMonthlyMetrics(actor: AuthPayload, id: string) {
    const project = await this.ownedProject(actor, id, 'project.view');
    const rows = await this.prisma.projectMonthlyMetric.findMany({
      where: { projectId: project.id },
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
    const project = await this.ownedProject(actor, id, 'project.update');
    await this.prisma.$transaction(async (tx) => {
      for (const item of dto.items) {
        const allPlansCleared =
          item.plannedTraffic === null &&
          item.plannedLeads === null &&
          item.plannedTop10 === null;

        const existing = await tx.projectMonthlyMetric.findUnique({
          where: { projectId_month: { projectId: project.id, month: item.month } },
        });

        if (allPlansCleared) {
          if (!existing) continue;
          const hasFact =
            existing.actualTraffic !== null ||
            existing.actualLeads !== null ||
            existing.actualTop10 !== null;
          if (hasFact) {
            await tx.projectMonthlyMetric.update({
              where: { id: existing.id },
              data: { plannedTraffic: null, plannedLeads: null, plannedTop10: null },
            });
          } else {
            await tx.projectMonthlyMetric.delete({ where: { id: existing.id } });
          }
          await tx.projectMetricPlan.deleteMany({
            where: { projectId: project.id, periodMonth: monthDate(item.month) },
          });
          continue;
        }

        const updateData: Prisma.ProjectMonthlyMetricUpdateInput = {};
        if (item.plannedTraffic !== undefined) updateData.plannedTraffic = item.plannedTraffic;
        if (item.plannedLeads !== undefined) updateData.plannedLeads = item.plannedLeads;
        if (item.plannedTop10 !== undefined) updateData.plannedTop10 = item.plannedTop10;

        const saved = await tx.projectMonthlyMetric.upsert({
          where: { projectId_month: { projectId: project.id, month: item.month } },
          update: updateData,
          create: {
            projectId: project.id,
            month: item.month,
            plannedTraffic: item.plannedTraffic ?? null,
            plannedLeads: item.plannedLeads ?? null,
            plannedTop10: item.plannedTop10 ?? null,
          },
        });

        await tx.projectMetricPlan.upsert({
          where: { projectId_periodMonth: { projectId: project.id, periodMonth: monthDate(item.month) } },
          update: {
            targetTraffic: saved.plannedTraffic ?? 0,
            targetLeads: saved.plannedLeads ?? 0,
            targetTop10: saved.plannedTop10 ?? 0,
          },
          create: {
            projectId: project.id,
            periodMonth: monthDate(item.month),
            targetTraffic: saved.plannedTraffic ?? 0,
            targetLeads: saved.plannedLeads ?? 0,
            targetTop10: saved.plannedTop10 ?? 0,
          },
        });
      }
    });
    return this.listMonthlyMetrics(actor, project.id);
  }

  async upsertMetricFacts(actor: AuthPayload, id: string, dto: UpsertMetricFactsDto) {
    const project = await this.ownedProject(actor, id, 'project.update');
    await this.prisma.$transaction(async (tx) => {
      for (const item of dto.items) {
        const allFactsCleared =
          item.actualTraffic === null &&
          item.actualLeads === null &&
          item.actualTop10 === null;

        const existing = await tx.projectMonthlyMetric.findUnique({
          where: { projectId_month: { projectId: project.id, month: item.month } },
        });

        const periodMonth = monthDate(item.month);

        if (allFactsCleared) {
          if (!existing) continue;
          const hasPlan =
            existing.plannedTraffic !== null ||
            existing.plannedLeads !== null ||
            existing.plannedTop10 !== null;
          if (hasPlan) {
            await tx.projectMonthlyMetric.update({
              where: { id: existing.id },
              data: { actualTraffic: null, actualLeads: null, actualTop10: null },
            });
          } else {
            await tx.projectMonthlyMetric.delete({ where: { id: existing.id } });
          }
          await tx.projectMetricFact.deleteMany({
            where: { projectId: project.id, periodMonth },
          });
          continue;
        }

        const updateData: Prisma.ProjectMonthlyMetricUpdateInput = {};
        if (item.actualTraffic !== undefined) updateData.actualTraffic = item.actualTraffic;
        if (item.actualLeads !== undefined) updateData.actualLeads = item.actualLeads;
        if (item.actualTop10 !== undefined) updateData.actualTop10 = item.actualTop10;

        const saved = await tx.projectMonthlyMetric.upsert({
          where: { projectId_month: { projectId: project.id, month: item.month } },
          update: updateData,
          create: {
            projectId: project.id,
            month: item.month,
            actualTraffic: item.actualTraffic ?? null,
            actualLeads: item.actualLeads ?? null,
            actualTop10: item.actualTop10 ?? null,
          },
        });

        await tx.projectMetricFact.upsert({
          where: { projectId_periodMonth: { projectId: project.id, periodMonth } },
          update: {
            factTraffic: saved.actualTraffic ?? 0,
            factLeads: saved.actualLeads ?? 0,
            factTop10: saved.actualTop10 ?? 0,
            isManualInput: true,
          },
          create: {
            projectId: project.id,
            periodMonth,
            factTraffic: saved.actualTraffic ?? 0,
            factLeads: saved.actualLeads ?? 0,
            factTop10: saved.actualTop10 ?? 0,
            isManualInput: true,
          },
        });
      }
    });
    return this.listMonthlyMetrics(actor, project.id);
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
      factTraffic: savedMonthly?.actualTraffic ?? 0,
      factLeads: savedMonthly?.actualLeads ?? 0,
      factTop10: savedMonthly?.actualTop10 ?? 0,
    };
  }

  async getKpiForMonth(actor: AuthPayload, id: string, rawMonth?: string) {
    const projectRow = await this.ownedProject(actor, id, 'project.view');
    const monthMatch = rawMonth?.match(/^\d{4}-(0[1-9]|1[0-2])$/);
    const now = new Date();
    const month = monthMatch
      ? rawMonth!
      : `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

    const [project, monthlyMetric, tasks] = await Promise.all([
      this.prisma.project.findUnique({
        where: { id: projectRow.id },
        select: {
          id: true,
          monthlyBudget: true,
          hourlyRate: true,
          monthlyHoursLimit: true,
          client: { select: { hourlyRate: true } },
        },
      }),
      this.prisma.projectMonthlyMetric.findUnique({
        where: { projectId_month: { projectId: projectRow.id, month } },
      }),
      this.prisma.task.findMany({
        where: { projectId: projectRow.id },
        select: { lifecycleStatus: true, planMonth: true, deadline: true, actualHours: true },
      }),
    ]);

    const monthTasks = tasks.filter((t) => (t.planMonth ?? toPlanMonth(t.deadline)) === month);
    const tasksTotal = monthTasks.length;
    const tasksDone = monthTasks.filter((t) => t.lifecycleStatus === TaskLifecycleStatus.DONE).length;
    const spentHours =
      Math.round(monthTasks.reduce((sum, t) => sum + (Number(t.actualHours) || 0), 0) * 100) / 100;

    const budget = money(project?.monthlyBudget ?? null);
    const rate = money(project?.hourlyRate ?? null) ?? money(project?.client?.hourlyRate ?? null);
    const hoursLimit =
      money(project?.monthlyHoursLimit ?? null) ??
      (budget != null && rate != null && rate > 0 ? Math.round(budget / rate) : null);

    const calcPct = (actual: number | null | undefined, planned: number | null | undefined) => {
      if (planned == null || planned <= 0 || actual == null) return null;
      return Math.round((actual / planned) * 100);
    };

    return {
      month,
      traffic: {
        actual: monthlyMetric?.actualTraffic ?? null,
        planned: monthlyMetric?.plannedTraffic ?? null,
        pct: calcPct(monthlyMetric?.actualTraffic, monthlyMetric?.plannedTraffic),
      },
      leads: {
        actual: monthlyMetric?.actualLeads ?? null,
        planned: monthlyMetric?.plannedLeads ?? null,
        pct: calcPct(monthlyMetric?.actualLeads, monthlyMetric?.plannedLeads),
      },
      top10: {
        actual: monthlyMetric?.actualTop10 ?? null,
        planned: monthlyMetric?.plannedTop10 ?? null,
        pct: calcPct(monthlyMetric?.actualTop10, monthlyMetric?.plannedTop10),
      },
      tasks: {
        done: tasksDone,
        total: tasksTotal,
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
    const project = await this.ownedProject(actor, id, 'project.view');
    const rows = await this.prisma.task.findMany({
      where: {
        projectId: project.id,
        ...(planMonth ? { planMonth } : {}),
      },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: {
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
      planMonth: task.planMonth ?? toPlanMonth(task.deadline),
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

  async loadPlanTemplate(actor: AuthPayload, id: string, dto: LoadPlanTemplateDto) {
    const project = await this.ownedProject(actor, id, 'project.update');
    await this.ensureProjectRoadmapItems(project.id);

    type SourceWork = {
      key: string;
      roadmapItemId?: string | null;
      roadmapTaskTemplateId?: string | null;
      title: string;
      hours: number;
      description?: string | null;
      monthlyPlanId?: string | null;
    };
    const sourceItems: SourceWork[] = [];

    if (dto.planTemplateId) {
      const tpl = await this.prisma.monthlyPlanTemplate.findFirst({
        where: { id: dto.planTemplateId, projectType: { companyId: actor.companyId } },
        include: { tasks: { orderBy: { sortOrder: 'asc' } } },
      });
      if (tpl) {
        for (const t of tpl.tasks) {
          sourceItems.push({
            key: t.id,
            roadmapTaskTemplateId: t.roadmapTaskTemplateId,
            title: t.title,
            hours: Number(t.defaultHours),
            description: tpl.name,
          });
        }
      } else {
        const projectPlan = await this.prisma.projectMonthlyPlan.findFirst({
          where: { id: dto.planTemplateId, projectId: project.id },
        });
        if (!projectPlan) throw new NotFoundException('Шаблон плана не найден');
        const rawList = Array.isArray(projectPlan.items)
          ? (projectPlan.items as Array<{ id?: string; roadmapTaskTemplateId?: string | null; title?: string; hours?: number }>)
          : [];
        rawList.forEach((raw, idx) => {
          if (!raw?.title) return;
          sourceItems.push({
            key: raw.id || `${projectPlan.id}__${idx}`,
            roadmapTaskTemplateId: raw.roadmapTaskTemplateId ?? null,
            title: raw.title,
            hours: Number(raw.hours) || 0,
            description: projectPlan.name,
            monthlyPlanId: projectPlan.id,
          });
        });
      }
    } else if (dto.templateStageId) {
      const projectStage = await this.prisma.projectRoadmapStage.findFirst({
        where: { id: dto.templateStageId, projectId: project.id },
        include: { roadmapItems: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] } },
      });
      if (projectStage) {
        for (const item of projectStage.roadmapItems) {
          sourceItems.push({
            key: item.id,
            roadmapItemId: item.id,
            roadmapTaskTemplateId: item.sourceTemplateItemId,
            title: item.title,
            hours: Number(item.hours),
            description: projectStage.title,
          });
        }
      } else {
        const tplStage = await this.prisma.roadmapStageTemplate.findFirst({
          where: { id: dto.templateStageId, template: { projectType: { companyId: actor.companyId } } },
          include: { tasks: { orderBy: { sortOrder: 'asc' } } },
        });
        if (!tplStage) throw new NotFoundException('Этап шаблона не найден');
        for (const work of tplStage.tasks) {
          sourceItems.push({
            key: work.id,
            roadmapTaskTemplateId: work.id,
            title: work.title,
            hours: Number(work.defaultHours),
            description: tplStage.title,
          });
        }
      }
    }

    const selected = dto.selectedItemIds?.length
      ? sourceItems.filter((item) => dto.selectedItemIds!.includes(item.key))
      : sourceItems;

    const projectRoadmapItems = await this.prisma.projectRoadmapItem.findMany({
      where: { projectId: project.id },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, stageId: true, sourceTemplateItemId: true, title: true },
    });

    const deadline = monthEndDate(dto.planMonth);
    const createdIds = await this.prisma.$transaction(async (tx) => {
      const ids: string[] = [];
      for (const work of selected) {
        const matched = this.matchRoadmapItem(projectRoadmapItems, work);
        const created = await tx.task.create({
          data: {
            projectId: project.id,
            creatorId: actor.sub,
            roadmapItemId: matched?.id ?? null,
            roadmapStageId: matched?.stageId ?? null,
            monthlyPlanId: work.monthlyPlanId ?? null,
            planMonth: dto.planMonth,
            title: work.title.trim(),
            description: work.description ?? null,
            plannedHours: work.hours,
            deadline,
            lifecycleStatus: TaskLifecycleStatus.PLANNED,
            isInReport: true,
          },
        });
        ids.push(created.id);
      }
      return ids;
    });

    return { createdCount: createdIds.length, planMonth: dto.planMonth, createdTaskIds: createdIds };
  }

  async addRoadmapItem(actor: AuthPayload, id: string, dto: AddRoadmapItemDto) {
    const project = await this.ownedProject(actor, id, 'task.create');
    await this.ensureProjectRoadmapItems(project.id);

    if (dto.assigneeId) {
      const member = await this.prisma.companyMember.findFirst({
        where: { companyId: actor.companyId, userId: dto.assigneeId, isActive: true },
        select: { userId: true },
      });
      if (!member) throw new NotFoundException('Сотрудник не найден');
    }

    const stage = await this.resolveOrCreateStage(project.id, dto.stageId, dto.newStageTitle);
    const lastOrder = await this.prisma.projectRoadmapItem.aggregate({
      where: { stageId: stage.id },
      _max: { sortOrder: true },
    });

    const item = await this.prisma.projectRoadmapItem.create({
      data: {
        projectId: project.id,
        stageId: stage.id,
        title: dto.title.trim(),
        hours: dto.hours ?? 0,
        sortOrder: (lastOrder._max.sortOrder ?? 0) + 1,
      },
    });

    let taskId: string | null = null;
    if (dto.planMonth) {
      const task = await this.prisma.task.create({
        data: {
          projectId: project.id,
          creatorId: actor.sub,
          assigneeId: dto.assigneeId || null,
          roadmapStageId: stage.id,
          roadmapItemId: item.id,
          planMonth: dto.planMonth,
          title: item.title,
          description: stage.title,
          plannedHours: item.hours,
          deadline: monthEndDate(dto.planMonth),
          lifecycleStatus: TaskLifecycleStatus.PLANNED,
          isInReport: true,
        },
      });
      taskId = task.id;
    }

    return {
      item: {
        id: item.id,
        stageId: item.stageId,
        title: item.title,
        hours: Number(item.hours),
      },
      taskId,
    };
  }

  async scheduleRoadmapItem(actor: AuthPayload, id: string, itemId: string, dto: ScheduleRoadmapItemDto) {
    const project = await this.ownedProject(actor, id, 'task.create');
    await this.ensureProjectRoadmapItems(project.id);

    const item = await this.prisma.projectRoadmapItem.findFirst({
      where: { id: itemId, projectId: project.id },
      include: { stage: { select: { id: true, title: true } } },
    });
    if (!item) throw new NotFoundException('Пункт дорожной карты не найден');

    if (dto.assigneeId) {
      const member = await this.prisma.companyMember.findFirst({
        where: { companyId: actor.companyId, userId: dto.assigneeId, isActive: true },
        select: { userId: true },
      });
      if (!member) throw new NotFoundException('Сотрудник не найден');
    }

    const task = await this.prisma.task.create({
      data: {
        projectId: project.id,
        creatorId: actor.sub,
        assigneeId: dto.assigneeId || null,
        roadmapStageId: item.stageId,
        roadmapItemId: item.id,
        planMonth: dto.planMonth,
        title: item.title,
        description: item.stage.title,
        plannedHours: dto.plannedHours ?? item.hours,
        deadline: dto.dueDate ? new Date(dto.dueDate) : monthEndDate(dto.planMonth),
        lifecycleStatus: TaskLifecycleStatus.PLANNED,
        isInReport: true,
      },
    });

    return {
      id: task.id,
      title: task.title,
      status: task.lifecycleStatus,
      planMonth: task.planMonth,
      roadmapItemId: task.roadmapItemId,
      roadmapStageId: task.roadmapStageId,
    };
  }

  async applyMonthlyPlan(actor: AuthPayload, id: string, dto: ApplyMonthlyPlanDto) {
    if (dto.monthlyPlanId) {
      const res = await this.loadPlanTemplate(actor, id, {
        planTemplateId: dto.monthlyPlanId,
        planMonth: dto.month,
      });
      return { createdCount: res.createdCount };
    }
    const project = await this.ownedProject(actor, id, 'project.update');
    await this.ensureProjectRoadmapItems(project.id);
    const targetMonth = monthDate(dto.month);
    const monthlyPlan = await this.prisma.projectMonthlyPlan.findFirst({
      where: { projectId: project.id, periodMonth: targetMonth },
    });
    if (monthlyPlan) {
      const res = await this.loadPlanTemplate(actor, id, {
        planTemplateId: monthlyPlan.id,
        planMonth: dto.month,
      });
      return { createdCount: res.createdCount };
    }
    const stages = await this.prisma.projectRoadmapStage.findMany({
      where: { projectId: project.id, periodMonth: targetMonth },
      orderBy: { sortOrder: 'asc' },
      include: { roadmapItems: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] } },
    });
    let createdCount = 0;
    for (const stage of stages) {
      for (const item of stage.roadmapItems) {
        await this.prisma.task.create({
          data: {
            projectId: project.id,
            roadmapStageId: stage.id,
            roadmapItemId: item.id,
            planMonth: dto.month,
            creatorId: actor.sub,
            title: item.title,
            description: stage.title,
            plannedHours: item.hours,
            deadline: monthEndDate(dto.month),
            lifecycleStatus: TaskLifecycleStatus.PLANNED,
            isInReport: true,
          },
        });
        createdCount += 1;
      }
    }
    return { createdCount };
  }

  private matchRoadmapItem(
    roadmapItems: Array<{ id: string; stageId: string; sourceTemplateItemId: string | null; title: string }>,
    candidate: { roadmapItemId?: string | null; roadmapTaskTemplateId?: string | null; title: string },
  ) {
    if (candidate.roadmapItemId) {
      const byId = roadmapItems.find((ri) => ri.id === candidate.roadmapItemId);
      if (byId) return byId;
    }
    if (candidate.roadmapTaskTemplateId) {
      const bySource = roadmapItems.find((ri) => ri.sourceTemplateItemId === candidate.roadmapTaskTemplateId);
      if (bySource) return bySource;
    }
    const normalizedTitle = candidate.title.trim().toLowerCase();
    return roadmapItems.find((ri) => ri.title.trim().toLowerCase() === normalizedTitle) ?? null;
  }

  private async resolveOrCreateStage(projectId: string, stageId?: string, newStageTitle?: string) {
    if (stageId) {
      const found = await this.prisma.projectRoadmapStage.findFirst({
        where: { id: stageId, projectId },
        select: { id: true, title: true },
      });
      if (!found) throw new NotFoundException('Направление дорожной карты не найдено');
      return found;
    }
    const firstExisting = await this.prisma.projectRoadmapStage.findFirst({
      where: { projectId },
      orderBy: [{ monthIndex: 'asc' }, { sortOrder: 'asc' }],
      select: { id: true, title: true },
    });
    if (firstExisting && !newStageTitle?.trim()) return firstExisting;
    const lastStage = await this.prisma.projectRoadmapStage.aggregate({
      where: { projectId },
      _max: { monthIndex: true, sortOrder: true },
    });
    return this.prisma.projectRoadmapStage.create({
      data: {
        projectId,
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
      where: { projectId },
      include: { _count: { select: { roadmapItems: true } } },
    });
    for (const stage of stages) {
      if (stage._count.roadmapItems > 0 || !Array.isArray(stage.items) || !stage.items.length) continue;
      const rawItems = stage.items as Array<{ roadmapTaskTemplateId?: string | null; title?: string; hours?: number; role?: string }>;
      for (let idx = 0; idx < rawItems.length; idx++) {
        const raw = rawItems[idx];
        if (!raw?.title) continue;
        const createdItem = await this.prisma.projectRoadmapItem.create({
          data: {
            projectId,
            stageId: stage.id,
            sourceTemplateItemId: raw.roadmapTaskTemplateId ?? null,
            title: raw.title,
            hours: Number(raw.hours) || 0,
            role: raw.role ?? 'seo',
            sortOrder: idx + 1,
          },
        });
        await this.prisma.task.updateMany({
          where: {
            projectId,
            roadmapStageId: stage.id,
            roadmapItemId: null,
            title: raw.title,
          },
          data: { roadmapItemId: createdItem.id },
        });
      }
    }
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

  /** Копирует этапы дорожной карты в автономные ProjectRoadmapStage/Item и разворачивает задачи 1-го месяца. */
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
        if (stage.monthIndex === firstMonth) {
          await tx.task.create({
            data: {
              projectId,
              roadmapStageId: createdStage.id,
              roadmapItemId: createdItem.id,
              planMonth: planMonthStr,
              creatorId: actor.sub,
              title: work.title,
              description: stage.title,
              plannedHours: work.defaultHours,
              deadline: planMonthStr ? monthEndDate(planMonthStr) : null,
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
