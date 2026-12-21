import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { can, canDeactivateRole, canGrantRole } from '@crm/access';
import { Prisma, TaskLifecycleStatus } from '@prisma/client';
import bcrypt from 'bcrypt';
import { AccountTokensService } from '../auth/account-tokens.service';
import { minute } from '../auth/auth-config';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min, ValidateIf } from 'class-validator';
import { AuthPayload } from '../auth/auth.types';
import { WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { toDbRole } from '../auth/role-map';
import { accessRole, assertCan } from '../access';
import { BillingService, countsAsStaff } from '../billing/billing.service';
import { projectWhere, taskViewWhere } from '../object-access';
import { PrismaService } from '../prisma/prisma.service';

import { StrictAuthInput } from '../auth/input-validation';

export class UpdateMemberDto extends StrictAuthInput {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  role?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(80)
  department?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  hourlyRate?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  monthlyHoursQuota?: number | null;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(80)
  clientId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  isActive?: boolean;

  @ValidateIf((_, value) => value !== undefined)
  @IsIn(['active', 'inactive', 'blocked'])
  accessState?: 'active' | 'inactive' | 'blocked';
}

class TransferOwnershipDto extends StrictAuthInput {
  @IsString()
  @MaxLength(80)
  userId!: string;

  @IsString()
  @MaxLength(32)
  previousOwnerRole!: string;

  @IsString()
  @MaxLength(128)
  currentPassword!: string;
}

function accessState(member: { blockedAt: Date | null; isActive: boolean }) {
  return member.blockedAt ? 'blocked' : member.isActive ? 'active' : 'inactive';
}

function internalNonOwner(role: string | null): role is 'seo_head' | 'mgr_head' | 'seo_specialist' | 'account_manager' {
  return role === 'seo_head' || role === 'mgr_head' || role === 'seo_specialist' || role === 'account_manager';
}

@Controller('api/members')
@UseGuards(WorkspaceAuthGuard)
export class MembersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: AccountTokensService,
    private readonly billing: BillingService,
  ) {}

  @Get()
  async list(@Req() req: { user: AuthPayload }, @Query('includeInactive') includeInactive?: string) {
    assertCan(req.user, 'directory.view');
    const actorRole = accessRole(req.user.role);
    const showCost = can(actorRole, 'finance.cost.view');
    const now = new Date();
    const period = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const taskScope = taskViewWhere(req.user);
    const [rows, projectMembers, tasks, time] = await Promise.all([
      this.prisma.companyMember.findMany({
        where: { companyId: req.user.companyId, role: { not: 'client' } },
        orderBy: { createdAt: 'asc' },
        include: { user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
          portalCard: { select: { id: true } } },
      }),
      this.prisma.projectMember.findMany({
        where: { project: projectWhere(req.user, 'project.view') },
        include: { project: { select: { id: true, name: true } } },
      }),
      this.prisma.task.findMany({
        where: { ...taskScope, assigneeId: { not: null } },
        select: { assigneeId: true, lifecycleStatus: true, planMonth: true, plannedHours: true },
      }),
      this.prisma.taskTimeLog.findMany({ where: { task: taskScope, loggedAt: { gte: period, lt: end } },
        select: { userId: true, loggedAt: true, hours: true },
      }),
    ]);
    const timeByMember = new Map<string, number[]>();
    const weeks = Math.ceil(new Date(end.getTime() - 86_400_000).getUTCDate() / 7);
    for (const row of time) {
      if (!row.userId) continue;
      const hours = timeByMember.get(row.userId) ?? Array<number>(weeks).fill(0);
      hours[Math.floor((row.loggedAt.getUTCDate() - 1) / 7)] += Number(row.hours);
      timeByMember.set(row.userId, hours);
    }
    const month = period.toISOString().slice(0, 7);

    return rows
      .filter((row) => (row.isActive && !row.blockedAt) || (includeInactive === '1' && canDeactivateRole(actorRole, row.role)))
      .map((row) => {
        const projects = [...new Map(projectMembers
          .filter((pm) => pm.userId === row.user.id)
          .map((pm) => [pm.project.id, pm.project] as const)).values()];
        const myTasks = tasks.filter((t) => t.assigneeId === row.user.id);
        const activeCount = myTasks.filter((t) => t.lifecycleStatus !== TaskLifecycleStatus.DONE).length;
        const doneCount = myTasks.filter((t) => t.lifecycleStatus === TaskLifecycleStatus.DONE).length;
        const weeklyHours = (timeByMember.get(row.user.id) ?? Array<number>(weeks).fill(0)).map(hours => Math.round(hours * 100) / 100);
        const spentHours = Math.round(weeklyHours.reduce((sum, hours) => sum + hours, 0) * 100) / 100;
        const plannedHours = myTasks.filter(task => task.planMonth === month).reduce((sum, task) => sum + Number(task.plannedHours), 0);
        return {
          id: row.user.id,
          name: `${row.user.firstName} ${row.user.lastName}`.trim(),
          firstName: row.user.firstName,
          lastName: row.user.lastName,
          email: row.user.email,
          phone: row.user.phone,
          role: row.role,
          clientId: showCost ? row.portalCard?.id ?? null : undefined,
          department: row.department ?? (row.role === 'account_manager' || row.role === 'mgr_head' ? 'Аккаунтинг' : row.role === 'contractor' || row.role === 'client' ? '—' : 'SEO'),
          hourlyRate: showCost && row.hourlyRate != null ? Number(row.hourlyRate) : null,
          monthlyHoursQuota: row.monthlyHoursQuota,
          isActive: row.isActive && !row.blockedAt,
          accessState: accessState(row),
          projects,
          projectsCount: projects.length,
          activeTasksCount: activeCount,
          doneTasksCount: doneCount,
          spentHours, plannedHours, weeklyHours,
        };
      });
  }

  @Patch(':userId')
  patch(@Req() req: { user: AuthPayload }, @Param('userId') userId: string, @Body() dto: UpdateMemberDto) {
    return this.saveMember(req, userId, dto);
  }

  @Put(':userId')
  put(@Req() req: { user: AuthPayload }, @Param('userId') userId: string, @Body() dto: UpdateMemberDto) {
    return this.saveMember(req, userId, dto);
  }

  @Post('transfer-ownership')
  async transferOwnership(@Req() req: { user: AuthPayload }, @Body() dto: TransferOwnershipDto) {
    await this.tokens.limit('transfer-ownership', req.user.sub, 8, 30 * minute);
    const role = toDbRole(dto.previousOwnerRole);
    if (!internalNonOwner(role) || dto.userId === req.user.sub) {
      throw new BadRequestException('Укажите сотрудника и внутреннюю роль прежнего владельца');
    }
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, req.user.companyId);
      const actor = await currentActor(tx, req.user);
      if (actor.role !== 'owner') throw new ForbiddenException();
      const user = await tx.user.findUniqueOrThrow({ where: { id: actor.sub } });
      if (!await bcrypt.compare(dto.currentPassword, user.passwordHash)) throw new ForbiddenException('Текущий пароль неверен');
      const target = await tx.companyMember.findFirst({
        where: { companyId: actor.companyId, userId: dto.userId, isActive: true, blockedAt: null, user: { blockedAt: null } },
      });
      if (!target || !internalNonOwner(target.role)) throw new BadRequestException('Выберите действующего внутреннего сотрудника');
      await tx.companyMember.update({ where: { id: target.id }, data: { role: 'owner' } });
      await tx.companyMember.update({ where: { id: actor.memberId }, data: { role } });
      await this.audit(tx, actor, target.id, 'membership.owner_transferred', { previousOwnerRole: role });
      return { ok: true };
    });
  }

  private async saveMember(req: { user: AuthPayload }, userId: string, dto: UpdateMemberDto) {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, req.user.companyId);
      const actor = await currentActor(tx, req.user);
      if (!can(actor.role, 'users.deactivate') || actor.sub === userId) throw new ForbiddenException();
      const current = await tx.companyMember.findUnique({
        where: { companyId_userId: { companyId: actor.companyId, userId } },
        include: { user: { select: { id: true, firstName: true, lastName: true, blockedAt: true } } },
      });
      if (!current) throw new NotFoundException('Сотрудник не найден');

      const role = dto.role === undefined ? current.role : toDbRole(dto.role);
      if (!role) throw new BadRequestException('Некорректная роль');
      if (role !== current.role) {
        if (!can(actor.role, 'users.assign_role') || !canGrantRole(actor.role, current.role) || !canGrantRole(actor.role, role)) {
          throw new ForbiddenException('Изменение этой роли недоступно');
        }
      }
      if (dto.clientId !== undefined && role !== 'client') {
        throw new BadRequestException('Карточка указывается только для клиентской роли');
      }
      if (role === 'client' && role !== current.role && !dto.clientId) {
        throw new BadRequestException('Выберите клиентскую карточку');
      }
      if (role === 'client' && current.role !== 'client') {
        const projectAssignment = await tx.projectMember.findFirst({
          where: {
            companyId: actor.companyId,
            userId,
            project: {
              archivedAt: null,
              trashedAt: null,
              status: { not: 'ARCHIVED' },
            },
          },
          select: { id: true },
        });
        const taskAssignment = await tx.task.findFirst({
          where: {
            companyId: actor.companyId,
            archivedAt: null,
            trashedAt: null,
            lifecycleStatus: { not: 'DONE' },
            OR: [
              { assigneeId: userId },
              { reporterId: userId },
              { assignees: { some: { userId } } },
            ],
          },
          select: { id: true },
        });
        if (projectAssignment || taskAssignment) {
          throw new ConflictException(
            'Перед выдачей клиентского доступа замените пользователя в активных назначениях',
          );
        }
      }
      const changesCard = dto.clientId !== undefined || (current.role === 'client' && role !== current.role);
      const previousCard = changesCard ? await tx.client.findFirst({
        where: { companyId: actor.companyId, portalUserId: userId }, select: { id: true },
      }) : null;
      if (changesCard && (!can(actor.role, 'users.assign_role') || !canGrantRole(actor.role, current.role))) {
        throw new ForbiddenException('Изменение клиентской привязки недоступно');
      }
      const state = dto.accessState ?? (dto.isActive === undefined ? accessState(current) : dto.isActive ? 'active' : 'inactive');
      if (dto.accessState && dto.isActive !== undefined && dto.isActive !== (state === 'active')) {
        throw new BadRequestException('Противоречивое состояние доступа');
      }
      if (state !== accessState(current)) {
        if (!canDeactivateRole(actor.role, current.role) || !canDeactivateRole(actor.role, role)) {
          throw new ForbiddenException('Изменение доступа для этой роли недоступно');
        }
        if (state === 'active' && current.user.blockedAt) throw new ForbiddenException('Глобальная учётная запись заблокирована');
      }
      const financial = dto.hourlyRate !== undefined || dto.monthlyHoursQuota !== undefined;
      if (financial && (!can(actor.role, 'finance.cost.view') || !canGrantRole(actor.role, current.role) || role === 'client')) {
        throw new ForbiddenException('Финансовые параметры недоступны');
      }
      if (
        dto.department !== undefined &&
        (current.role === 'client' ||
          role === 'client' ||
          !canGrantRole(actor.role, current.role))
      )
        throw new ForbiddenException();

      const alreadyCounted = accessState(current) === 'active' && !current.user.blockedAt && countsAsStaff(current.role);
      if (!alreadyCounted && state === 'active' && !current.user.blockedAt && countsAsStaff(role)) {
        await this.billing.assertMemberCapacity(actor.companyId, tx);
      }

      const now = new Date();
      const updated = await tx.companyMember.update({
        where: { id: current.id },
        data: {
          role, isActive: state === 'active', blockedAt: state === 'blocked' ? current.blockedAt ?? now : null,
          department: dto.department === undefined ? undefined : dto.department.trim() || null,
          hourlyRate: dto.hourlyRate,
          monthlyHoursQuota: dto.monthlyHoursQuota,
        },
      });
      if (changesCard && dto.clientId !== previousCard?.id) {
        if (previousCard) {
          await tx.client.update({ where: { id: previousCard.id }, data: { portalUserId: null } });
        }
        if (dto.clientId !== undefined) {
          const binding = await tx.client.updateMany({
            where: { id: dto.clientId, companyId: actor.companyId, portalUserId: null, archivedAt: null, trashedAt: null },
            data: { portalUserId: userId },
          });
          if (binding.count !== 1) throw new NotFoundException('Доступная клиентская карточка не найдена');
        }
      }
      if (state !== 'active' && state !== accessState(current)) {
        await tx.workspaceSession.updateMany({ where: { memberId: current.id, revokedAt: null }, data: { revokedAt: now } });
        await tx.workspaceCode.updateMany({ where: { memberId: current.id, usedAt: null }, data: { usedAt: now } });
      }
      await this.audit(tx, actor, current.id, 'membership.updated', {
        previousRole: current.role, role, previousAccess: accessState(current), access: state,
        financialFieldsUpdated: financial,
        ...(changesCard ? { previousClientId: previousCard?.id ?? null, clientId: dto.clientId ?? null } : {}),
      });
      return {
        id: current.user.id, name: [current.user.firstName, current.user.lastName].join(' ').trim(),
        role: updated.role, department: updated.department, monthlyHoursQuota: updated.monthlyHoursQuota,
        hourlyRate: can(actor.role, 'finance.cost.view') && updated.hourlyRate !== null ? Number(updated.hourlyRate) : null,
        isActive: updated.isActive, accessState: state,
      };
    });
  }

  private audit(tx: Prisma.TransactionClient, actor: AuthPayload, entityId: string, action: string, metadata: Prisma.InputJsonValue) {
    return tx.activityLog.create({
      data: { companyId: actor.companyId, actorId: actor.sub, action, entity: 'CompanyMember', entityId, summary: action, metadata },
    });
  }
}
