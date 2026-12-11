import { existsSync, mkdirSync } from 'node:fs';
import { extname, join } from 'node:path';

export function resolveUploadsDir(): string {
  const cwd = process.cwd();
  const base = existsSync(join(cwd, 'prisma')) ? cwd : join(cwd, 'apps', 'api');
  const dir = process.env.CRM_UPLOADS_DIR || join(base, 'uploads');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

export function decodeUploadedFilename(raw: string): string {
  const trimmed = (raw || 'file').trim();
  if (!trimmed) return 'file';
  if (/[\u0080-\u00ff]/.test(trimmed) && !/[а-яА-ЯёЁ]/.test(trimmed)) {
    const decoded = Buffer.from(trimmed, 'latin1').toString('utf8');
    if (!decoded.includes('\ufffd')) return decoded;
  }
  return trimmed;
}

export function safeUploadExtension(originalName: string): string {
  const ext = extname(originalName).toLowerCase();
  return /^\.[a-z0-9]{1,12}$/.test(ext) ? ext : '';
}
