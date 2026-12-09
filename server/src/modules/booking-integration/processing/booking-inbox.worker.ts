import {
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Worker } from 'bullmq';
import type IORedis from 'ioredis';
import { parseJobId } from '../../../common/queue/parse-job-id';
import { BOOKING_INBOX, queueConnection, queuePrefix, type BookingInboxJob } from '../../../common/queue/queue.constants';
import { safeErrorSummary } from '../inbound/inbound-call-log.service';
import { BookingInboxProcessor, type InboxOutcome } from './booking-inbox.processor';

export const BOOKING_INBOX_CONCURRENCY = 4;
const CLOSE_TIMEOUT_MS = 10_000;

@Injectable()
export class BookingInboxWorker implements OnApplicationBootstrap, BeforeApplicationShutdown, OnApplicationShutdown {
  private readonly logger = new Logger(BookingInboxWorker.name);
  private worker: Worker<BookingInboxJob, InboxOutcome> | null = null;
  private connection: IORedis | null = null;

  constructor(private readonly processor: BookingInboxProcessor) {}

  onApplicationBootstrap(): void {
    const url = (process.env.REDIS_URL ?? '').trim();
    if (!url) {
      this.logger.warn('REDIS_URL is not set, so the booking-inbox queue is not started');
      return;
    }
    const connection = queueConnection(url, 'worker');
    connection.on('error', (err) => this.logger.warn(`booking-inbox queue Redis: ${err.message}`));
    this.connection = connection;

    const worker = new Worker<BookingInboxJob, InboxOutcome>(
      BOOKING_INBOX,
      (job) => this.processor.process(parseJobId(job.data, 'inboxId')),
      { connection, prefix: queuePrefix(), concurrency: BOOKING_INBOX_CONCURRENCY },
    );
    worker.on('error', (err) => this.logger.warn(`booking-inbox queue: ${err.message}`));
    worker.on('failed', (job, err) =>
      this.logger.warn(`booking-inbox job ${job?.id ?? '?'} failed: ${safeErrorSummary(err)}`),
    );
    this.worker = worker;
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  isRunning(): boolean {
    return this.worker !== null;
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
      if (result === 'timeout') this.logger.warn(`Closing booking-inbox queue did not finish in ${CLOSE_TIMEOUT_MS} ms, disconnecting`);
    }
    connection?.disconnect();
  }
}
