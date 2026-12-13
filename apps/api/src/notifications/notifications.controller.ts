import { Body, Controller, Get, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { AllowExternalRoles, type TenantRequest, WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { PreferencesService } from '../preferences/preferences.service';
import { disabledCategories, NotificationSettingsDto } from './notification-settings';
import { NotificationsService } from './notifications.service';

@Controller('api/notifications')
@UseGuards(WorkspaceAuthGuard)
@AllowExternalRoles('contractor')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService, private readonly preferences: PreferencesService) {}

  @Get()
  list(@Req() req: TenantRequest) {
    return this.notifications.getUserNotifications(req.user);
  }

  @Get('settings')
  async settings(@Req() req: TenantRequest) {
    return { disabled: disabledCategories(await this.preferences.read(req.user, 'notifications')) };
  }

  @Put('settings')
  save(@Req() req: TenantRequest, @Body() dto: NotificationSettingsDto) {
    return this.preferences.save(req.user, 'notifications', { disabled: [...new Set(dto.disabled)] });
  }

  @Put(':id/read')
  read(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.notifications.markAsRead(req.user, id);
  }

  @Post('read-all')
  readAll(@Req() req: TenantRequest) {
    return this.notifications.markAllAsRead(req.user);
  }
}
