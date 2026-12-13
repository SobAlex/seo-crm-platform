import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PreferencesModule } from '../preferences/preferences.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { WorkRemindersService } from './work-reminders.service';

@Module({
  imports: [AuthModule, PreferencesModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, WorkRemindersService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
