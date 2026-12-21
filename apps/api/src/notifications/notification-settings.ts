import { ArrayMaxSize, IsArray, IsIn } from 'class-validator';
import type { NotificationType, Prisma } from '@prisma/client';

export const CATEGORIES = [
  'tasks',
  'deadlines',
  'clients',
  'reports',
  'chat',
  'calendar',
  'projects',
] as const;
export type NotificationCategory = (typeof CATEGORIES)[number];

export class NotificationSettingsDto {
  @IsArray()
  @ArrayMaxSize(CATEGORIES.length)
  @IsIn(CATEGORIES, { each: true })
  disabled!: NotificationCategory[];
}

export function disabledCategories(value: Prisma.JsonValue | undefined): NotificationCategory[] {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Array.isArray(value.disabled)) return [];
  return CATEGORIES.filter(category => (value.disabled as Prisma.JsonArray).includes(category));
}

export function notificationCategory(type: NotificationType): NotificationCategory {
  if (type === 'PROJECT_ASSIGNED') return 'projects';
  if (type === 'CHAT_MESSAGE') return 'chat';
  if (type === 'CALENDAR_REMINDER') return 'calendar';
  if (type === 'REPORT_READY') return 'reports';
  if (type === 'CLIENT_APPROVAL' || type === 'BRIEF_COMPLETED') return 'clients';
  if (type === 'TASK_DEADLINE') return 'deadlines';
  return 'tasks';
}
