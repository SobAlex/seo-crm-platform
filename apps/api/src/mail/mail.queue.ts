import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { BriefLinkMail, InviteMail, MailService } from './mail.service';

export type MailJob =
  | { kind: 'invite'; to: string; data: InviteMail }
  | { kind: 'brief'; to: string; data: BriefLinkMail }
  | { kind: 'report'; to: string; reportUrl: string; title: string; companyName: string };

interface BullQueueLike {
  add(
    name: string,
    data: MailJob,
    opts: { attempts: number; backoff: { type: string; delay: number }; removeOnComplete: number; removeOnFail: number },
  ): Promise<unknown>;
  close(): Promise<void>;
}

interface BullWorkerLike {
  on(event: string, cb: (...args: unknown[]) => void): void;
  close(): Promise<void>;
}

const MAX_ATTEMPTS = 3;
const BASE_RETRY_DELAY_MS = 2000;

@Injectable()
export class MailQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MailQueueService.name);
  private bullQueue: BullQueueLike | null = null;
  private bullWorker: BullWorkerLike | null = null;
  private readonly timers = new Set<NodeJS.Timeout>();

  constructor(private readonly mail: MailService) {}

  async onModuleInit(): Promise<void> {
    if (process.env.REDIS_ENABLED !== 'true') {
      this.logger.log('[MailQueueDev] Используется локальная неблокирующая очередь отправки писем (REDIS_ENABLED != true)');
      return;
    }

    try {
      const dynamicImport = new Function('m', 'return import(m)') as (m: string) => Promise<Record<string, unknown>>;
      const bullmq = (await dynamicImport('bullmq')) as {
        Queue: new (name: string, opts: { connection: { url: string } }) => BullQueueLike;
        Worker: new (
          name: string,
          processor: (job: { data: MailJob }) => Promise<void>,
          opts: { connection: { url: string } },
        ) => BullWorkerLike;
      };
      const connection = { url: process.env.REDIS_URL?.trim() || 'redis://127.0.0.1:6379' };
      this.bullQueue = new bullmq.Queue('mail', { connection });
      this.bullWorker = new bullmq.Worker(
        'mail',
        async (job) => {
          await this.dispatch(job.data);
        },
        { connection },
      );
      this.bullWorker.on('failed', (_job, err) => {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(`[MailQueue] Ошибка доставки в BullMQ: ${message}`);
      });
      this.logger.log('[MailQueue] Подключена очередь BullMQ / Redis');
    } catch (error) {
      this.bullQueue = null;
      this.bullWorker = null;
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(`[MailQueueDev] BullMQ недоступен (${reason}), используется локальная фоновая очередь`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    await this.bullWorker?.close().catch(() => {});
    await this.bullQueue?.close().catch(() => {});
  }

  /** Ставит письмо в фоновую очередь без ожидания SMTP. */
  enqueueMail(job: MailJob): void {
    if (this.bullQueue) {
      void this.bullQueue
        .add(job.kind, job, {
          attempts: MAX_ATTEMPTS,
          backoff: { type: 'exponential', delay: BASE_RETRY_DELAY_MS },
          removeOnComplete: 100,
          removeOnFail: 200,
        })
        .catch((error) => {
          const reason = error instanceof Error ? error.message : String(error);
          this.logger.warn(`[MailQueueDev] Ошибка постановки в BullMQ (${reason}), переключение на in-memory`);
          this.enqueueInMemory(job);
        });
      return;
    }
    this.enqueueInMemory(job);
  }

  private enqueueInMemory(job: MailJob): void {
    this.logger.log(`[MailQueueDev] Поставлено в очередь (${job.kind}) -> ${job.to}`);
    setImmediate(() => {
      void this.deliverWithRetry(job, 1);
    });
  }

  private async deliverWithRetry(job: MailJob, attempt: number): Promise<void> {
    try {
      await this.dispatch(job);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      if (attempt < MAX_ATTEMPTS) {
        const delay = BASE_RETRY_DELAY_MS * Math.pow(2, attempt - 1);
        this.logger.warn(`[MailQueueDev] Повтор (${job.kind} -> ${job.to}) попытка ${attempt + 1}/${MAX_ATTEMPTS} через ${delay}мс: ${detail}`);
        const timer = setTimeout(() => {
          this.timers.delete(timer);
          void this.deliverWithRetry(job, attempt + 1);
        }, delay);
        this.timers.add(timer);
      } else {
        this.logger.error(`[MailQueueDev] Исчерпаны попытки доставки (${job.kind} -> ${job.to}): ${detail}`);
      }
    }
  }

  private async dispatch(job: MailJob): Promise<void> {
    switch (job.kind) {
      case 'invite':
        await this.mail.sendInvite(job.to, job.data);
        return;
      case 'brief':
        await this.mail.sendBriefLink(job.to, job.data);
        return;
      case 'report':
        await this.mail.sendReportLink(job.to, job.reportUrl, job.title, job.companyName);
        return;
    }
  }
}
