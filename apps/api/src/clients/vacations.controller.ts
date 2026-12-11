import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { IsDateString, IsOptional, IsString } from 'class-validator';
import { AuthPayload } from '../auth/auth.types';
import { WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { accessRole, assertCan } from '../access';
import { PrismaService } from '../prisma/prisma.service';

export class VacationDto {
  @IsString()
  userId!: string;

  @IsOptional()
  @IsString()
  coverUserId?: string;

  @IsDateString({}, { message: 'Укажите дату начала отпуска' })
  startDate!: string;

  @IsDateString({}, { message: 'Укажите дату окончания отпуска' })
  endDate!: string;

  @IsOptional()
  @IsString()
  comment?: string;
}

@Controller('api/vacations')
@UseGuards(WorkspaceAuthGuard)
export class VacationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@Req() req: { user: AuthPayload }) {
    assertCan(req.user, 'directory.view');
    const rows = await this.prisma.employeeVacation.findMany({
      where: { companyId: req.user.companyId },
      orderBy: { startDate: 'asc' },
      include: {
        user: { select: { id: true, firstName: true, lastName: true } },
        coverUser: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      userName: `${row.user.firstName} ${row.user.lastName}`.trim(),
      coverUserId: row.coverUserId,
      coverUserName: row.coverUser ? `${row.coverUser.firstName} ${row.coverUser.lastName}`.trim() : null,
      startDate: row.startDate.toISOString().slice(0, 10),
      endDate: row.endDate.toISOString().slice(0, 10),
      comment: row.comment ?? '',
    }));
  }

  @Post()
  async create(@Req() req: { user: AuthPayload }, @Body() dto: VacationDto) {
    const actorRole = accessRole(req.user.role);
    const selfOnly = actorRole === 'seo_specialist' || actorRole === 'contractor';
    if (selfOnly && dto.userId !== req.user.sub) {
      throw new ForbiddenException('Сотрудник может оформить отпуск только для себя');
    }
    const start = new Date(dto.startDate);
    const end = new Date(dto.endDate);
    if (end < start) throw new BadRequestException('Дата окончания раньше даты начала');

    await this.ensureMember(req.user.companyId, dto.userId);
    if (dto.coverUserId) await this.ensureMember(req.user.companyId, dto.coverUserId);

    const row = await this.prisma.employeeVacation.create({
      data: {
        companyId: req.user.companyId,
        userId: dto.userId,
        coverUserId: dto.coverUserId || null,
        startDate: start,
        endDate: end,
        comment: dto.comment?.trim() || null,
      },
      include: {
        user: { select: { id: true, firstName: true, lastName: true } },
        coverUser: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    return {
      id: row.id,
      userId: row.userId,
      userName: `${row.user.firstName} ${row.user.lastName}`.trim(),
      coverUserId: row.coverUserId,
      coverUserName: row.coverUser ? `${row.coverUser.firstName} ${row.coverUser.lastName}`.trim() : null,
      startDate: row.startDate.toISOString().slice(0, 10),
      endDate: row.endDate.toISOString().slice(0, 10),
      comment: row.comment ?? '',
    };
  }

  @Put(':id')
  put(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: VacationDto) {
    return this.saveVacation(req, id, dto);
  }

  @Patch(':id')
  patch(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: VacationDto) {
    return this.saveVacation(req, id, dto);
  }

  private async saveVacation(req: { user: AuthPayload }, id: string, dto: VacationDto) {
    const current = await this.prisma.employeeVacation.findFirst({ where: { id, companyId: req.user.companyId } });
    if (!current) throw new NotFoundException('Запись об отпуске не найдена');
    const actorRole = accessRole(req.user.role);
    const isLead = actorRole === 'owner' || actorRole === 'seo_head' || actorRole === 'mgr_head';
    if (!isLead && current.userId !== req.user.sub) {
      throw new ForbiddenException('Недостаточно прав');
    }
    const start = new Date(dto.startDate);
    const end = new Date(dto.endDate);
    if (end < start) throw new BadRequestException('Дата окончания раньше даты начала');
    if (dto.coverUserId) await this.ensureMember(req.user.companyId, dto.coverUserId);

    const row = await this.prisma.employeeVacation.update({
      where: { id: current.id },
      data: {
        coverUserId: dto.coverUserId || null,
        startDate: start,
        endDate: end,
        comment: dto.comment?.trim() || null,
      },
      include: {
        user: { select: { id: true, firstName: true, lastName: true } },
        coverUser: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    return {
      id: row.id,
      userId: row.userId,
      userName: `${row.user.firstName} ${row.user.lastName}`.trim(),
      coverUserId: row.coverUserId,
      coverUserName: row.coverUser ? `${row.coverUser.firstName} ${row.coverUser.lastName}`.trim() : null,
      startDate: row.startDate.toISOString().slice(0, 10),
      endDate: row.endDate.toISOString().slice(0, 10),
      comment: row.comment ?? '',
    };
  }

  @Delete(':id')
  async remove(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    const current = await this.prisma.employeeVacation.findFirst({ where: { id, companyId: req.user.companyId } });
    if (!current) throw new NotFoundException('Запись об отпуске не найдена');
    const actorRole = accessRole(req.user.role);
    const isLead = actorRole === 'owner' || actorRole === 'seo_head' || actorRole === 'mgr_head';
    if (!isLead && current.userId !== req.user.sub) {
      throw new ForbiddenException('Недостаточно прав');
    }
    await this.prisma.employeeVacation.delete({ where: { id: current.id } });
    return { id: current.id };
  }

  private async ensureMember(companyId: string, userId: string) {
    const found = await this.prisma.companyMember.findUnique({ where: { companyId_userId: { companyId, userId } } });
    if (!found) throw new NotFoundException('Сотрудник не найден');
  }
}
