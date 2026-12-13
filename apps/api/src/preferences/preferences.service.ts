import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthPayload } from '../auth/auth.types';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PreferencesService {
  constructor(private readonly prisma: PrismaService) {}

  async read(actor: AuthPayload, screen: string) {
    const row = await this.prisma.userWorkspacePreference.findUnique({
      where: { companyId_userId_screen: { companyId: actor.companyId, userId: actor.sub, screen } },
      select: { settings: true },
    });
    return row?.settings;
  }

  async save(actor: AuthPayload, screen: string, input: Prisma.InputJsonObject
    | ((actor: AuthPayload, tx: Prisma.TransactionClient) => Promise<Prisma.InputJsonObject>)) {
    return this.prisma.$transaction(async tx => {
      await lockCompany(tx, actor.companyId);
      const live = await currentActor(tx, actor);
      const settings = typeof input === 'function' ? await input(live, tx) : input;
      const key = { companyId: live.companyId, userId: live.sub, screen };
      const row = await tx.userWorkspacePreference.upsert({ where: { companyId_userId_screen: key },
        update: { settings }, create: { ...key, settings }, select: { settings: true },
      });
      return row.settings;
    });
  }

  async reset(actor: AuthPayload, screen: string) {
    await this.prisma.$transaction(async tx => {
      await lockCompany(tx, actor.companyId);
      const live = await currentActor(tx, actor);
      await tx.userWorkspacePreference.deleteMany({ where: { companyId: live.companyId, userId: live.sub, screen } });
    });
  }
}
