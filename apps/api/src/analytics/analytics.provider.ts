/** Контракт внешнего источника трафика и лидов. null — данных нет, сервис берёт ручные факты. */
export interface AnalyticsProvider {
  getTraffic(projectId: string, counterId: string, from: Date, to: Date): Promise<number | null>;
  getLeads(projectId: string, counterId: string, goalIds: string[], from: Date, to: Date): Promise<number | null>;
}
