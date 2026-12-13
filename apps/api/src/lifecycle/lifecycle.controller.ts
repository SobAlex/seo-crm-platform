import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { type TenantRequest, WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { ArchiveCompanyDto, ChangeLifecycleDto, LifecycleListDto } from './dto';
import { LifecycleService } from './lifecycle.service';

@Controller('api/lifecycle')
@UseGuards(WorkspaceAuthGuard)
export class LifecycleController {
  constructor(private readonly lifecycle: LifecycleService) {}

  @Get()
  list(@Req() req: TenantRequest, @Query() filter: LifecycleListDto) {
    return this.lifecycle.list(req.user, filter.kind, filter.state);
  }

  @Post(':id')
  change(@Req() req: TenantRequest, @Param('id') id: string, @Body() dto: ChangeLifecycleDto) {
    return this.lifecycle.change(req.user, id, dto);
  }

  @Post('company/archive')
  archiveCompany(@Req() req: TenantRequest, @Body() dto: ArchiveCompanyDto) {
    return this.lifecycle.archiveCompany(req.user, dto.name);
  }
}
