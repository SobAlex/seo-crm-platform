import type { ProjectRole } from '@prisma/client';

export function responsibleMember<T extends { projectRole: ProjectRole; isPrimary: boolean }>(
  members: T[],
  role: 'PM' | 'SEO_LEAD',
): T | undefined {
  const matching = members.filter((member) => member.projectRole === role);
  return matching.find((member) => member.isPrimary) ?? (matching.length === 1 ? matching[0] : undefined);
}
