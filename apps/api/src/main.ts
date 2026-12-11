import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { requestValidation } from './auth/input-validation';
import { AppModule } from './app.module';
import { centralOrigin, internalBffSecret, registrationPlan, workspaceZone } from './auth/auth-config';

async function bootstrap() {
  centralOrigin();
  workspaceZone();
  registrationPlan();
  internalBffSecret();
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.useGlobalPipes(requestValidation());
  await app.listen(process.env.PORT ?? 3001, process.env.CRM_API_BIND ?? '127.0.0.1');
}
bootstrap();
