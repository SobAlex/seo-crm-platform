export const METRIC_PROVIDER = Symbol('METRIC_PROVIDER');

export interface AnalyticsProvider {
  read(input: {
    companyId: string;
    projectId: string;
    connectionId: string;
    resourceId: string;
    resourceKey: string;
    month: string;
  }): Promise<{ traffic: number | null; leads: number | null } | null>;
}
