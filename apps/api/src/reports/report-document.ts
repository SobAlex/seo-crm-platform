import type { MetricPair } from './reports.service';

export type ReportMetric = 'traffic' | 'leads' | 'top10';

export const REPORT_METRIC_LABELS = {
  traffic: 'Поисковый трафик',
  leads: 'Целевые обращения',
  top10: 'Запросы в топ-10, %',
} as const;

export interface ReportDocument {
  kind: 'report-v1';
  title: string;
  month: string;
  monthLabel: string;
  version: number;
  publishedAt: string;
  summaryText: string | null;
  agency: { name: string; managerName: string; phone: string; email: string };
  project: { name: string; domain: string; clientName: string };
  snapshot: {
    month: string;
    metrics: Partial<Record<ReportMetric, MetricPair>> & { visibilityTop10: number | null };
    tasks: { title: string; reportNote: string | null; completedAt: string | null }[];
  };
  provenance: { reportId: string; projectId: string; draftUpdatedAt: string; period: string };
}

export function publicReportDocument(content: ReportDocument) {
  return {
    title: content.title, month: content.month, monthLabel: content.monthLabel, status: 'PUBLISHED',
    version: content.version, publishedAt: content.publishedAt, summaryText: content.summaryText,
    agency: content.agency, project: content.project, snapshot: content.snapshot,
  };
}
