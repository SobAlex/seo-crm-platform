import { existsSync, mkdirSync } from 'node:fs';
import { extname, join } from 'node:path';

export const UPLOAD_PREFIX = '/uploads/';
export const STORED_FILE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(\.[a-z0-9]{1,12})?$/;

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

export function safeOriginalName(raw: string): string {
  const name = decodeUploadedFilename(raw).split(/[\\/]/).pop() ?? '';
  return name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 240) || 'file';
}

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const JPEG = Buffer.from('ffd8ff', 'hex');
const GIF87 = Buffer.from('GIF87a');
const GIF89 = Buffer.from('GIF89a');

export function safeContentType(buffer: Buffer): string {
  if (buffer.subarray(0, PNG.length).equals(PNG)) return 'image/png';
  if (buffer.subarray(0, JPEG.length).equals(JPEG)) return 'image/jpeg';
  if (buffer.subarray(0, GIF87.length).equals(GIF87) || buffer.subarray(0, GIF89.length).equals(GIF89)) {
    return 'image/gif';
  }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (buffer.toString('ascii', 4, 8) === 'ftyp' && ['avif', 'avis'].includes(buffer.toString('ascii', 8, 12))) {
    return 'image/avif';
  }
  return 'application/octet-stream';
}
