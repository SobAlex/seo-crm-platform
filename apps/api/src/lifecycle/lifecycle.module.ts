import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { LifecycleController } from './lifecycle.controller';
import { LifecycleService } from './lifecycle.service';

@Module({ imports: [AuthModule, BillingModule], controllers: [LifecycleController], providers: [LifecycleService], exports: [LifecycleService] })
export class LifecycleModule {}
