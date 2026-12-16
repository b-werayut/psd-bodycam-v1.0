import {
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Worker } from 'bullmq';
import type IORedis from 'ioredis';
import { parseJobId } from '../../common/queue/parse-job-id';
import { NOTIFICATION_PUSH, queueConnection, queuePrefix, type NotificationPushJob } from '../../common/queue/queue.constants';
import { isRecord } from '../../common/validation/record';
import { AuthCodePushService } from './auth-code-push.service';
import { NotificationPushService, type PushOutcome } from './notification-push.service';

export const NOTIFICATION_PUSH_CONCURRENCY = 4;
const CLOSE_TIMEOUT_MS = 10_000;

@Injectable()
export class NotificationPushWorker implements OnApplicationBootstrap, BeforeApplicationShutdown, OnApplicationShutdown {
  private readonly logger = new Logger(NotificationPushWorker.name);
  private worker: Worker<NotificationPushJob, PushOutcome> | null = null;
  private connection: IORedis | null = null;

  constructor(
    private readonly push: NotificationPushService,
    private readonly codes: AuthCodePushService,
  ) {}

  onApplicationBootstrap(): void {
    const url = (process.env.REDIS_URL ?? '').trim();
    if (!url) {
      this.logger.warn('REDIS_URL is not set, so the notification-push queue is not started, but the sweep still sends pushes');
      return;
    }
    const connection = queueConnection(url, 'worker');
    connection.on('error', (err) => this.logger.warn(`notification-push queue Redis: ${err.message}`));
    this.connection = connection;

    const worker = new Worker<NotificationPushJob, PushOutcome>(
      NOTIFICATION_PUSH,
      (job) => this.handle(job.data),
      { connection, prefix: queuePrefix(), concurrency: NOTIFICATION_PUSH_CONCURRENCY },
    );
    worker.on('error', (err) => this.logger.warn(`notification-push queue: ${err.message}`));
    worker.on('failed', (job, err) => this.logger.warn(`notification-push job ${job?.id ?? '?'} failed: ${err.message}`));
    this.worker = worker;
  }

  handle(data: unknown): Promise<PushOutcome> {
    if (isRecord(data) && 'authCodeRequestId' in data) return this.codes.deliver(parseJobId(data, 'authCodeRequestId'));
    return this.push.deliver(parseJobId(data, 'notificationId'));
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  private async stop(): Promise<void> {
    const { worker, connection } = this;
    this.worker = null;
    this.connection = null;
    if (worker) {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), CLOSE_TIMEOUT_MS);
      });
      const result = await Promise.race([worker.close().catch(() => undefined), timeout]);
      clearTimeout(timer);
      if (result === 'timeout') this.logger.warn(`Closing notification-push queue did not finish in ${CLOSE_TIMEOUT_MS} ms, disconnecting`);
    }
    connection?.disconnect();
  }
}
