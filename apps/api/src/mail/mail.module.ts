import { Module } from '@nestjs/common';
import { MailQueueService } from './mail.queue';
import { MailService } from './mail.service';

@Module({
  providers: [MailService, MailQueueService],
  exports: [MailService, MailQueueService],
})
export class MailModule {}
