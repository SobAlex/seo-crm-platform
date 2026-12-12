import { BadRequestException, Body, Controller, Get, Param, Put, Req, UseGuards } from '@nestjs/common';
import { IntegrationService, IntegrationStatus, Prisma } from '@prisma/client';
import { IsIn, IsObject, IsOptional } from 'class-validator';
import { AuthPayload } from '../auth/auth.types';
import { WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { assertCan } from '../access';
import { BillingService } from '../billing/billing.service';
import { PrismaService } from '../prisma/prisma.service';

export class UpdateIntegrationDto {
  @IsIn(['CONNECTED', 'DISCONNECTED', 'ERROR'])
  status!: IntegrationStatus;

  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;
}

const VALID_SERVICES = new Set<IntegrationService>([
  IntegrationService.YANDEX_METRIKA,
  IntegrationService.YANDEX_WEBMASTER,
  IntegrationService.GOOGLE_ANALYTICS,
  IntegrationService.GOOGLE_SEARCH_CONSOLE,
  IntegrationService.CALLIBRI,
  IntegrationService.AMOCRM,
]);

function presentConfig(config: Prisma.JsonValue) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return {};
  const { account, projectIds, projectsCount, apiKeyLast4 } = config;
  return {
    ...(typeof account === 'string' && { account }),
    ...(Array.isArray(projectIds) && { projectIds: projectIds.filter((id): id is string => typeof id === 'string') }),
    ...(typeof projectsCount === 'number' && { projectsCount }),
    ...(typeof apiKeyLast4 === 'string' && apiKeyLast4.length === 4 && { apiKeyLast4 }),
  };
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
    });
    return rows.map((row) => ({
      id: row.id,
      service: row.serviceType,
      status: row.status,
      config: presentConfig(row.config),
      lastSyncedAt: row.lastSyncedAt,
    }));
  }

  @Put(':service')
  async upsert(
    @Req() req: { user: AuthPayload },
    @Param('service') service: string,
    @Body() dto: UpdateIntegrationDto,
  ) {
    assertCan(req.user, 'integrations.manage');
    await this.billing.assertEntitlement(req.user, 'integrations');
    if (!VALID_SERVICES.has(service as IntegrationService)) {
      throw new BadRequestException('Неизвестный сервис интеграции');
    }
    const serviceType = service as IntegrationService;
    const saved = await this.prisma.companyIntegration.upsert({
      where: { companyId_serviceType: { companyId: req.user.companyId, serviceType } },
      create: {
        companyId: req.user.companyId,
        serviceType,
        status: dto.status,
        config: (dto.config ?? {}) as Prisma.InputJsonValue,
        lastSyncedAt: dto.status === IntegrationStatus.CONNECTED ? new Date() : null,
      },
      update: {
        status: dto.status,
        ...(dto.config !== undefined ? { config: dto.config as Prisma.InputJsonValue } : {}),
        ...(dto.status === IntegrationStatus.CONNECTED ? { lastSyncedAt: new Date() } : {}),
      },
    });
    return {
      id: saved.id,
      service: saved.serviceType,
      status: saved.status,
      config: presentConfig(saved.config),
      lastSyncedAt: saved.lastSyncedAt,
    };
  }
}
