import { throwIfForeignKeyConflict } from '../common/helpers';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { BriefFieldType, Prisma } from '@prisma/client';
import { AuthPayload } from '../auth/auth.types';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { assertCan } from '../access';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateWorkflowDto,
  MonthlyPlanDto,
  MonthlyPlanItemDto,
  RoadmapDto,
  SaveBriefDto,
  StageDto,
  TypeDto,
  UpdateStageDto,
  UpdateWorkDto,
  WorkDto,
  WorkflowDto,
} from './dto';

const COLORS = ['violet', 'emerald', 'blue', 'amber', 'cyan', 'rose'] as const;

function marker(value?: string | null): (typeof COLORS)[number] {
  return COLORS.includes(value as (typeof COLORS)[number]) ? (value as (typeof COLORS)[number]) : 'violet';
}

function hours(value: Prisma.Decimal): number {
  return Number(value);
}

@Injectable()
export class TemplatesService {
  constructor(private readonly prisma: PrismaService) {}

  async types(actor: AuthPayload) {
    assertCan(actor, 'directory.view');
    const rows = await this.prisma.projectType.findMany({
      where: { companyId: actor.companyId },
      orderBy: { name: 'asc' },
      include: { _count: { select: { roadmaps: true, projects: true, monthlyPlans: true } } },
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description ?? '',
      color: marker(row.color),
      roadmaps: row._count.roadmaps,
      plans: row._count.monthlyPlans,
      projects: row._count.projects,
    }));
  }

  async createType(actor: AuthPayload, dto: TypeDto) {
    assertCan(actor, 'templates.manage');
    const color = marker(dto.color);
    const row = await this.prisma.projectType.create({
      data: {
        companyId: actor.companyId,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        color,
      },
    });
    return { id: row.id, name: row.name, description: row.description ?? '', color: marker(row.color) };
  }

  async updateType(actor: AuthPayload, id: string, dto: TypeDto) {
    assertCan(actor, 'templates.manage');
    await this.ownedType(actor.companyId, id);
    const row = await this.prisma.projectType.update({
      where: { id },
      data: {
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        ...(dto.color ? { color: marker(dto.color) } : {}),
      },
    });
    return { id: row.id, name: row.name, description: row.description ?? '', color: marker(row.color) };
  }

  async deleteType(actor: AuthPayload, id: string) {
    assertCan(actor, 'templates.manage');
    await this.ownedType(actor.companyId, id);
    try {
      await this.prisma.projectType.delete({ where: { id } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new BadRequestException('Тип проекта привязан к существующим записям и не может быть удалён');
      }
      throw error;
    }
    return { id };
  }

  async duplicateType(actor: AuthPayload, id: string) {
    assertCan(actor, 'templates.manage');
    const source = await this.ownedType(actor.companyId, id);
    return this.createType(actor, {
      name: source.name + ' (копия)', color: source.color, description: source.description ?? undefined,
    });
  }

  async roadmaps(actor: AuthPayload) {
    assertCan(actor, 'directory.view');
    const rows = await this.prisma.roadmapTemplate.findMany({
      where: { projectType: { companyId: actor.companyId } },
      orderBy: { createdAt: 'asc' },
      include: {
        stages: { orderBy: { sortOrder: 'asc' }, include: { tasks: { orderBy: { sortOrder: 'asc' } } } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      type: row.projectTypeId,
      name: row.name,
      directions: row.stages.map((stage) => ({
        id: stage.id,
        name: stage.title,
        monthIndex: stage.monthIndex,
        sortOrder: stage.sortOrder,
        works: stage.tasks.map((work) => ({
          id: work.id,
          title: work.title,
          hours: hours(work.defaultHours),
          role: work.assigneeRole ?? 'seo',
        })),
      })),
    }));
  }

  async createRoadmap(actor: AuthPayload, dto: RoadmapDto) {
    assertCan(actor, 'templates.manage');
    await this.ownedType(actor.companyId, dto.projectTypeId);
    const row = await this.prisma.roadmapTemplate.create({
      data: { projectTypeId: dto.projectTypeId, name: dto.name.trim() },
    });
    return { id: row.id, type: row.projectTypeId, name: row.name, directions: [] };
  }

  async updateRoadmap(actor: AuthPayload, id: string, dto: RoadmapDto) {
    assertCan(actor, 'templates.manage');
    await this.ownedRoadmap(actor.companyId, id);
    await this.ownedType(actor.companyId, dto.projectTypeId);
    const row = await this.prisma.roadmapTemplate.update({
      where: { id },
      data: { name: dto.name.trim(), projectTypeId: dto.projectTypeId },
    });
    return { id: row.id, type: row.projectTypeId, name: row.name };
  }

  async deleteRoadmap(actor: AuthPayload, id: string) {
    assertCan(actor, 'templates.manage');
    await this.ownedRoadmap(actor.companyId, id);
    await this.prisma.roadmapTemplate.delete({ where: { id } });
    return { id };
  }

  async duplicateRoadmap(actor: AuthPayload, id: string) {
    assertCan(actor, 'templates.manage');
    const source = await this.prisma.roadmapTemplate.findFirst({
      where: { id, projectType: { companyId: actor.companyId } },
      include: { stages: { orderBy: { sortOrder: 'asc' }, include: { tasks: { orderBy: { sortOrder: 'asc' } } } } },
    });
    if (!source) throw new NotFoundException('Дорожная карта не найдена');
    const copy = await this.prisma.roadmapTemplate.create({
      data: {
        projectTypeId: source.projectTypeId,
        name: `${source.name} (копия)`,
        stages: {
          create: source.stages.map((stage) => ({
            monthIndex: stage.monthIndex,
            title: stage.title,
            sortOrder: stage.sortOrder,
            tasks: {
              create: stage.tasks.map((work) => ({
                title: work.title,
                defaultHours: work.defaultHours,
                assigneeRole: work.assigneeRole,
                sortOrder: work.sortOrder,
              })),
            },
          })),
        },
      },
      include: { stages: { orderBy: { sortOrder: 'asc' }, include: { tasks: { orderBy: { sortOrder: 'asc' } } } } },
    });
    return {
      id: copy.id,
      type: copy.projectTypeId,
      name: copy.name,
      directions: copy.stages.map((stage) => ({
        id: stage.id,
        name: stage.title,
        monthIndex: stage.monthIndex,
        sortOrder: stage.sortOrder,
        works: stage.tasks.map((work) => ({
          id: work.id,
          title: work.title,
          hours: hours(work.defaultHours),
          role: work.assigneeRole ?? 'seo',
        })),
      })),
    };
  }

  async addStage(actor: AuthPayload, roadmapId: string, dto: StageDto) {
    assertCan(actor, 'templates.manage');
    await this.ownedRoadmap(actor.companyId, roadmapId);
    const last = await this.prisma.roadmapStageTemplate.aggregate({
      where: { templateId: roadmapId },
      _max: { sortOrder: true, monthIndex: true },
    });
    const nextOrder = dto.sortOrder ?? (last._max.sortOrder ?? 0) + 1;
    const stage = await this.prisma.roadmapStageTemplate.create({
      data: {
        templateId: roadmapId,
        title: dto.title.trim(),
        monthIndex: dto.monthIndex ?? (last._max.monthIndex ?? 0) + 1,
        sortOrder: nextOrder,
      },
    });
    return { id: stage.id, name: stage.title, monthIndex: stage.monthIndex, sortOrder: stage.sortOrder, works: [] };
  }

  async duplicateStage(actor: AuthPayload, id: string) {
    assertCan(actor, 'templates.manage');
    return this.prisma.$transaction(async (tx) => {
      const source = await tx.roadmapStageTemplate.findFirst({
        where: { id, template: { projectType: { companyId: actor.companyId } } },
        include: { tasks: { select: { title: true, defaultHours: true, assigneeRole: true, sortOrder: true } } },
      });
      if (!source) throw new NotFoundException('Этап не найден');
      const order = await tx.roadmapStageTemplate.aggregate({ where: { templateId: source.templateId }, _max: { sortOrder: true } });
      return tx.roadmapStageTemplate.create({
        data: { templateId: source.templateId, title: source.title + ' (копия)', monthIndex: source.monthIndex,
          sortOrder: (order._max.sortOrder ?? 0) + 1, tasks: { create: source.tasks } },
        select: { id: true },
      });
    });
  }

  async updateStage(actor: AuthPayload, id: string, dto: UpdateStageDto) {
    assertCan(actor, 'templates.manage');
    const current = await this.prisma.roadmapStageTemplate.findFirst({
      where: { id, template: { projectType: { companyId: actor.companyId } } },
      include: { tasks: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!current) throw new NotFoundException('Направление не найдено');
    const updated = await this.prisma.roadmapStageTemplate.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.monthIndex !== undefined ? { monthIndex: dto.monthIndex } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
      include: { tasks: { orderBy: { sortOrder: 'asc' } } },
    });
    return {
      id: updated.id,
      name: updated.title,
      monthIndex: updated.monthIndex,
      sortOrder: updated.sortOrder,
      works: updated.tasks.map((work) => ({
        id: work.id,
        title: work.title,
        hours: hours(work.defaultHours),
        role: work.assigneeRole ?? 'seo',
      })),
    };
  }

  async deleteStage(actor: AuthPayload, id: string) {
    assertCan(actor, 'templates.manage');
    const stage = await this.prisma.roadmapStageTemplate.findFirst({
      where: { id, template: { projectType: { companyId: actor.companyId } } },
    });
    if (!stage) throw new NotFoundException('Направление не найдено');
    await this.prisma.roadmapStageTemplate.delete({ where: { id } });
    return { id };
  }

  async addWork(actor: AuthPayload, stageId: string, dto: WorkDto) {
    assertCan(actor, 'templates.manage');
    const stage = await this.prisma.roadmapStageTemplate.findFirst({
      where: { id: stageId, template: { projectType: { companyId: actor.companyId } } },
    });
    if (!stage) throw new NotFoundException('Направление не найдено');
    const last = await this.prisma.roadmapTaskTemplate.aggregate({ where: { stageId }, _max: { sortOrder: true } });
    const work = await this.prisma.roadmapTaskTemplate.create({
      data: {
        stageId,
        title: dto.title.trim(),
        defaultHours: dto.hours ?? 0,
        assigneeRole: dto.role ?? 'seo',
        sortOrder: (last._max.sortOrder ?? 0) + 1,
      },
    });
    return { id: work.id, title: work.title, hours: hours(work.defaultHours), role: work.assigneeRole ?? 'seo' };
  }

  async updateWork(actor: AuthPayload, id: string, dto: UpdateWorkDto) {
    assertCan(actor, 'templates.manage');
    const current = await this.prisma.roadmapTaskTemplate.findFirst({
      where: { id, stage: { template: { projectType: { companyId: actor.companyId } } } },
      include: { stage: { select: { templateId: true } } },
    });
    if (!current) throw new NotFoundException('Работа не найдена');
    let nextStageId = current.stageId;
    if (dto.stageId && dto.stageId !== current.stageId) {
      const targetStage = await this.prisma.roadmapStageTemplate.findFirst({
        where: { id: dto.stageId, templateId: current.stage.templateId },
      });
      if (!targetStage) throw new NotFoundException('Целевое направление не найдено в этой карте');
      nextStageId = targetStage.id;
    }
    const work = await this.prisma.roadmapTaskTemplate.update({
      where: { id },
      data: {
        stageId: nextStageId,
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.hours !== undefined ? { defaultHours: dto.hours } : {}),
        ...(dto.role !== undefined ? { assigneeRole: dto.role } : {}),
      },
    });
    return {
      id: work.id,
      stageId: work.stageId,
      title: work.title,
      hours: hours(work.defaultHours),
      role: work.assigneeRole ?? 'seo',
    };
  }

  async deleteWork(actor: AuthPayload, id: string) {
    assertCan(actor, 'templates.manage');
    const work = await this.prisma.roadmapTaskTemplate.findFirst({
      where: { id, stage: { template: { projectType: { companyId: actor.companyId } } } },
    });
    if (!work) throw new NotFoundException('Работа не найдена');
    await this.prisma.roadmapTaskTemplate.delete({ where: { id } });
    return { id };
  }

  async duplicateWork(actor: AuthPayload, id: string) {
    assertCan(actor, 'templates.manage');
    return this.prisma.$transaction(async (tx) => {
      const source = await tx.roadmapTaskTemplate.findFirst({
        where: { id, stage: { template: { projectType: { companyId: actor.companyId } } } },
      });
      if (!source) throw new NotFoundException('Работа не найдена');
      const order = await tx.roadmapTaskTemplate.aggregate({ where: { stageId: source.stageId }, _max: { sortOrder: true } });
      return tx.roadmapTaskTemplate.create({
        data: { stageId: source.stageId, title: source.title + ' (копия)', defaultHours: source.defaultHours,
          assigneeRole: source.assigneeRole, sortOrder: (order._max.sortOrder ?? 0) + 1 },
        select: { id: true },
      });
    });
  }

  async plans(actor: AuthPayload) {
    assertCan(actor, 'directory.view');
    const rows = await this.prisma.monthlyPlanTemplate.findMany({
      where: { projectType: { companyId: actor.companyId } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        tasks: {
          orderBy: { sortOrder: 'asc' },
          include: { roadmapTaskTemplate: { include: { stage: { select: { title: true } } } } },
        },
      },
    });
    const monthByType = new Map<string, number>();
    return rows.map((row) => {
      const month = (monthByType.get(row.projectTypeId) ?? 0) + 1;
      monthByType.set(row.projectTypeId, month);
      return this.presentPlan(row, month);
    });
  }

  async createPlan(actor: AuthPayload, dto: MonthlyPlanDto) {
    assertCan(actor, 'templates.manage');
    await this.ownedType(actor.companyId, dto.projectTypeId);
    if (!dto.items.length) throw new BadRequestException('Добавьте в план хотя бы одну задачу');
    const validIds = await this.validatePlanItems(actor.companyId, dto.projectTypeId, dto.items);
    const last = await this.prisma.monthlyPlanTemplate.aggregate({
      where: { projectTypeId: dto.projectTypeId },
      _max: { sortOrder: true },
    });
    const created = await this.prisma.monthlyPlanTemplate.create({
      data: {
        projectTypeId: dto.projectTypeId,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        sortOrder: (last._max.sortOrder ?? 0) + 1,
        tasks: {
          create: dto.items.map((item, idx) => ({
            roadmapTaskTemplateId: item.roadmapTaskTemplateId && validIds.has(item.roadmapTaskTemplateId)
              ? item.roadmapTaskTemplateId
              : null,
            title: item.title.trim(),
            defaultHours: item.hours ?? 0,
            assigneeRole: item.role ?? 'seo',
            sortOrder: idx + 1,
          })),
        },
      },
      include: {
        tasks: {
          orderBy: { sortOrder: 'asc' },
          include: { roadmapTaskTemplate: { include: { stage: { select: { title: true } } } } },
        },
      },
    });
    const countInType = await this.prisma.monthlyPlanTemplate.count({ where: { projectTypeId: dto.projectTypeId } });
    return this.presentPlan(created, countInType);
  }

  async updatePlan(actor: AuthPayload, id: string, dto: MonthlyPlanDto) {
    assertCan(actor, 'templates.manage');
    await this.ownedPlan(actor.companyId, id);
    await this.ownedType(actor.companyId, dto.projectTypeId);
    if (!dto.items.length) throw new BadRequestException('Добавьте в план хотя бы одну задачу');
    const validIds = await this.validatePlanItems(actor.companyId, dto.projectTypeId, dto.items);
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.monthlyPlanTaskTemplate.deleteMany({ where: { planId: id } });
      return tx.monthlyPlanTemplate.update({
        where: { id },
        data: {
          projectTypeId: dto.projectTypeId,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          tasks: {
            create: dto.items.map((item, idx) => ({
              roadmapTaskTemplateId: item.roadmapTaskTemplateId && validIds.has(item.roadmapTaskTemplateId)
                ? item.roadmapTaskTemplateId
                : null,
              title: item.title.trim(),
              defaultHours: item.hours ?? 0,
              assigneeRole: item.role ?? 'seo',
              sortOrder: idx + 1,
            })),
          },
        },
        include: {
          tasks: {
            orderBy: { sortOrder: 'asc' },
            include: { roadmapTaskTemplate: { include: { stage: { select: { title: true } } } } },
          },
        },
      });
    });
    return this.presentPlan(updated);
  }

  async duplicatePlan(actor: AuthPayload, id: string) {
    assertCan(actor, 'templates.manage');
    const source = await this.prisma.monthlyPlanTemplate.findFirst({
      where: { id, projectType: { companyId: actor.companyId } },
      include: { tasks: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!source) throw new NotFoundException('Месячный план не найден');
    const last = await this.prisma.monthlyPlanTemplate.aggregate({
      where: { projectTypeId: source.projectTypeId },
      _max: { sortOrder: true },
    });
    const copy = await this.prisma.monthlyPlanTemplate.create({
      data: {
        projectTypeId: source.projectTypeId,
        name: `${source.name} (копия)`,
        description: source.description,
        sortOrder: (last._max.sortOrder ?? 0) + 1,
        tasks: {
          create: source.tasks.map((task, idx) => ({
            roadmapTaskTemplateId: task.roadmapTaskTemplateId,
            title: task.title,
            defaultHours: task.defaultHours,
            assigneeRole: task.assigneeRole,
            sortOrder: idx + 1,
          })),
        },
      },
      include: {
        tasks: {
          orderBy: { sortOrder: 'asc' },
          include: { roadmapTaskTemplate: { include: { stage: { select: { title: true } } } } },
        },
      },
    });
    const countInType = await this.prisma.monthlyPlanTemplate.count({ where: { projectTypeId: source.projectTypeId } });
    return this.presentPlan(copy, countInType);
  }

  async deletePlan(actor: AuthPayload, id: string) {
    assertCan(actor, 'templates.manage');
    await this.ownedPlan(actor.companyId, id);
    await this.prisma.monthlyPlanTemplate.delete({ where: { id } });
    return { id };
  }

  async addPlanItem(actor: AuthPayload, planId: string, dto: MonthlyPlanItemDto) {
    assertCan(actor, 'templates.manage');
    const plan = await this.ownedPlan(actor.companyId, planId);
    const validIds = await this.validatePlanItems(actor.companyId, plan.projectTypeId, [dto]);
    const last = await this.prisma.monthlyPlanTaskTemplate.aggregate({ where: { planId }, _max: { sortOrder: true } });
    const row = await this.prisma.monthlyPlanTaskTemplate.create({
      data: {
        planId,
        roadmapTaskTemplateId: dto.roadmapTaskTemplateId && validIds.has(dto.roadmapTaskTemplateId)
          ? dto.roadmapTaskTemplateId
          : null,
        title: dto.title.trim(),
        defaultHours: dto.hours ?? 0,
        assigneeRole: dto.role ?? 'seo',
        sortOrder: (last._max.sortOrder ?? 0) + 1,
      },
      include: { roadmapTaskTemplate: { include: { stage: { select: { title: true } } } } },
    });
    return {
      id: row.id,
      roadmapTaskTemplateId: row.roadmapTaskTemplateId,
      dir: row.roadmapTaskTemplate?.stage.title ?? null,
      title: row.title,
      role: row.assigneeRole ?? 'seo',
      hours: hours(row.defaultHours),
    };
  }

  async deletePlanItem(actor: AuthPayload, id: string) {
    assertCan(actor, 'templates.manage');
    const item = await this.prisma.monthlyPlanTaskTemplate.findFirst({
      where: { id, plan: { projectType: { companyId: actor.companyId } } },
    });
    if (!item) throw new NotFoundException('Задача плана не найдена');
    await this.prisma.monthlyPlanTaskTemplate.delete({ where: { id } });
    return { id };
  }

  private presentPlan(
    row: {
      id: string;
      projectTypeId: string;
      name: string;
      description: string | null;
      sortOrder: number;
      tasks: {
        id: string;
        roadmapTaskTemplateId: string | null;
        title: string;
        defaultHours: Prisma.Decimal;
        assigneeRole: string | null;
        roadmapTaskTemplate?: { stage: { title: string } } | null;
      }[];
    },
    month?: number,
  ) {
    return {
      id: row.id,
      type: row.projectTypeId,
      name: row.name,
      desc: row.description ?? '',
      month: month ?? row.sortOrder,
      rows: row.tasks.map((task) => ({
        id: task.id,
        roadmapTaskTemplateId: task.roadmapTaskTemplateId,
        dir: task.roadmapTaskTemplate?.stage.title ?? null,
        title: task.title,
        role: task.assigneeRole ?? 'seo',
        hours: hours(task.defaultHours),
      })),
    };
  }

  private async validatePlanItems(companyId: string, projectTypeId: string, items: MonthlyPlanItemDto[]) {
    const ids = items.map((item) => item.roadmapTaskTemplateId).filter((id): id is string => !!id);
    if (!ids.length) return new Set<string>();
    const found = await this.prisma.roadmapTaskTemplate.findMany({
      where: { id: { in: ids }, stage: { template: { projectTypeId, projectType: { companyId } } } },
      select: { id: true },
    });
    if (found.length !== new Set(ids).size) {
      throw new BadRequestException('Выбранная работа не относится к дорожной карте этого типа проекта');
    }
    return new Set(found.map((item) => item.id));
  }

  private async ownedPlan(companyId: string, id: string) {
    const row = await this.prisma.monthlyPlanTemplate.findFirst({
      where: { id, projectType: { companyId } },
    });
    if (!row) throw new NotFoundException('Месячный план не найден');
    return row;
  }

  private async ownedType(companyId: string, id: string) {
    const row = await this.prisma.projectType.findFirst({ where: { id, companyId } });
    if (!row) throw new NotFoundException('Тип проекта не найден');
    return row;
  }

  private async ownedRoadmap(companyId: string, id: string) {
    const row = await this.prisma.roadmapTemplate.findFirst({
      where: { id, projectType: { companyId } },
    });
    if (!row) throw new NotFoundException('Дорожная карта не найдена');
    return row;
  }

  async workflows(actor: AuthPayload) {
    assertCan(actor, 'directory.view');
    const rows = await this.prisma.workflowCategory.findMany({
      where: { companyId: actor.companyId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { statuses: { orderBy: { sortOrder: 'asc' } } },
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      title: row.name,
      color: row.color,
      sortOrder: row.sortOrder,
      statuses: row.statuses.map((s) => s.name),
      statusItems: row.statuses.map((s) => ({
        id: s.id,
        name: s.name,
        sortOrder: s.sortOrder,
        isInitial: s.isInitial,
        isDone: s.isDone,
      })),
    }));
  }

  async createWorkflow(actor: AuthPayload, dto: CreateWorkflowDto) {
    assertCan(actor, 'workflows.manage');
    const name = (dto.title ?? dto.name)?.trim();
    if (!name) throw new BadRequestException('Укажите название процесса');
    const statuses = dto.statuses?.map((s) => s.trim()).filter(Boolean) ?? ['В работе', 'Готово'];
    if (statuses.length < 2) throw new BadRequestException('В процессе нужно минимум два статуса');
    if (new Set(statuses).size !== statuses.length) throw new BadRequestException('Названия статусов должны быть различимы');
    const last = await this.prisma.workflowCategory.aggregate({
      where: { companyId: actor.companyId },
      _max: { sortOrder: true },
    });
    const created = await this.prisma.workflowCategory.create({
      data: {
        companyId: actor.companyId,
        name,
        color: dto.color?.trim() || '#0ea5e9',
        sortOrder: dto.sortOrder ?? (last._max.sortOrder ?? -1) + 1,
        statuses: {
          create: statuses.map((statusName, idx) => ({
            name: statusName,
            sortOrder: idx,
            isInitial: idx === 0,
            isDone: idx === statuses.length - 1,
          })),
        },
      },
      include: { statuses: { orderBy: { sortOrder: 'asc' } } },
    });
    return {
      id: created.id,
      name: created.name,
      title: created.name,
      color: created.color,
      sortOrder: created.sortOrder,
      statuses: created.statuses.map((s) => s.name),
    };
  }

  async updateWorkflow(actor: AuthPayload, id: string, dto: WorkflowDto) {
    assertCan(actor, 'workflows.manage');
    const current = await this.prisma.workflowCategory.findFirst({
      where: { companyId: actor.companyId, OR: [{ id }, { name: id }] },
    });
    if (!current) throw new NotFoundException('Бизнес-процесс не найден');

    const nextName = (dto.title ?? dto.name)?.trim();
    const cleaned = dto.statuses ? dto.statuses.map((s) => s.trim()).filter(Boolean) : undefined;
    if (cleaned && cleaned.length < 2) {
      throw new BadRequestException('В процессе нужно минимум два статуса');
    }

    if (cleaned && new Set(cleaned).size !== cleaned.length) {
      throw new BadRequestException('Названия статусов должны быть различимы');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (cleaned) {
        await tx.$queryRaw`SELECT id FROM "WorkflowCategory" WHERE id = ${current.id} FOR UPDATE`;
        const existing = await tx.workflowStatus.findMany({ where: { categoryId: current.id } });
        const byName = new Map(existing.map((status) => [status.name, status]));
        if (byName.size !== existing.length) {
          throw new BadRequestException('У существующих статусов совпадают названия, требуется явное переназначение');
        }
        try {
          await tx.workflowStatus.deleteMany({ where: { categoryId: current.id, name: { notIn: cleaned } } });
        } catch (error) {
          throwIfForeignKeyConflict(error, 'Статус используется в задаче и требует явного переназначения');
          throw error;
        }
        for (const [sortOrder, name] of cleaned.entries()) {
          const data = { sortOrder, isInitial: sortOrder === 0, isDone: sortOrder === cleaned.length - 1 };
          const match = byName.get(name);
          if (match) {
            await tx.workflowStatus.update({ where: { id: match.id }, data });
          } else {
            await tx.workflowStatus.create({ data: { ...data, categoryId: current.id, name } });
          }
        }
      }
      return tx.workflowCategory.update({
        where: { id: current.id },
        data: {
          ...(nextName ? { name: nextName } : {}),
          ...(dto.color !== undefined ? { color: dto.color.trim() || current.color } : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        },
        include: { statuses: { orderBy: { sortOrder: 'asc' } } },
      });
    });
    return {
      id: updated.id,
      name: updated.name,
      title: updated.name,
      color: updated.color,
      sortOrder: updated.sortOrder,
      statuses: updated.statuses.map((s) => s.name),
    };
  }

  async deleteWorkflow(actor: AuthPayload, id: string) {
    assertCan(actor, 'workflows.manage');
    const current = await this.prisma.workflowCategory.findFirst({
      where: { companyId: actor.companyId, id },
    });
    if (!current) throw new NotFoundException('Бизнес-процесс не найден');
    try {
      await this.prisma.workflowCategory.delete({ where: { id: current.id } });
    } catch (error) {
      throwIfForeignKeyConflict(error, 'Бизнес-процесс используется в задаче и требует явного переназначения');
      throw error;
    }
    return { id: current.id };
  }

  async duplicateWorkflow(actor: AuthPayload, id: string) {
    assertCan(actor, 'workflows.manage');
    return this.prisma.$transaction(async (tx) => {
      const source = await tx.workflowCategory.findFirst({
        where: { id, companyId: actor.companyId },
        include: { statuses: { select: { name: true, sortOrder: true, isInitial: true, isDone: true } } },
      });
      if (!source) throw new NotFoundException('Бизнес-процесс не найден');
      const order = await tx.workflowCategory.aggregate({ where: { companyId: actor.companyId }, _max: { sortOrder: true } });
      return tx.workflowCategory.create({
        data: { companyId: actor.companyId, name: source.name + ' (копия)', color: source.color,
          sortOrder: (order._max.sortOrder ?? -1) + 1, statuses: { create: source.statuses } },
        select: { id: true },
      });
    });
  }

  async briefTemplates(actor: AuthPayload) {
    assertCan(actor, 'directory.view');
    return this.prisma.briefTemplate.findMany({
      where: { companyId: actor.companyId, archivedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, title: true },
    });
  }

  async brief(actor: AuthPayload, id?: string) {
    assertCan(actor, 'directory.view');
    const row = await this.prisma.briefTemplate.findFirst({
      where: { companyId: actor.companyId, archivedAt: null, ...(id ? { id } : { questions: { some: {} } }) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: { questions: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
    });
    if (id && !row) throw new NotFoundException('Шаблон брифа не найден');
    return row ? this.presentBrief(row) : { id: null, title: '', questions: [] };
  }

  async saveBrief(actor: AuthPayload, dto: SaveBriefDto, id?: string, create = false) {
    const title = dto.title?.trim();
    const questions = dto.questions.map((item, idx) => ({
      question: item.question.trim(), description: item.description?.trim() || null,
      fieldType: item.fieldType, options: item.options?.map((o) => o.trim()).filter(Boolean) ?? [],
      sortOrder: idx, isRequired: Boolean(item.isRequired),
    }));
    if (questions.some((item) => !item.question || (item.fieldType !== 'TEXT' && !item.options.length))) {
      throw new BadRequestException('Заполните вопрос и допустимые варианты ответа');
    }
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      assertCan(await currentActor(tx, actor), 'brief.manage');
      const current = create ? null : await tx.briefTemplate.findFirst({
        where: { companyId: actor.companyId, archivedAt: null, ...(id && { id }) },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      if (id && !current) throw new NotFoundException('Шаблон брифа не найден');
      const include = { questions: { orderBy: { sortOrder: 'asc' as const } } };
      if (current) {
        await tx.briefQuestionTemplate.deleteMany({ where: { briefTemplateId: current.id } });
        const updated = await tx.briefTemplate.update({ where: { id: current.id }, include,
          data: { ...(title && { title }), questions: { create: questions } },
        });
        return this.presentBrief(updated);
      }
      const created = await tx.briefTemplate.create({ include,
        data: { companyId: actor.companyId, title: title || 'Шаблон брифа агентства', questions: { create: questions } },
      });
      return this.presentBrief(created);
    });
  }

  async duplicateBrief(actor: AuthPayload, id: string) {
    const source = await this.brief(actor, id);
    return this.saveBrief(actor, { title: source.title + ' (копия)', questions: source.questions }, undefined, true);
  }

  async archiveBrief(actor: AuthPayload, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      assertCan(await currentActor(tx, actor), 'brief.manage');
      const saved = await tx.briefTemplate.updateMany({
        where: { id, companyId: actor.companyId, archivedAt: null }, data: { archivedAt: new Date() },
      });
      if (!saved.count) throw new NotFoundException('Шаблон брифа не найден');
      return { id };
    });
  }

  private presentBrief(row: {
    id: string;
    title: string;
    questions: Array<{
      id: string;
      question: string;
      description: string | null;
      fieldType: BriefFieldType;
      options: Prisma.JsonValue | null;
      isRequired: boolean;
    }>;
  }) {
    return {
      id: row.id,
      title: row.title,
      questions: row.questions.map((q) => {
        const opts = Array.isArray(q.options) ? q.options.filter((item): item is string => typeof item === 'string') : [];
        return {
          id: q.id,
          question: q.question,
          description: q.description ?? '',
          fieldType: q.fieldType === BriefFieldType.SELECT ? BriefFieldType.RADIO : q.fieldType,
          options: opts,
          isRequired: q.isRequired,
        };
      }),
    };
  }
}
