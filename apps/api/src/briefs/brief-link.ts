import { createHmac, randomUUID } from 'node:crypto';
import { centralOrigin, digest, internalBffSecret } from '../auth/auth-config';

const DAY = 24 * 60 * 60 * 1000;

export interface BriefLinkState {
  status: string;
  publicToken: string;
  controlledLink: boolean;
  linkNonce: string | null;
  linkDigest: string | null;
  linkExpiresAt: Date | null;
  linkRevokedAt: Date | null;
}

export function briefToken(nonce: string) {
  return createHmac('sha256', internalBffSecret()).update('crm.brief-link.v1:' + nonce).digest('base64url');
}

export function briefPublicUrl(token: string) {
  return new URL('/brief-form/' + token, centralOrigin()).href;
}

export function issueBriefLink() {
  const days = Number(process.env.CRM_BRIEF_LINK_DAYS ?? 30);
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error('CRM_BRIEF_LINK_DAYS must be between 1 and 365');
  const nonce = randomUUID();
  return { controlledLink: true, linkNonce: nonce, linkDigest: digest(briefToken(nonce)),
    linkExpiresAt: new Date(Date.now() + days * DAY), linkRevokedAt: null };
}

export function activeBriefToken(brief: BriefLinkState): string | null {
  if (!['SENT', 'COMPLETED'].includes(brief.status)) return null;
  if (!brief.controlledLink) return brief.publicToken;
  if (!brief.linkNonce || brief.linkRevokedAt || !brief.linkExpiresAt || brief.linkExpiresAt <= new Date()) return null;
  const token = briefToken(brief.linkNonce);
  return digest(token) === brief.linkDigest ? token : null;
}

export const briefLinkSelection = {
  publicToken: true, status: true, controlledLink: true, linkNonce: true, linkDigest: true, linkExpiresAt: true, linkRevokedAt: true,
} as const;
