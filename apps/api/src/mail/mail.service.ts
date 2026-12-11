import { Injectable, Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';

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
    return this.sendHtmlMail({
      to,
      subject: `Приглашение в «${data.companyName}»`,
      text: this.inviteText(data),
      html: this.inviteHtml(data),
      fallbackUrl: data.inviteUrl,
      logContext: 'приглашение',
      confidential: true,
    });
  }

  async sendAccountLink(to: string, url: string, subject: string): Promise<boolean> {
    const link = escapeHtml(url);
    return this.sendHtmlMail({
      to, subject, text: `${subject}: ${url}`,
      html: this.cardLayout(`<p><a href="${link}">${escapeHtml(subject)}</a></p>`),
      fallbackUrl: url,
      logContext: 'доступ к аккаунту',
      confidential: true,
    });
  }

  /** true, если SMTP принял письмо; при отсутствии SMTP или ошибке пишет [MailerDev] и возвращает false. */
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
      fallbackUrl: reportUrl,
      logContext: 'отчёт',
    });
  }

  async sendBriefLink(to: string, data: BriefLinkMail): Promise<boolean> {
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
    return this.sendHtmlMail({
      to,
      subject: `${data.briefTitle} — ${data.companyName}`,
      text: `Агентство «${data.companyName}» просит заполнить бриф.\n\nЗаполнить бриф: ${data.briefUrl}`,
      html,
      fallbackUrl: data.briefUrl,
      logContext: 'бриф',
    });
  }

  private async sendHtmlMail(params: {
    to: string;
    subject: string;
    text: string;
    html: string;
    fallbackUrl: string;
    logContext: string;
    confidential?: boolean;
  }): Promise<boolean> {
    const host = process.env.SMTP_HOST?.trim();
    const user = process.env.SMTP_USER?.trim();
    const isolatedSink = process.env.CRM_DEPLOYMENT === 'isolated-test' &&
      (host === '127.0.0.1' || host === 'localhost' || host === '::1');
    if (!host || (!user && !isolatedSink)) {
      this.logger.warn(`SMTP не настроен (${params.logContext})`);
      if (!params.confidential) this.devLog(params.to, params.fallbackUrl, params.logContext);
      return false;
    }

    try {
      const port = Number(process.env.SMTP_PORT) || 465;
      const secure = process.env.SMTP_SECURE === 'true';
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: user ? { user, pass: process.env.SMTP_PASS ?? '' } : undefined,
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 8000,
      });
      const from = process.env.SMTP_FROM?.trim() || user || 'crm@example.test';
      await transporter.sendMail({
        from,
        to: params.to,
        subject: params.subject,
        text: params.text,
        html: params.html,
      });
      this.logger.log(`SMTP принял письмо (${params.logContext})`);
      return true;
    } catch (error) {
      const code = (error as { code?: string })?.code ?? 'SMTP_ERROR';
      this.logger.error(`Ошибка SMTP (${params.logContext}): ${code}`);
      if (!params.confidential) this.devLog(params.to, params.fallbackUrl, params.logContext);
      return false;
    }
  }

  private devLog(to: string, url: string, context: string) {
    console.log(`[MailerDev] (${context}) Отправка на ${to}, ссылка: ${url}`);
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
