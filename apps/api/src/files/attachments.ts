import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';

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

export function normalizeAttachmentsInput(items?: AttachmentDto[]): NormalizedAttachment[] {
  return (items ?? [])
    .filter((item) => item?.url?.trim())
    .map((item) => ({
      name: item.name?.trim() || 'file',
      url: item.url.trim(),
      size: typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : 0,
      mimeType: item.mimeType?.trim() || 'application/octet-stream',
    }));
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
