import { Body, Controller, Delete, Get, Param, Put, Req, UseGuards } from '@nestjs/common';
import { type TenantRequest, WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { PreferencesService } from './preferences.service';
import { registryPolicy, registrySettings } from './registry-policy';

@Controller('api/preferences/registry')
@UseGuards(WorkspaceAuthGuard)
export class PreferencesController {
  constructor(private readonly preferences: PreferencesService, private readonly prisma: PrismaService) {}

  @Get(':screen')
  async get(@Req() req: TenantRequest, @Param('screen') screen: string) {
    const policy = registryPolicy(req.user, screen);
    const stored = await this.preferences.read(req.user, 'registry:' + screen);
    return { settings: await registrySettings(this.prisma, req.user, screen, stored), columns: policy.columns };
  }

  @Put(':screen')
  async save(@Req() req: TenantRequest, @Param('screen') screen: string, @Body() body: unknown) {
    registryPolicy(req.user, screen);
    return this.preferences.save(req.user, 'registry:' + screen, (actor, tx) => registrySettings(tx, actor, screen, body, true));
  }

  @Delete(':screen')
  async reset(@Req() req: TenantRequest, @Param('screen') screen: string) {
    registryPolicy(req.user, screen);
    await this.preferences.reset(req.user, 'registry:' + screen);
    return { settings: {}, columns: registryPolicy(req.user, screen).columns };
  }
}
