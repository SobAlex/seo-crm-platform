export type KpiTone = 'emerald' | 'amber' | 'rose' | 'zinc'

export interface KpiColorTheme {
  tone: KpiTone
  text: string
  bar: string
  dot: string
}

/**
 * Цветовые пороги выполнения плана для KPI-плашек, таблиц и индикаторов здоровья:
 * — план не задан / нет данных: нейтральный серый;
 * — ≥ 90%: зелёный (emerald);
 * — 75–89%: янтарный (amber);
 * — < 75%: красный (rose).
 */
export function getKpiPlanColor(percent: number | null | undefined, plan?: number | null): KpiColorTheme {
  if (percent == null || (plan !== undefined && (plan == null || plan <= 0))) {
    return { tone: 'zinc', text: 'text-zinc-400', bar: 'bg-zinc-200', dot: 'bg-zinc-300' }
  }
  if (percent >= 90) {
    return { tone: 'emerald', text: 'text-emerald-600', bar: 'bg-emerald-500', dot: 'bg-emerald-500' }
  }
  if (percent >= 75) {
    return { tone: 'amber', text: 'text-amber-600', bar: 'bg-amber-500', dot: 'bg-amber-500' }
  }
  return { tone: 'rose', text: 'text-rose-600', bar: 'bg-rose-500', dot: 'bg-rose-500' }
}

/**
 * Цвета контроля расхода часов относительно месячного лимита:
 * — лимит не задан: нейтральный серый;
 * — > 100%: перерасход, красный (rose);
 * — ≤ 100%: в пределах лимита.
 */
export function getHoursLimitColor(spent: number, limit: number | null | undefined): KpiColorTheme {
  if (limit == null || limit <= 0) {
    return { tone: 'zinc', text: 'text-zinc-400', bar: 'bg-zinc-200', dot: 'bg-zinc-300' }
  }
  if ((spent / limit) * 100 > 100) {
    return { tone: 'rose', text: 'text-rose-600', bar: 'bg-rose-500', dot: 'bg-rose-500' }
  }
  if (spent > 0) {
    return { tone: 'emerald', text: 'text-zinc-500', bar: 'bg-emerald-500', dot: 'bg-emerald-500' }
  }
  return { tone: 'zinc', text: 'text-zinc-500', bar: 'bg-zinc-400', dot: 'bg-zinc-300' }
}
