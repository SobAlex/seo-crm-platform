import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Put, Req, UseGuards } from '@nestjs/common';
import { can } from '@crm/access';
import { TaskLifecycleStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { AuthPayload } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { toDbRole } from '../auth/role-map';
import { accessRole, assertCan } from '../access';
import { PrismaService } from '../prisma/prisma.service';

export class UpdateMemberDto {
  @IsOptional()
  @IsString()
  role?: string;

  @IsOptional()
  @IsString()
  department?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  hourlyRate?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  monthlyHoursQuota?: number | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

@Controller('api/members')
@UseGuards(JwtAuthGuard)
export class MembersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@Req() req: { user: AuthPayload }) {
    assertCan(req.user, 'directory.view');
    const actorRole = accessRole(req.user.role);
    const showCost = can(actorRole, 'finance.cost.view');
    const [rows, projectMembers, tasks] = await Promise.all([
      this.prisma.companyMember.findMany({
        where: { companyId: req.user.companyId },
        orderBy: { createdAt: 'asc' },
        include: { user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } },
      }),
      this.prisma.projectMember.findMany({
        where: { project: { companyId: req.user.companyId } },
        include: { project: { select: { id: true, name: true } } },
      }),
      this.prisma.task.findMany({
        where: { project: { companyId: req.user.companyId }, assigneeId: { not: null } },
        select: { assigneeId: true, lifecycleStatus: true, actualHours: true, plannedHours: true },
      }),
    ]);

    return rows
      .filter((row) => row.isActive)
      .map((row) => {
        const projects = projectMembers.filter((pm) => pm.userId === row.user.id).map((pm) => pm.project);
        const myTasks = tasks.filter((t) => t.assigneeId === row.user.id);
        const activeCount = myTasks.filter((t) => t.lifecycleStatus !== TaskLifecycleStatus.DONE).length;
        const doneCount = myTasks.filter((t) => t.lifecycleStatus === TaskLifecycleStatus.DONE).length;
        const spentHours = Math.round(
          myTasks.reduce((sum, t) => sum + (Number(t.actualHours) || Number(t.plannedHours) || 0), 0),
        );
        return {
          id: row.user.id,
          name: `${row.user.firstName} ${row.user.lastName}`.trim(),
          firstName: row.user.firstName,
          lastName: row.user.lastName,
          email: row.user.email,
          phone: row.user.phone,
          role: row.role,
          department: row.department ?? (row.role === 'pm' || row.role === 'mgr_head' ? 'Аккаунтинг' : row.role === 'contractor' || row.role === 'client' ? '—' : 'SEO'),
          hourlyRate: showCost && row.hourlyRate != null ? Number(row.hourlyRate) : null,
          monthlyHoursQuota: row.monthlyHoursQuota ?? (row.role === 'contractor' ? 80 : 160),
          isActive: row.isActive,
          projects,
          projectsCount: projects.length,
          activeTasksCount: activeCount,
          doneTasksCount: doneCount,
          spentHours,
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

  private async saveMember(req: { user: AuthPayload }, userId: string, dto: UpdateMemberDto) {
    const actorRole = accessRole(req.user.role);
    const isOwnerOrLead = actorRole === 'owner' || actorRole === 'seo_head' || actorRole === 'mgr_head';
    if (!isOwnerOrLead) throw new ForbiddenException('Редактирование профиля сотрудника доступно только руководству');

    const current = await this.prisma.companyMember.findUnique({
      where: { companyId_userId: { companyId: req.user.companyId, userId } },
    });
    if (!current) throw new NotFoundException('Сотрудник не найден');

    let nextRole = current.role;
    if (dto.role !== undefined) {
      const mapped = toDbRole(dto.role);
      if (!mapped) throw new BadRequestException('Некорректная роль');
      if (mapped !== current.role) {
        assertCan(req.user, 'users.assign_role');
        if (current.role === 'owner' || mapped === 'owner') {
          throw new ForbiddenException('Роль владельца изменить нельзя');
        }
        nextRole = mapped;
      }
    }

    if (dto.isActive === false) {
      assertCan(req.user, 'users.deactivate');
      if (current.role === 'owner') throw new ForbiddenException('Нельзя заблокировать владельца');
    }

    const updated = await this.prisma.companyMember.update({
      where: { id: current.id },
      data: {
        role: nextRole,
        ...(dto.department !== undefined ? { department: dto.department.trim() || null } : {}),
        ...(dto.hourlyRate !== undefined ? { hourlyRate: dto.hourlyRate } : {}),
        ...(dto.monthlyHoursQuota !== undefined ? { monthlyHoursQuota: dto.monthlyHoursQuota } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
    });

    return {
      id: updated.user.id,
      name: `${updated.user.firstName} ${updated.user.lastName}`.trim(),
      role: updated.role,
      department: updated.department,
      hourlyRate: can(actorRole, 'finance.cost.view') && updated.hourlyRate != null ? Number(updated.hourlyRate) : null,
      monthlyHoursQuota: updated.monthlyHoursQuota ?? 160,
      isActive: updated.isActive,
    };
  }
}
