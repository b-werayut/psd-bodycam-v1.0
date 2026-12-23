import type { Logger } from '@nestjs/common';
import type { DrizzleDB } from '../../db/db.types';
import { markExportFailed, type ExportJobKind } from './export-job-store';
import { errorName } from '../../common/errors/describe-error';

export type ExportRun = {
  signal: AbortSignal;
  end(): void;
};

export class ExportRuns {
  private readonly active = new Map<bigint, AbortController>();
  private stopReason: (() => Error) | null = null;

  get isStopping(): boolean {
    return this.stopReason !== null;
  }

  abortAll(reason: () => Error): void {
    this.stopReason = reason;
    for (const controller of this.active.values()) controller.abort(reason());
  }

  begin(id: bigint, timeoutMs: number, timeoutReason: () => Error): ExportRun {
    const controller = new AbortController();
    if (this.stopReason) controller.abort(this.stopReason());
    const timer = setTimeout(() => controller.abort(timeoutReason()), timeoutMs);
    timer.unref();
    this.active.set(id, controller);
    return {
      signal: controller.signal,
      end: () => {
        clearTimeout(timer);
        this.active.delete(id);
      },
    };
  }
}

export async function recordExportFailure(
  db: DrizzleDB,
  kind: ExportJobKind,
  id: bigint,
  message: string,
  logger: Logger,
): Promise<void> {
  await markExportFailed(db, kind.table, id, message).catch((dbError: unknown) =>
    logger.error(`Could not record failure of ${kind.label} ${id} (${errorName(dbError)})`),
  );
}
