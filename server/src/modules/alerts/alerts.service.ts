import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { alias, type PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { AuthUser } from '../../common/auth/auth-user';
import type { RoleCode } from '../../common/auth/permission-catalog';
import { AppException } from '../../common/errors/app-exception';
import { paged, type Paged } from '../../common/http/paged';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { Alerts, Devices, Roles, Users } from '../../db/schema';
import { AlertPublisher } from './alert-publisher.service';
import { ALERT_STATUS, visibleAlertTypes } from './alert-types';
import { toAlertRow, type AlertActor, type AlertRecord, type AlertRow } from './alert.view';
import type { QueryAlertsDto } from './dto/query-alerts.dto';
import { firstRow } from '../../common/validation/present';
import type { AlertId, DeviceId } from '../../db/ids';

const ID_PATTERN = /^[1-9]\d{0,17}$/;

const notFound = () => new AppException(404, 'ALERT_NOT_FOUND', 'ไม่พบการแจ้งเตือน');

const ackUser = alias(Users, 'AckUser');
const ackRole = alias(Roles, 'AckRole');
const resolveUser = alias(Users, 'ResolveUser');
const resolveRole = alias(Roles, 'ResolveRole');

const recordColumns = {
  id: Alerts.Id,
  alertType: Alerts.AlertType,
  severity: Alerts.Severity,
  status: Alerts.Status,
  title: Alerts.Title,
  message: Alerts.Message,
  deviceId: Alerts.DeviceId,
  deviceCode: Devices.DeviceCode,
  deviceName: Devices.Name,
  occurredAt: Alerts.OccurredAt,
  acknowledgedAt: Alerts.AcknowledgedAt,
  ackUsername: ackUser.Username,
  ackFirstName: ackUser.FirstName,
  ackLastName: ackUser.LastName,
  ackRoleCode: ackRole.Code,
  resolvedAt: Alerts.ResolvedAt,
  resolveUsername: resolveUser.Username,
  resolveFirstName: resolveUser.FirstName,
  resolveLastName: resolveUser.LastName,
  resolveRoleCode: resolveRole.Code,
} as const;

type RecordRow = {
  id: AlertId;
  alertType: number;
  severity: number;
  status: number;
  title: string | null;
  message: string | null;
  deviceId: DeviceId | null;
  deviceCode: string | null;
  deviceName: string | null;
  occurredAt: Date;
  acknowledgedAt: Date | null;
  ackUsername: string | null;
  ackFirstName: string | null;
  ackLastName: string | null;
  ackRoleCode: RoleCode | null;
  resolvedAt: Date | null;
  resolveUsername: string | null;
  resolveFirstName: string | null;
  resolveLastName: string | null;
  resolveRoleCode: RoleCode | null;
};

const actor = (
  username: string | null,
  firstName: string | null,
  lastName: string | null,
  roleCode: RoleCode | null,
): AlertActor => (username === null ? null : { username, firstName, lastName, roleCode });

const toRecord = (row: RecordRow): AlertRecord => ({
  id: row.id,
  alertType: row.alertType,
  severity: row.severity,
  status: row.status,
  title: row.title,
  message: row.message,
  deviceId: row.deviceId,
  deviceCode: row.deviceCode,
  deviceName: row.deviceName,
  occurredAt: row.occurredAt,
  acknowledgedAt: row.acknowledgedAt,
  acknowledgedBy: actor(row.ackUsername, row.ackFirstName, row.ackLastName, row.ackRoleCode),
  resolvedAt: row.resolvedAt,
  resolvedBy: actor(row.resolveUsername, row.resolveFirstName, row.resolveLastName, row.resolveRoleCode),
});

@Injectable()
export class AlertsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly publisher: AlertPublisher,
  ) {}

  async list(query: QueryAlertsDto, viewer: AuthUser): Promise<Paged<AlertRow>> {
    const types = visibleAlertTypes(viewer.roleCode);
    if (!types.length) return paged([], 0, query.page, query.pageSize);
    const where = and(
      inArray(Alerts.AlertType, types),
      query.status === undefined ? undefined : eq(Alerts.Status, query.status),
    );
    const [totals, rows] = await Promise.all([
      this.db.select({ total: count() }).from(Alerts).where(where),
      this.records(where)
        .orderBy(desc(Alerts.OccurredAt), desc(Alerts.Id))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return paged(
      rows.map((row) => toAlertRow(toRecord(row), viewer)),
      firstRow(totals).total,
      query.page,
      query.pageSize,
    );
  }

  async counts(viewer: AuthUser): Promise<{ new: number; acknowledged: number }> {
    const types = visibleAlertTypes(viewer.roleCode);
    if (!types.length) return { new: 0, acknowledged: 0 };
    const row = firstRow(await this.db
      .select({
        new: sql<number>`count(*) filter (where ${Alerts.Status} = ${ALERT_STATUS.NEW})::int`,
        acknowledged: sql<number>`count(*) filter (where ${Alerts.Status} = ${ALERT_STATUS.ACKNOWLEDGED})::int`,
      })
      .from(Alerts)
      .where(inArray(Alerts.AlertType, types)));
    return { new: row.new, acknowledged: row.acknowledged };
  }

  acknowledge(id: string, viewer: AuthUser): Promise<AlertRow> {
    return this.transition(id, viewer, [ALERT_STATUS.NEW], ALERT_STATUS.ACKNOWLEDGED, {
      Status: ALERT_STATUS.ACKNOWLEDGED,
      AcknowledgedAt: sql`now()`,
      AcknowledgedBy: viewer.id,
    });
  }

  resolve(id: string, viewer: AuthUser): Promise<AlertRow> {
    return this.transition(id, viewer, [ALERT_STATUS.NEW, ALERT_STATUS.ACKNOWLEDGED], ALERT_STATUS.RESOLVED, {
      Status: ALERT_STATUS.RESOLVED,
      ResolvedAt: sql`now()`,
      ResolvedBy: viewer.id,
    });
  }

  private records(where: SQL | undefined) {
    return this.db
      .select(recordColumns)
      .from(Alerts)
      .leftJoin(Devices, eq(Devices.Id, Alerts.DeviceId))
      .leftJoin(ackUser, eq(ackUser.Id, Alerts.AcknowledgedBy))
      .leftJoin(ackRole, eq(ackRole.Id, ackUser.RoleId))
      .leftJoin(resolveUser, eq(resolveUser.Id, Alerts.ResolvedBy))
      .leftJoin(resolveRole, eq(resolveRole.Id, resolveUser.RoleId))
      .where(where)
      .$dynamic();
  }

  private async transition(
    rawId: string,
    viewer: AuthUser,
    from: number[],
    to: 2 | 3,
    set: PgUpdateSetSource<typeof Alerts>,
  ): Promise<AlertRow> {
    const types = visibleAlertTypes(viewer.roleCode);
    if (!types.length || !ID_PATTERN.test(rawId)) throw notFound();
    const visible = and(eq(Alerts.Id, BigInt(rawId)), inArray(Alerts.AlertType, types));
    const [updated] = await this.db
      .update(Alerts)
      .set(set)
      .where(and(visible, inArray(Alerts.Status, from)))
      .returning({ alertType: Alerts.AlertType });
    if (!updated) {
      const [current] = await this.db.select({ status: Alerts.Status }).from(Alerts).where(visible);
      if (!current) throw notFound();
      throw new AppException(409, 'ALERT_STATE_CONFLICT', 'การแจ้งเตือนนี้ถูกเปลี่ยนสถานะแล้ว', {
        status: current.status,
      });
    }
    await this.publisher.publish(updated.alertType, 'alert:changed', {
      alertId: rawId,
      alertType: updated.alertType,
      status: to,
    });
    const [row] = await this.records(visible);
    if (!row) throw notFound();
    return toAlertRow(toRecord(row), viewer);
  }
}
