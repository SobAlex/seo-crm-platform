import { Body, Controller, Delete, Get, Put, Query, Req, UseGuards } from '@nestjs/common';
import { AllowExternalRoles, type TenantRequest, WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { DashboardService } from './dashboard.service';
import { DashboardSettingsDto } from './dto';

@Controller('api/dashboard')
@UseGuards(WorkspaceAuthGuard)
@AllowExternalRoles('contractor')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  data(@Req() req: TenantRequest, @Query('month') month?: string, @Query('projectId') projectId?: string,
    @Query('userId') userId?: string, @Query('scope') scope?: string, @Query('team') team?: string) {
    return this.dashboard.data(req.user, { month, projectId, userId, scope, team });
  }

  @Put('settings')
  save(@Req() req: TenantRequest, @Body() dto: DashboardSettingsDto) {
    return this.dashboard.save(req.user, dto);
  }

  @Delete('settings')
  reset(@Req() req: TenantRequest) {
    return this.dashboard.reset(req.user);
  }
}
