import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import { REPORT_METRIC_LABELS, type ReportDocument, type ReportMetric } from './report-document';

const MARGIN = 42;
const INK = '#18181b';
const SECONDARY = '#52525b';
const ACCENT = '#075fb8';
const FONT_DIR = join(__dirname, '..', 'assets', 'reports');

const metricText = (value: number | null) => value === null ? '—' : value.toLocaleString('ru-RU');

function plainText(value: string) {
  return value.replace(/<\/?(?:p|div|li|br)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ')
    .replace(/&(?:amp|quot|lt|gt);/g, (encoded) => ({ '&amp;': '&', '&quot;': '"', '&lt;': '<', '&gt;': '>' })[encoded] ?? encoded)
    .trim();
}

export function renderReportPdf(report: ReportDocument): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 66 }, bufferPages: true,
    info: { Title: report.title, Author: report.agency.name, Subject: report.monthLabel },
  });
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    try {
      doc.registerFont('Text', join(FONT_DIR, 'LiberationSans-Regular.ttf'));
      doc.registerFont('Heading', join(FONT_DIR, 'LiberationSans-Bold.ttf'));
      const width = doc.page.width - MARGIN * 2;
      const ensureSpace = (height: number) => {
        if (doc.y + height > doc.page.height - doc.page.margins.bottom) doc.addPage();
      };
      const heading = (text: string) => {
        ensureSpace(39);
        doc.font('Heading').fillColor(INK).fontSize(15).text(text).moveDown(0.6);
      };
      const body = (text: string) => doc.font('Text').fillColor(INK).fontSize(11).text(plainText(text), { lineGap: 4 });

      doc.font('Heading').fillColor(ACCENT).fontSize(11).text(report.agency.name).moveDown(1.2);
      doc.fontSize(27).fillColor(INK).text(report.title).moveDown(0.4);
      doc.font('Text').fontSize(12).fillColor(SECONDARY).text([report.project.name, report.project.domain].filter(Boolean).join(' · '));
      doc.fontSize(10).text(`${report.monthLabel} · версия ${report.version}`).moveDown(1.8);
      heading('Показатели');
      const columns = [0, width * 0.47, width * 0.65, width * 0.83];
      const row = (values: string[], header = false) => {
        const y = doc.y;
        if (header) doc.rect(MARGIN, y, width, 28).fill('#f4f4f5');
        doc.font(header ? 'Heading' : 'Text').fontSize(10).fillColor(header ? SECONDARY : INK);
        values.forEach((value, i) => {
          const x = MARGIN + columns[i];
          const end = MARGIN + (columns[i + 1] ?? width);
          doc.text(value, x + 7, y + 8, { width: end - x - 14, lineBreak: false });
        });
        doc.moveTo(MARGIN, y + 28).lineTo(MARGIN + width, y + 28).strokeColor('#e4e4e7').stroke();
        doc.x = MARGIN;
        doc.y = y + 28;
      };
      ensureSpace(120);
      row(['Показатель', 'План', 'Факт', 'Выполнение'], true);
      for (const key of Object.keys(REPORT_METRIC_LABELS) as ReportMetric[]) {
        const values = report.snapshot.metrics[key];
        if (values) row([REPORT_METRIC_LABELS[key], metricText(values.plan), metricText(values.fact),
          values.pct === null ? '—' : `${values.pct}%`]);
      }
      if (report.snapshot.metrics.visibilityTop10 !== null) {
        doc.moveDown(0.5);
        body(`Видимость в топ-10 · ${metricText(report.snapshot.metrics.visibilityTop10)}%`);
      }
      if (report.summaryText) {
        doc.moveDown(1);
        heading('Итоги месяца');
        body(report.summaryText);
      }
      doc.moveDown(1);
      heading('Выполненные работы');
      if (!report.snapshot.tasks.length) body('За месяц нет работ, включённых в отчёт.');
      for (const task of report.snapshot.tasks) {
        ensureSpace(58);
        doc.font('Heading').fillColor(INK).fontSize(12).text(plainText(task.title), { lineGap: 3 });
        if (task.reportNote) body(task.reportNote);
        doc.moveDown(0.85);
      }
      const pages = doc.bufferedPageRange();
      for (let index = 0; index < pages.count; index++) {
        doc.switchToPage(pages.start + index);
        const y = doc.page.height - MARGIN - 3;
        const bottom = doc.page.margins.bottom;
        doc.page.margins.bottom = 24;
        doc.font('Text').fontSize(9).fillColor(SECONDARY)
          .text(`${index + 1} / ${pages.count}`, MARGIN, y, { width, align: 'right', lineBreak: false });
        doc.page.margins.bottom = bottom;
      }
      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}
