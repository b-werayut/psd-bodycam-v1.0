import {
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Worker, type Queue } from 'bullmq';
import type IORedis from 'ioredis';
import { parseJobId } from '../../common/queue/parse-job-id';
import { queueConnection, queuePrefix } from '../../common/queue/queue.constants';
import type { DrizzleDB } from '../../db/db.types';
import { failStuckExports, queuedExportIds, type ExportJobKind } from './export-job-store';
import { errorName } from '../../common/errors/describe-error';

const CLOSE_TIMEOUT_MS = 10_000;
const LOCK_DURATION_MS = 120_000;

export type ExportJobData = { exportId: string };

export type ExportJobProcessor = {
  process(exportId: bigint): Promise<void>;
  abortActive(): void;
};

export async function requeueExports(
  queue: Queue<ExportJobData>,
  ids: readonly bigint[],
  kind: ExportJobKind,
  logger: Logger,
): Promise<number> {
  let added = 0;
  for (const id of ids) {
    try {
      await queue.add('export', { exportId: String(id) }, { jobId: kind.jobId(id) });
      added += 1;
    } catch (error) {
      logger.warn(`Could not re-enqueue ${kind.label} ${id}: ${errorName(error)}`);
    }
  }
  return added;
}

export abstract class ExportJobWorker implements OnApplicationBootstrap, BeforeApplicationShutdown, OnApplicationShutdown {
  protected readonly logger = new Logger(this.constructor.name);
  private worker: Worker<ExportJobData> | null = null;
  private connection: IORedis | null = null;

  protected constructor(
    private readonly db: DrizzleDB,
    private readonly processor: ExportJobProcessor,
    private readonly queue: Queue<ExportJobData> | null,
    private readonly kind: ExportJobKind,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const name = this.kind.queueName;
    const url = (process.env.REDIS_URL ?? '').trim();
    if (!url) {
      this.logger.warn(`REDIS_URL is not set, so the ${name} queue is not started`);
    } else {
      const connection = queueConnection(url, 'worker');
      connection.on('error', (err) => this.logger.warn(`${name} queue Redis: ${err.message}`));
      this.connection = connection;
      const worker = new Worker<ExportJobData>(name, (job) => this.processor.process(parseJobId(job.data, 'exportId')), {
        connection,
        prefix: queuePrefix(),
        concurrency: this.kind.limits().concurrency,
        lockDuration: LOCK_DURATION_MS,
      });
      worker.on('error', (err) => this.logger.warn(`${name} queue: ${err.message}`));
      worker.on('failed', (job, err) => this.logger.warn(`${name} job ${job?.id ?? '?'} failed: ${err.name}`));
      this.worker = worker;
    }
    await this.recoverOnStart().catch((err: unknown) =>
      this.logger.warn(`Recovery of ${this.kind.label}s failed: ${errorName(err)}`),
    );
  }

  async recoverOnStart(): Promise<void> {
    const cutoff = new Date(Date.now() - this.kind.limits().timeoutMs);
    const stale = await failStuckExports(this.db, this.kind.table, cutoff);
    if (stale.length) this.logger.warn(`Failed ${stale.length} ${this.kind.label}(s) stuck in Processing`);
    if (!this.queue) return;
    await requeueExports(this.queue, await queuedExportIds(this.db, this.kind.table), this.kind, this.logger);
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
    this.processor.abortActive();
    if (worker) {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), CLOSE_TIMEOUT_MS);
      });
      const result = await Promise.race([worker.close().catch(() => undefined), timeout]);
      clearTimeout(timer);
      if (result === 'timeout') {
        this.logger.warn(`Closing ${this.kind.queueName} queue did not finish in ${CLOSE_TIMEOUT_MS} ms, disconnecting`);
      }
    }
    connection?.disconnect();
  }
}
