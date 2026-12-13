export const CALENDAR_KINDS = {
  TASK: 'Срок задачи',
  REPORT: 'Срок отчёта',
  APPROVAL: 'Согласование',
  VACATION: 'Отпуск',
  MEETING: 'Встреча',
  CALL: 'Звонок',
  TEAM_MEETING: 'Совещание',
  REMINDER: 'Напоминание',
  OTHER: 'Рабочее событие'
} as const

export type CalendarKind = keyof typeof CALENDAR_KINDS
export const MANUAL_KINDS = ['MEETING', 'CALL', 'TEAM_MEETING', 'REMINDER', 'OTHER'] as const
export type CalendarChoice = { id: string; name: string }
export interface CalendarEvent {
  id: string
  kind: CalendarKind
  title: string
  startsAt: string
  allDay?: boolean
  endsOn?: string
  href?: string
  context?: string
  description?: string
  durationMin?: number
  remindAt?: string | null
  projectId?: string | null
  clientId?: string | null
  participantIds?: string[]
  editable?: boolean
}

export function localDay(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

export function localDateTime(value: string) {
  const date = new Date(value)
  return localDay(date) + 'T' + date.toTimeString().slice(0, 5)
}
