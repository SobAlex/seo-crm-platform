import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';

export const minute = 60_000;
export const day = 24 * 60 * minute;
export const authLifetime = {
  global: 7 * day,
  remember: 30 * day,
  globalIdle: 12 * 60 * minute,
  rememberIdle: 7 * day,
  workspace: day,
  workspaceIdle: 2 * 60 * minute,
  code: minute,
  email: 30 * minute,
  invite: 7 * day,
};
export const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export const reservedSlugs = new Set([
  'admin', 'api', 'app', 'assets', 'auth', 'billing', 'cdn', 'dashboard', 'dev', 'ftp', 'help',
  'localhost', 'login', 'mail', 'portal', 'profile', 'register', 'smtp', 'staging', 'static',
  'status', 'support', 'test', 'uploads', 'web', 'workspaces', 'www',
]);
const russian = new Map(Object.entries({
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
}));

export function normalizeSlug(value: string) {
  return [...value.toLowerCase()].map((char) => russian.get(char) ?? char).join('')
    .normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 63).replace(/-+$/g, '');
}

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function centralOrigin() {
  const origin = new URL(process.env.CRM_CENTRAL_ORIGIN ?? 'https://crm.test');
  if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/') {
    throw new Error('CRM_CENTRAL_ORIGIN must be an HTTPS origin');
  }
  return origin;
}

export function centralHost() {
  return centralOrigin().host;
}

export function workspaceZone() {
  const zone = process.env.CRM_WORKSPACE_ZONE ?? 'crm.test';
  if (!zone.includes('.') || !zone.split('.').every((label) => dnsLabel.test(label))) {
    throw new Error('CRM_WORKSPACE_ZONE must be a DNS zone');
  }
  return zone;
}

export function workspaceHost(slug: string) {
  const port = centralOrigin().port;
  return slug + '.' + workspaceZone() + (port ? ':' + port : '');
}

export function slugFromHost(host: string) {
  if (host === centralHost()) return null;
  const suffix = workspaceHost('');
  if (!host.endsWith(suffix)) return null;
  const slug = host.slice(0, -suffix.length);
  return dnsLabel.test(slug) && !reservedSlugs.has(slug) ? slug : null;
}

export function callbackFor(host: string) {
  return 'https://' + host + '/session/callback';
}

export function safeReturnPath(value: string) {
  if (!value || value === '/') return '/';
  const parsed = new URL('/', 'https://return.test');
  if (!/^\/(?:projects|clients|tasks|reports|settings|executors|calendar|chat|brief|templates|portal)(?:[/?#]|$)/.test(value)
    || /[\\\r\n\t]/.test(value) || /%(?:2f|5c|2e|0[ad])/i.test(value)) {
    throw new BadRequestException('Недопустимый адрес возврата');
  }
  const target = new URL(value, parsed);
  if (target.origin !== parsed.origin || target.pathname !== value.split(/[?#]/, 1)[0]) {
    throw new BadRequestException('Недопустимый адрес возврата');
  }
  return target.pathname + target.search;
}

export function token() {
  return randomBytes(32).toString('base64url');
}

export const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
export function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
export function challengeFor(verifier: string) {
  return createHash('sha256').update(verifier).digest('base64url');
}
export function secretMatches(actual: string, expected: string) {
  return timingSafeEqual(Buffer.from(digest(actual)), Buffer.from(digest(expected)));
}

export function registrationPlan() {
  const mode = process.env.CRM_REGISTRATION_PLAN ?? 'trial';
  if (mode === 'trial') return 'trial';
  if (mode === 'internal-test' && process.env.CRM_DEPLOYMENT === 'isolated-test' &&
    centralOrigin().hostname.endsWith('.test') && workspaceZone().endsWith('.test')) {
    return 'internal-test';
  }
  throw new Error('Internal Test requires an explicitly isolated deployment and .test hosts');
}

export function internalBffSecret() {
  const secret = process.env.CRM_BFF_SECRET;
  if (!secret || secret.length < 32) throw new Error('CRM_BFF_SECRET must be at least 32 characters');
  return secret;
}
