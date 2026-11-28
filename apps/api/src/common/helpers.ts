import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Собирает полное имя пользователя с безопасным fallback. */
export function personFullName(
  person?: { firstName?: string | null; lastName?: string | null } | null,
  fallback = 'Сотрудник',
): string {
  if (!person) return fallback;
  const full = `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim();
  return full || fallback;
}

/** Преобразует ошибку Prisma P2003 (связанная сущность) в человекочитаемый BadRequestException. */
export function throwIfForeignKeyConflict(error: unknown, message: string): void {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
    throw new BadRequestException(message);
  }
}
