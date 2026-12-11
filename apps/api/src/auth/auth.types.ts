import type { Role } from '@prisma/client';

export interface TenantContext {
  sub: string;
  email: string;
  companyId: string;
  role: Role;
  memberId: string;
  host: string;
  globalSessionId: string;
}

// Business services use this type for the live tenant actor.
export type AuthPayload = TenantContext;
