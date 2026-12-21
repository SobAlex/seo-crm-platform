import { Injectable, Logger } from '@nestjs/common';
import { isEmail } from 'class-validator';
import nodemailer from 'nodemailer';

export type MailResult = { accepted: true } | { accepted: false; failureCode: string };

interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html: string;
  logContext: string;
  senderName?: string;
  attachment?: { filename: string; content: Buffer };
}

export interface InviteMail {
  inviteUrl: string;
  inviterName: string;
  companyName: string;
  roleName: string;
  recipientName: string;
}

export interface BriefLinkMail {
  briefUrl: string;
  clientName: string;
  companyName: string;
  briefTitle: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  async sendInvite(to: string, data: InviteMail): Promise<boolean> {
    return (await this.deliverInvite(to, data)).accepted;
  }

  async deliverInvite(to: string, data: InviteMail): Promise<MailResult> {
    return this.transmit({
      to,
      subject: `Приглашение в «${data.companyName}»`,
      text: this.inviteText(data),
      html: this.inviteHtml(data),
      logContext: 'приглашение',
      senderName: data.companyName,
    });
  }

  async sendAccountLink(to: string, url: string, subject: string): Promise<boolean> {
    const link = escapeHtml(url);
    return this.sendHtmlMail({
      to, subject, text: `${subject}: ${url}`,
      html: this.cardLayout(`<p><a href="${link}">${escapeHtml(subject)}</a></p>`),
      logContext: 'доступ к аккаунту',
    });
  }

  /** true, если SMTP принял письмо. */
  async sendReportLink(to: string, reportUrl: string, title: string, companyName: string): Promise<boolean> {
    const url = escapeHtml(reportUrl);
    const html = this.cardLayout(
      `<p style="margin:0 0 12px;font-size:16px;font-weight:600;">${escapeHtml(title)}</p>
       <p style="margin:0 0 24px;font-size:15px;line-height:1.5;">Команда «${escapeHtml(companyName)}» подготовила ежемесячный отчёт по проекту.</p>
       <p style="margin:0 0 24px;">
         <a href="${url}" style="display:inline-block;background:#0071e3;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 20px;border-radius:999px;">Открыть отчёт</a>
       </p>
       <p style="margin:0;font-size:12px;line-height:1.5;color:#6b7280;">Если кнопка не открывается, перейдите по ссылке:<br><a href="${url}" style="color:#0071e3;">${url}</a></p>`,
    );
    return this.sendHtmlMail({
      to,
      subject: title,
      text: `${companyName} отправил отчёт «${title}».\n\nОткрыть: ${reportUrl}`,
      html,
      logContext: 'отчёт',
    });
  }

  async sendBriefLink(to: string, data: BriefLinkMail): Promise<boolean> {
    return (await this.deliverBrief(to, data)).accepted;
  }

  async deliverBrief(to: string, data: BriefLinkMail): Promise<MailResult> {
    const url = escapeHtml(data.briefUrl);
    const html = this.cardLayout(
      `<p style="margin:0 0 12px;font-size:16px;font-weight:600;">${escapeHtml(data.briefTitle)}</p>
       <p style="margin:0 0 8px;font-size:15px;line-height:1.5;">Агентство «${escapeHtml(data.companyName)}» подготовило персональный бриф для «${escapeHtml(data.clientName)}».</p>
       <p style="margin:0 0 24px;font-size:15px;line-height:1.5;">Заполнение займёт 5–10 минут и не требует регистрации.</p>
       <p style="margin:0 0 24px;">
         <a href="${url}" style="display:inline-block;background:#0071e3;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 20px;border-radius:999px;">Заполнить бриф</a>
       </p>
       <p style="margin:0;font-size:12px;line-height:1.5;color:#6b7280;">Если кнопка не открывается, перейдите по ссылке:<br><a href="${url}" style="color:#0071e3;">${url}</a></p>`,
    );
    return this.transmit({
      to,
      subject: `${data.briefTitle} — ${data.companyName}`,
      text: `Агентство «${data.companyName}» просит заполнить бриф.\n\nЗаполнить бриф: ${data.briefUrl}`,
      html,
      logContext: 'бриф',
    });
  }

  async deliverReport(to: string, details: {
    title: string; companyName: string; url?: string; pdf?: Buffer;
  }): Promise<MailResult> {
    const url = details.url ? escapeHtml(details.url) : null;
    const text = `${details.companyName} · ${details.title}`;
    return this.transmit({
      to, subject: details.title, logContext: 'отчёт',
      text: url ? `${text}\n\nОткрыть отчёт: ${details.url}` : `${text}\n\nОтчёт во вложении.`,
      html: this.cardLayout(`<p>${escapeHtml(text)}</p>${url ? `<p><a href="${url}">Открыть отчёт</a></p>` : '<p>Отчёт во вложении.</p>'}`),
      attachment: details.pdf ? { filename: 'seo-report.pdf', content: details.pdf } : undefined,
    });
  }

  private async sendHtmlMail(params: OutgoingMail): Promise<boolean> {
    return (await this.transmit(params)).accepted;
  }

  private async transmit(params: OutgoingMail): Promise<MailResult> {
    const host = process.env.SMTP_HOST?.trim();
    const user = process.env.SMTP_USER?.trim();
    const isolatedSink = process.env.CRM_DEPLOYMENT === 'isolated-test' &&
      (host === '127.0.0.1' || host === 'localhost' || host === '::1');
    const mode = process.env.CRM_RUNTIME_SMTP_MODE;
    const allowed = process.env.CRM_SMTP_ALLOWED_RECIPIENTS?.toLowerCase().split(',');
    const recipient = params.to.trim().toLowerCase();
    const captureBlocked = mode === 'capture' && (!isolatedSink || !/^[^\s@,<>]+@(?:[^\s@,<>.]+\.)+test$/.test(recipient));
    const automated = process.platform !== 'darwin' || process.env.CI ||
      process.env.GITHUB_ACTIONS || process.env.NODE_ENV === 'test';
    const realBlocked = mode === 'real' &&
      (automated || !isEmail(recipient) || (allowed !== undefined && !allowed.includes(recipient)));
    if (captureBlocked || realBlocked) {
      this.logger.warn(`Адресат или сервер SMTP не разрешён профилем (${params.logContext})`);
      return { accepted: false, failureCode: 'SMTP_PROFILE_BLOCKED' };
    }
    if (!host || (!user && !isolatedSink)) {
      this.logger.warn(`SMTP не настроен (${params.logContext})`);
      return { accepted: false, failureCode: 'SMTP_UNAVAILABLE' };
    }

    try {
      const port = Number(process.env.SMTP_PORT) || 465;
      const secure = process.env.SMTP_SECURE === 'true';
      const transporter = nodemailer.createTransport({
        host, port, secure, requireTLS: mode === 'real' && !secure, auth: user ? { user, pass: process.env.SMTP_PASS ?? '' } : undefined,
        connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 8000,
      });
      const configuredFrom =
        process.env.SMTP_FROM?.trim() || user || 'crm@example.test';
      const address =
        configuredFrom.match(/<([^<>]+)>$/)?.[1]?.trim() ?? configuredFrom;
      const from =
        params.senderName && isEmail(address)
          ? { name: params.senderName.replace(/[\r\n]/g, ' '), address }
          : configuredFrom;
      const sent = await transporter.sendMail({
        from, to: params.to, subject: params.subject, text: params.text, html: params.html,
        attachments: params.attachment ? [{ ...params.attachment, contentType: 'application/pdf' }] : [],
      });
      if (sent.accepted.length !== 1 || sent.rejected.length) return { accepted: false, failureCode: 'SMTP_REJECTED' };
      this.logger.log(`SMTP принял письмо (${params.logContext})`);
      return { accepted: true };
    } catch (error) {
      const response = (error as { responseCode?: number })?.responseCode;
      const failureCode = response && Number.isInteger(response) && response >= 400 && response <= 599
        ? `SMTP_${response}` : 'SMTP_ERROR';
      this.logger.error(`Ошибка SMTP (${params.logContext}): ${failureCode}`);
      return { accepted: false, failureCode };
    }
  }

  private inviteText(data: InviteMail): string {
    const hello = data.recipientName ? `Здравствуйте, ${data.recipientName}!` : 'Здравствуйте!';
    return [
      hello,
      '',
      `${data.inviterName} приглашает вас в команду «${data.companyName}».`,
      `Роль: ${data.roleName}.`,
      '',
      `Принять приглашение и войти: ${data.inviteUrl}`,
    ].join('\n');
  }

  private inviteHtml(data: InviteMail): string {
    const hello = data.recipientName
      ? `Здравствуйте, ${escapeHtml(data.recipientName)}!`
      : 'Здравствуйте!';
    const url = escapeHtml(data.inviteUrl);
    return this.cardLayout(
      `<p style="margin:0 0 12px;font-size:16px;">${hello}</p>
       <p style="margin:0 0 8px;font-size:15px;line-height:1.5;">${escapeHtml(data.inviterName)} приглашает вас в команду «${escapeHtml(data.companyName)}».</p>
       <p style="margin:0 0 24px;font-size:15px;line-height:1.5;">Роль: <strong>${escapeHtml(data.roleName)}</strong>.</p>
       <p style="margin:0 0 24px;">
         <a href="${url}" style="display:inline-block;background:#0071e3;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 20px;border-radius:999px;">Принять приглашение и войти</a>
       </p>
       <p style="margin:0;font-size:12px;line-height:1.5;color:#6b7280;">Если кнопка не открывается, перейдите по ссылке:<br><a href="${url}" style="color:#0071e3;">${url}</a></p>`,
    );
  }

  private cardLayout(innerHtml: string): string {
    return `<!DOCTYPE html>
<html lang="ru">
<body style="margin:0;padding:24px;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#1d1d1f;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
    <tr><td align="center">
      <table role="presentation" width="480" cellspacing="0" cellpadding="0" style="max-width:480px;background:#ffffff;border-radius:24px;padding:32px;">
        <tr><td>${innerHtml}</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}
