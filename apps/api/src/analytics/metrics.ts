import { BadRequestException } from '@nestjs/common';

const MONTH_KEY = /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/;

export function calendarMonth(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

export function metricMonth(raw?: string): string {
  if (raw === undefined) return calendarMonth();
  if (!MONTH_KEY.test(raw)) throw new BadRequestException('Укажите месяц в формате ГГГГ-ММ');
  return raw;
}

export function nextMonth(month: string): Date {
  const date = new Date(metricMonth(month) + '-01T00:00:00.000Z');
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date;
}

export function percentage(fact: number | null | undefined, plan: number | null | undefined) {
  return fact == null || plan == null || plan <= 0 ? null : Math.round((fact / plan) * 100);
}

export function visibility(queries: { positions: { position: number }[] }[]) {
  const measured = queries.flatMap((query) => query.positions.slice(0, 1));
  return measured.length ? Math.round(1000 * measured.filter(({ position }) => position <= 10).length / measured.length) / 10 : null;
}
