export type PlanId = 'start' | 'pro' | 'ent'

export interface RubPlan {
  id: PlanId
  name: string
  price: number
  projects: number
  seats: number
  note: string
}

export const RUB_PLANS: RubPlan[] = [
  { id: 'start', name: 'Старт', price: 4900, projects: 5, seats: 3, note: 'Небольшие команды и соло-специалисты' },
  { id: 'pro', name: 'Про / Агентство', price: 9900, projects: 25, seats: 10, note: 'Хит продаж для агентств с отделом' },
  { id: 'ent', name: 'Enterprise', price: 39900, projects: 0, seats: 0, note: 'Сети агентств и in-house отделы' }
]

export const YEAR_FACTOR = 0.8

export const fmtRub = (n: number) => n.toLocaleString('ru-RU') + ' ₽'

export interface BillingPaid {
  amount: number
  period: 'month' | 'year'
  method: 'card' | 'invoice'
  purpose: string
  until: string
}
