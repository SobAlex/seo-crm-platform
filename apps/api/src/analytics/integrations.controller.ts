import { BadRequestException, Body, Controller, Get, Param, Put, Req, UseGuards } from '@nestjs/common';
import { IntegrationService } from '@prisma/client';
import { IsIn, IsObject, IsOptional } from 'class-validator';
import { assertCan } from '../access';
import { AuthPayload } from '../auth/auth.types';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { BillingService } from '../billing/billing.service';
import { PrismaService } from '../prisma/prisma.service';

export class UpdateIntegrationDto {
  @IsIn(['CONNECTED', 'DISCONNECTED', 'ERROR'])
  status!: 'CONNECTED' | 'DISCONNECTED' | 'ERROR';

  @IsOptional()
  @IsObject()
  config?: object;
}

function describe(service: IntegrationService, id: string | null) {
  return { id, service, status: 'DISCONNECTED', availability: 'MANUAL_ONLY', lastSyncedAt: null };
}

@Controller('api/integrations')
@UseGuards(WorkspaceAuthGuard)
export class IntegrationsController {
  constructor(private readonly prisma: PrismaService, private readonly billing: BillingService) {}

  @Get()
  async list(@Req() req: { user: AuthPayload }) {
    assertCan(req.user, 'directory.view');
    const rows = await this.prisma.companyIntegration.findMany({
      where: { companyId: req.user.companyId },
      select: { id: true, serviceType: true },
    });
    return Object.values(IntegrationService).map((service) => {
      const row = rows.find(({ serviceType }) => serviceType === service);
      return describe(service, row?.id ?? null);
    });
  }

  @Put(':service')
  async upsert(
    @Req() req: { user: AuthPayload }, @Param('service') service: string, @Body() dto: UpdateIntegrationDto,
  ) {
    const serviceType = Object.values(IntegrationService).find((entry) => entry === service);
    if (!serviceType) throw new BadRequestException('Неизвестный сервис интеграции');
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, req.user.companyId);
      const actor = await currentActor(tx, req.user);
      assertCan(actor, 'integrations.manage');
      await this.billing.assertEntitlement(actor, 'integrations', tx);
      if (dto.status !== 'DISCONNECTED' || Object.keys(dto.config ?? {}).length) {
        throw new BadRequestException('Подключение внешнего сервиса пока недоступно');
      }
      const saved = await tx.companyIntegration.upsert({
        where: { companyId_serviceType: { companyId: actor.companyId, serviceType } },
        create: { companyId: actor.companyId, serviceType },
        update: { status: 'DISCONNECTED' },
        select: { id: true },
      });
      return describe(serviceType, saved.id);
    });
  }
}
