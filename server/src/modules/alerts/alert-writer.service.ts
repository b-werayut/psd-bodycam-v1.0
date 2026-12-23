import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { Alerts } from '../../db/schema';
import { AlertPublisher } from './alert-publisher.service';
import { ALERT_STATUS, type AlertType } from './alert-types';
import type { AlertId, DeviceId } from '../../db/ids';

export type RaiseAlertInput = {
  alertType: AlertType;
  severity: 1 | 2 | 3;
  deviceId?: DeviceId;
  title: string;
  message: string;
  data?: Record<string, unknown>;
  dedupeKey: string;
};

@Injectable()
export class AlertWriterService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly publisher: AlertPublisher,
  ) {}

  async raise(input: RaiseAlertInput): Promise<AlertId | null> {
    const [row] = await this.db
      .insert(Alerts)
      .values({
        AlertType: input.alertType,
        Severity: input.severity,
        Status: ALERT_STATUS.NEW,
        DeviceId: input.deviceId ?? null,
        Title: input.title,
        Message: input.message,
        Data: input.data ?? null,
        DedupeKey: input.dedupeKey,
      })
      .onConflictDoNothing({ target: Alerts.DedupeKey, where: sql`${Alerts.Status} in (1, 2)` })
      .returning({ id: Alerts.Id, occurredAt: Alerts.OccurredAt });
    if (!row) return null;

    await this.publisher.publish(input.alertType, 'alert:new', {
      alertId: String(row.id),
      alertType: input.alertType,
      severity: input.severity,
      title: input.title,
      message: input.message,
      deviceId: input.deviceId === undefined ? null : String(input.deviceId),
      occurredAt: row.occurredAt.toISOString(),
    });
    return row.id;
  }

  async resolve(dedupeKey: string): Promise<number> {
    const rows = await this.db
      .update(Alerts)
      .set({ Status: ALERT_STATUS.RESOLVED, ResolvedAt: sql`now()` })
      .where(and(eq(Alerts.DedupeKey, dedupeKey), inArray(Alerts.Status, [ALERT_STATUS.NEW, ALERT_STATUS.ACKNOWLEDGED])))
      .returning({ id: Alerts.Id, alertType: Alerts.AlertType });
    for (const row of rows) {
      await this.publisher.publish(row.alertType, 'alert:changed', {
        alertId: String(row.id),
        alertType: row.alertType,
        status: ALERT_STATUS.RESOLVED,
      });
    }
    return rows.length;
  }
}
