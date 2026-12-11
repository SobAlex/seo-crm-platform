import { isRole, ROLE_INFO, type Role } from '@crm/access';

export function toDbRole(input: string): Role | null {
  if (isRole(input)) return input;
  if (input === 'pm' || input === 'project_manager') return 'account_manager';
  if (input === 'employee') return 'seo_specialist';
  return null;
}

export function roleLabel(role: Role) {
  return ROLE_INFO[role].name;
}
