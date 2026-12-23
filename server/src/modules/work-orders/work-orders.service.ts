import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import { AppException } from '../../common/errors/app-exception';
import { likePattern } from '../../common/http/page-query.dto';
import { paged, type Paged } from '../../common/http/paged';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { BookingJobs, Devices, Teams, WorkOrderEvents, WorkOrders } from '../../db/schema';
import { resolveDeviceRefs } from '../devices/device-refs';
import { DeviceStatusDisplayService } from '../devices/device-status-display.service';
import { hiddenFrom, visibleDeviceCondition, type DeviceViewer } from '../devices/device-visibility';
import type { QueryWorkOrdersDto } from './dto/query-work-orders.dto';
import { selectWorkOrderRecords } from './work-order-records.query';
import {
  camerasOf,
  toWorkOrderDetail,
  toWorkOrderEvent,
  toWorkOrderRow,
  type WorkOrderRecord,
  type WorkOrderRow,
} from './work-order.view';
import { firstRow } from '../../common/validation/present';
import type { DeviceId } from '../../db/ids';

const notFound = () => new AppException(404, 'NOT_FOUND', 'ไม่พบใบงาน');

@Injectable()
export class WorkOrdersService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly display: DeviceStatusDisplayService,
  ) {}

  private base() {
    return selectWorkOrderRecords(this.db);
  }

  private async camerasFor(viewer: DeviceViewer, records: Pick<WorkOrderRecord, 'deviceRefs'>[]) {
    const refs = [...new Set(records.flatMap((r) => r.deviceRefs ?? []))];
    const resolved = await resolveDeviceRefs(this.db, refs);
    const hidden = new Set([...resolved].filter(([, d]) => hiddenFrom(viewer, d)).map(([ref]) => ref));
    const devices = new Map<string, { id: DeviceId; vendorDeviceId: string }>();
    for (const d of resolved.values()) {
      if (!hiddenFrom(viewer, d)) devices.set(String(d.id), { id: d.id, vendorDeviceId: d.vendorDeviceId });
    }
    const statuses = await this.display.statuses([...devices.values()]);
    return (record: Pick<WorkOrderRecord, 'deviceRefs'>) =>
      camerasOf(record.deviceRefs?.filter((ref) => !hidden.has(ref)) ?? null, resolved, statuses);
  }

  async list(viewer: DeviceViewer, query: QueryWorkOrdersDto): Promise<Paged<WorkOrderRow>> {
    const where: (SQL | undefined)[] = [];
    if (query.deviceId !== undefined) where.push(await this.cameraCondition(viewer, query.deviceId));
    if (query.status !== undefined) where.push(eq(WorkOrders.Status, query.status));
    const q = query.q?.trim();
    if (q) {
      const pattern = likePattern(q);
      where.push(
        or(
          ilike(WorkOrders.WorkOrderNo, pattern),
          ilike(BookingJobs.ExternalJobNo, pattern),
          ilike(BookingJobs.ExternalJobId, pattern),
          ilike(BookingJobs.DoNo, pattern),
          ilike(BookingJobs.ShNo, pattern),
          ilike(Teams.Name, pattern),
        ),
      );
    }
    let condition = where.length ? and(...where) : undefined;
    const cameraMatches = query.cameraStatus
      ? await this.cameraStatusMatches(viewer, condition, query.cameraStatus)
      : null;
    if (cameraMatches) {
      if (!cameraMatches.ids.length) return paged([], 0, query.page, query.pageSize);
      condition = and(condition, inArray(WorkOrders.Id, cameraMatches.ids));
    }

    const { total } = firstRow(await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(WorkOrders)
      .innerJoin(BookingJobs, eq(BookingJobs.Id, WorkOrders.BookingJobId))
      .leftJoin(Teams, eq(Teams.Id, WorkOrders.TeamId))
      .where(condition));

    const records = await this.base()
      .where(condition)
      .orderBy(
        sql`case when ${WorkOrders.Status} in (6, 1) then 0 else 1 end`,
        desc(sql`coalesce(${WorkOrders.OpenedAt}, ${BookingJobs.PlannedStartAt}, ${WorkOrders.CreatedAt})`),
        desc(WorkOrders.Id),
      )
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    const camerasOf = cameraMatches?.camerasOf ?? await this.camerasFor(viewer, records);
    return paged(
      records.map((r) => toWorkOrderRow(r, camerasOf(r))),
      total,
      query.page,
      query.pageSize,
    );
  }

  async detail(viewer: DeviceViewer, id: string, fullBooking: boolean) {
    const record = await this.find(id);
    const camerasOf = await this.camerasFor(viewer, [record]);
    return toWorkOrderDetail(record, camerasOf(record), fullBooking);
  }

  private async cameraStatusMatches(viewer: DeviceViewer, condition: SQL | undefined, status: 'online' | 'offline') {
    const candidates = await this.db
      .select({ id: WorkOrders.Id, deviceRefs: BookingJobs.DeviceRefs })
      .from(WorkOrders)
      .innerJoin(BookingJobs, eq(BookingJobs.Id, WorkOrders.BookingJobId))
      .leftJoin(Teams, eq(Teams.Id, WorkOrders.TeamId))
      .where(condition);
    const camerasOf = await this.camerasFor(viewer, candidates);
    const ids = candidates
      .filter((record) => camerasOf(record).some((camera) => camera.platformState === status))
      .map((record) => record.id);
    return { ids, camerasOf };
  }

  async cameras(viewer: DeviceViewer, id: string) {
    const record = await this.find(id);
    const camerasOf = await this.camerasFor(viewer, [record]);
    return camerasOf(record);
  }

  private async cameraCondition(viewer: DeviceViewer, deviceId: string): Promise<SQL> {
    const [device] = await this.db.select({
      id: Devices.Id, code: Devices.DeviceCode, vendorId: Devices.VendorDeviceId, serial: Devices.SerialNo,
    }).from(Devices).where(and(eq(Devices.Id, BigInt(deviceId)), eq(Devices.IsDeleted, false), visibleDeviceCondition(viewer)));
    if (!device) return sql`false`;
    const refs = [device.code, device.vendorId, device.serial].filter((ref): ref is string => Boolean(ref));
    const resolved = await resolveDeviceRefs(this.db, refs);
    const aliases = [...new Set(refs.filter((ref) => resolved.get(ref)?.id === device.id)
      .map((ref) => ref.trim().toLowerCase()))];
    if (!aliases.length) return sql`false`;
    return sql`exists (
      select 1 from unnest(${BookingJobs.DeviceRefs}) as camera_ref(value)
      where lower(btrim(camera_ref.value)) in (${sql.join(aliases.map((ref) => sql`${ref}`), sql`, `)})
    )`;
  }

  async events(id: string) {
    await this.find(id);
    const rows = await this.db
      .select({
        id: WorkOrderEvents.Id,
        eventType: WorkOrderEvents.EventType,
        fromStatus: WorkOrderEvents.FromStatus,
        toStatus: WorkOrderEvents.ToStatus,
        source: WorkOrderEvents.Source,
        actorUserId: WorkOrderEvents.ActorUserId,
        trackingSessionId: WorkOrderEvents.TrackingSessionId,
        reason: WorkOrderEvents.Reason,
        detail: WorkOrderEvents.Detail,
        occurredAt: WorkOrderEvents.OccurredAt,
      })
      .from(WorkOrderEvents)
      .where(eq(WorkOrderEvents.WorkOrderId, BigInt(id)))
      .orderBy(asc(WorkOrderEvents.OccurredAt), asc(WorkOrderEvents.Id));
    return { data: rows.map(toWorkOrderEvent) };
  }

  private async find(id: string): Promise<WorkOrderRecord> {
    if (!/^\d{1,18}$/.test(id)) throw notFound();
    const [record] = await this.base().where(eq(WorkOrders.Id, BigInt(id))).limit(1);
    if (!record) throw notFound();
    return record;
  }
}
