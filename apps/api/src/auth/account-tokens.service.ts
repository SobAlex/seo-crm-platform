import { BadRequestException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { EmailTokenPurpose, Prisma } from '@prisma/client';
import bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { authLifetime, digest, token } from './auth-config';

export function invalidEmailLink() {
  return new BadRequestException('Ссылка недействительна или устарела. Запросите новую.');
}

export async function hashPassword(password: string) {
  if (password.length < 10 || Buffer.byteLength(password) > 72) {
    throw new BadRequestException('Пароль должен содержать от 10 символов и занимать не более 72 байт');
  }
  return bcrypt.hash(password, 12);
}

export async function lockAccount(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id} FOR UPDATE`;
}

@Injectable()
export class AccountTokensService {
  constructor(private readonly prisma: PrismaService) {}

  async limit(action: string, subject: string, maximum: number, window: number) {
    const now = new Date();
    const cutoff = new Date(now.getTime() - window);
    const key = digest(action + ':' + subject);
    const [row] = await this.prisma.$queryRaw<{ hits: number }[]>`
      INSERT INTO "AuthRateLimit" (key, "windowStart", hits) VALUES (${key}, ${now}, 1)
      ON CONFLICT (key) DO UPDATE SET
        hits = CASE WHEN "AuthRateLimit"."windowStart" <= ${cutoff} THEN 1
                    ELSE LEAST("AuthRateLimit".hits + 1, ${maximum + 1}) END,
        "windowStart" = CASE WHEN "AuthRateLimit"."windowStart" <= ${cutoff} THEN ${now}
                             ELSE "AuthRateLimit"."windowStart" END
      RETURNING hits`;
    if (row.hits > maximum) throw new HttpException('Слишком много запросов. Попробуйте позже.', HttpStatus.TOO_MANY_REQUESTS);
  }

  async issue(
    db: Prisma.TransactionClient, purpose: EmailTokenPurpose, email: string, userId?: string, binding?: string,
  ) {
    const raw = token();
    const values = { digest: digest(raw), expiresAt: new Date(Date.now() + authLifetime.email), usedAt: null,
      userId: userId ?? null, binding: binding ?? null };
    await db.accountEmailToken.upsert({
      where: { purpose_email: { purpose, email } },
      create: { ...values, purpose, email },
      update: values,
    });
    return raw;
  }

  async find(db: Prisma.TransactionClient, purpose: EmailTokenPurpose, value: string) {
    const row = await db.accountEmailToken.findUnique({ where: { digest: digest(value) } });
    if (!row || row.purpose !== purpose || row.usedAt || row.expiresAt <= new Date()) throw invalidEmailLink();
    return row;
  }

  async consume(db: Prisma.TransactionClient, id: string, currentDigest: string) {
    const now = new Date();
    const claim = await db.accountEmailToken.updateMany({
      where: { id, digest: currentDigest, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now },
    });
    if (claim.count !== 1) throw invalidEmailLink();
  }
}
