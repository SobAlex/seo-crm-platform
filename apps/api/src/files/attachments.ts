import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma, type WorkspaceFileScope } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';
import type { AuthPayload } from '../auth/auth.types';
import { STORED_FILE_NAME, UPLOAD_PREFIX } from './files.constants';

export const STAGED_FILE_TTL_MS = 24 * 60 * 60 * 1000;

export class AttachmentDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @MinLength(1)
  name!: string;

  @IsString()
  @MinLength(1)
  url!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  size?: number;

  @IsOptional()
  @IsString()
  mimeType?: string;
}

export interface NormalizedAttachment {
  name: string;
  url: string;
  size: number;
  mimeType: string;
}

export async function bindAttachments(
  tx: Prisma.TransactionClient,
  actor: AuthPayload,
  scopeKind: WorkspaceFileScope,
  scopeId: string,
  urls: string[],
): Promise<NormalizedAttachment[]> {
  const names = new Set<string>();
  for (const input of urls) {
    const url = input.trim();
    const name = url.slice(UPLOAD_PREFIX.length);
    if (!url.startsWith(UPLOAD_PREFIX) || !STORED_FILE_NAME.test(name)) {
      throw new BadRequestException('Прикрепите файл через форму загрузки');
    }
    names.add(name);
  }
  if (!names.size) return [];

  const where = {
    companyId: actor.companyId,
    uploaderId: actor.sub,
    name: { in: [...names] },
    contentType: { not: null },
    OR: [
      { scopeKind: null, createdAt: { gte: new Date(Date.now() - STAGED_FILE_TTL_MS) } },
      { scopeKind, scopeId },
    ],
  } satisfies Prisma.WorkspaceFileWhereInput;
  const updated = await tx.workspaceFile.updateMany({ where, data: { scopeKind, scopeId } });
  if (updated.count !== names.size) throw new NotFoundException('Вложение недоступно');

  const files = await tx.workspaceFile.findMany({
    where: { companyId: actor.companyId, name: { in: [...names] }, scopeKind, scopeId },
    select: { name: true, originalName: true, size: true, contentType: true },
  });
  const byName = new Map(files.map((file) => [file.name, file]));
  return [...names].map((name) => {
    const file = byName.get(name)!;
    return {
      name: file.originalName ?? file.name,
      url: UPLOAD_PREFIX + file.name,
      size: file.size ?? 0,
      mimeType: file.contentType ?? 'application/octet-stream',
    };
  });
}

export function normalizeAttachments(raw: Prisma.JsonValue | null | undefined): NormalizedAttachment[] {
  if (!Array.isArray(raw)) return [];
  const items: NormalizedAttachment[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    const url = typeof item.url === 'string' ? item.url : '';
    if (!url) continue;
    items.push({
      name: typeof item.name === 'string' ? item.name : 'file',
      url,
      size: typeof item.size === 'number' ? item.size : 0,
      mimeType: typeof item.mimeType === 'string' ? item.mimeType : 'application/octet-stream',
    });
  }
  return items;
}
