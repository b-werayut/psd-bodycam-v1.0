import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, isNotNull, sql, type SQL } from 'drizzle-orm';
import type { AuthUser } from '../../common/auth/auth-user';
import { isTeamScoped, type PermissionCode } from '../../common/auth/permission-catalog';
import { AppException } from '../../common/errors/app-exception';
import { paged } from '../../common/http/paged';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { BookingJobs, Devices, DeviceState, TrackingSessions, Users, WorkOrders } from '../../db/schema';
import { resolveDeviceRefs } from '../devices/device-refs';
import { hiddenFrom, notMissingDevice } from '../devices/device-visibility';
import { DeviceStatusDisplayService } from '../devices/device-status-display.service';
import type { DisplayState } from '../device-status/observation';
import { selectWorkOrderRecords } from '../work-orders/work-order-records.query';
import { bookingFullOf, bookingSummaryOf, type WorkOrderRecord } from '../work-orders/work-order.view';
import type {
  MobileJobCameraDto,
  MobileJobDetailCameraDto,
  MobileJobDetailDto,
  MobileJobPageDto,
  MobileJobRowDto,
} from './dto/mobile-job.dto';
import type { MobileCameraPositionDto, MobileMeDto, MobileTeamDto } from './dto/mobile-me.dto';
import type { QueryMobileJobsDto } from './dto/query-mobile-jobs.dto';
import { TeamScopeService } from './team-scope.service';
import { present, firstRow } from '../../common/validation/present';
import type { DeviceId, WorkOrderId } from '../../db/ids';

const OPEN = 1;
const CLOSED = 2;
const CANCELLED = 3;
const PLANNED = 6;
const RETIRED = 4;
const RECENT_DAYS = 7;

const notFound = () => new AppException(404, 'NOT_FOUND', 'ไม่พบใบงาน');
const iso = (d: Date | null) => (d ? d.toISOString() : null);

const STATUS_FILTER: Record<NonNullable<QueryMobileJobsDto['status']> | 'active', SQL> = {
  active: inArray(WorkOrders.Status, [OPEN, PLANNED]),
  planned: eq(WorkOrders.Status, PLANNED),
  open: eq(WorkOrders.Status, OPEN),
  recent: present(
    and(
      inArray(WorkOrders.Status, [CLOSED, CANCELLED]),
      gte(WorkOrders.ClosedAt, sql`now() - make_interval(days => ${RECENT_DAYS})`),
    ),
    'recent job filter',
  ),
};

const ACTIVE_ORDER = [
  sql`case when ${WorkOrders.Status} = ${OPEN} then 0 else 1 end`,
  sql`(case when ${WorkOrders.Status} = ${OPEN} then ${BookingJobs.BookingCheckInAt} end) desc nulls last`,
  sql`(case when ${WorkOrders.Status} = ${PLANNED} then ${BookingJobs.PlannedStartAt} end) asc nulls last`,
  sql`(case when ${WorkOrders.Status} = ${OPEN} then ${WorkOrders.Id} end) desc nulls last`,
  asc(WorkOrders.Id),
];

const RECENT_ORDER = [desc(WorkOrders.ClosedAt), desc(WorkOrders.Id)];

type CameraStatus = { platformState: DisplayState | null; platformStatusFetchedAt: string | null };

const NO_STATUS: CameraStatus = { platformState: null, platformStatusFetchedAt: null };

const teamOf = (r: WorkOrderRecord): MobileTeamDto | null =>
  r.teamId !== null
    ? { id: String(r.teamId), code: present(r.teamCode, 'team code'), name: present(r.teamName, 'team name') }
    : null;

@Injectable()
export class MobileService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly scope: TeamScopeService,
    private readonly settings: SettingsService,
    private readonly display: DeviceStatusDisplayService,
  ) {}

  async me(user: AuthUser): Promise<MobileMeDto> {
    assertTeamScope(user);
    const account = firstRow(await this.db
      .select({
        username: Users.Username,
        firstName: Users.FirstName,
        lastName: Users.LastName,
        employeeRef: Users.BookingEmployeeRef,
      })
      .from(Users)
      .where(eq(Users.Id, user.id)));
    const team = await this.scope.teamOf(user.id);
    const cameras = await this.scope.cameras(user.id);
    const statusOf = await this.cameraStatuses(user, cameras);
    const positionOf = await this.lastPositions(user, cameras.map((c) => c.id));
    return {
      user: { id: String(user.id), ...account },
      team: team ? { id: String(team.id), code: team.code, name: team.name } : null,
      cameras: cameras.map((c) => ({
        deviceId: String(c.id),
        deviceCode: c.deviceCode,
        name: c.name,
        kind: c.kind,
        ...statusOf(c.id),
        lastPosition: positionOf(c.id),
      })),
    };
  }

  private async lastPositions(
    user: AuthUser,
    deviceIds: DeviceId[],
  ): Promise<(deviceId: DeviceId) => MobileCameraPositionDto | null> {
    if (!deviceIds.length || !hasPermission(user, 'tracking:view')) return () => null;
    const rows = await this.db
      .select({
        deviceId: DeviceState.DeviceId,
        lat: DeviceState.LastLat,
        lng: DeviceState.LastLng,
        speedKph: DeviceState.LastSpeedKph,
        heading: DeviceState.LastHeading,
        recordedAt: DeviceState.LastFixAt,
      })
      .from(DeviceState)
      .where(
        and(
          inArray(DeviceState.DeviceId, deviceIds),
          eq(DeviceState.LastFixValid, true),
          isNotNull(DeviceState.LastFixAt),
          isNotNull(DeviceState.LastLat),
          isNotNull(DeviceState.LastLng),
        ),
      );
    const byId = new Map(
      rows.map((r) => [
        r.deviceId,
        {
          lat: present(r.lat, 'last latitude'),
          lng: present(r.lng, 'last longitude'),
          speedKph: r.speedKph,
          heading: r.heading,
          recordedAt: present(r.recordedAt, 'last fix time').toISOString(),
        },
      ]),
    );
    return (deviceId) => byId.get(deviceId) ?? null;
  }

  async jobs(user: AuthUser, query: QueryMobileJobsDto): Promise<MobileJobPageDto> {
    assertTeamScope(user);
    const inScope = this.scope.jobCondition(user.id, await this.scope.teamOf(user.id));
    const where = and(inScope, STATUS_FILTER[query.status ?? 'active']);

    const { total } = firstRow(await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(WorkOrders)
      .innerJoin(BookingJobs, eq(BookingJobs.Id, WorkOrders.BookingJobId))
      .where(where));

    const records = await selectWorkOrderRecords(this.db)
      .where(where)
      .orderBy(...(query.status === 'recent' ? RECENT_ORDER : ACTIVE_ORDER))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    const camerasOf = (await this.jobRefs(user, records)).cameras;
    return paged(
      records.map((r) => toJobRow(r, camerasOf(r))),
      total,
      query.page,
      query.pageSize,
    );
  }

  async job(user: AuthUser, id: string): Promise<MobileJobDetailDto> {
    assertTeamScope(user);
    if (!/^\d{1,18}$/.test(id)) throw notFound();
    const inScope = this.scope.jobCondition(user.id, await this.scope.teamOf(user.id));
    const [record] = await selectWorkOrderRecords(this.db)
      .where(and(eq(WorkOrders.Id, BigInt(id)), inScope))
      .limit(1);
    if (!record) throw notFound();

    const leaderName = `${record.leaderFirstName ?? ''} ${record.leaderLastName ?? ''}`.trim();
    const refs = await this.jobRefs(user, [record]);
    return {
      workOrderId: String(record.id),
      workOrderNo: record.workOrderNo,
      status: record.status,
      title: record.title,
      booking: hasPermission(user, 'booking:read') ? bookingFullOf(record, refs.visibleRefs(record)) : bookingSummaryOf(record),
      team: teamOf(record),
      leader: record.leaderId !== null ? { id: String(record.leaderId), name: leaderName } : null,
      cameras: await this.detailCameras(user, refs.cameras(record)),
      sessions: await this.sessionsOf(record.id),
    };
  }

  private async jobRefs(user: AuthUser, records: WorkOrderRecord[]) {
    const resolved = await resolveDeviceRefs(this.db, records.flatMap((r) => r.deviceRefs ?? []));
    const visibleRefs = (record: WorkOrderRecord) =>
      (record.deviceRefs ?? []).filter((ref) => {
        const device = resolved.get(ref);
        return !device || !hiddenFrom(user, device);
      });
    const cameras = (record: WorkOrderRecord): MobileJobCameraDto[] => {
      const seen = new Set<DeviceId>();
      return visibleRefs(record).flatMap((ref) => {
        const device = resolved.get(ref);
        if (!device || seen.has(device.id)) return [];
        seen.add(device.id);
        return [{ deviceId: String(device.id), deviceCode: device.deviceCode, name: device.name }];
      });
    };
    return { visibleRefs, cameras };
  }

  private async detailCameras(user: AuthUser, cameras: MobileJobCameraDto[]): Promise<MobileJobDetailCameraDto[]> {
    if (!cameras.length) return [];
    const devices = await this.db
      .select({
        id: Devices.Id,
        vendorDeviceId: Devices.VendorDeviceId,
        kind: Devices.Kind,
        streamingEnabled: Devices.StreamingEnabled,
        status: Devices.Status,
      })
      .from(Devices)
      .where(inArray(Devices.Id, cameras.map((c) => BigInt(c.deviceId))));
    const byId = new Map(devices.map((d) => [String(d.id), d]));
    const liveAllowed = hasPermission(user, 'streaming:view-live') && (await this.settings.getBool('streaming.enabled'));
    const scoped = liveAllowed ? new Set((await this.scope.cameras(user.id)).map((c) => String(c.id))) : new Set<string>();
    const statusOf = await this.cameraStatuses(user, devices);

    return cameras.map((camera) => {
      const device = byId.get(camera.deviceId);
      const canView = !!device && scoped.has(camera.deviceId) && device.streamingEnabled && device.status !== RETIRED;
      return {
        ...camera,
        kind: device?.kind ?? 1,
        ...statusOf(device?.id ?? null),
        availableActions: canView ? ['viewLive' as const] : [],
      };
    });
  }

  private async cameraStatuses(
    user: AuthUser,
    devices: readonly { id: DeviceId; vendorDeviceId: string }[],
  ): Promise<(deviceId: DeviceId | null) => CameraStatus> {
    if (!hasPermission(user, 'devices:read')) return () => NO_STATUS;
    const statuses = await this.display.statuses(devices);
    return (deviceId) => {
      const status = deviceId === null ? undefined : statuses.get(String(deviceId));
      return {
        platformState: status?.platformState ?? 'unknown',
        platformStatusFetchedAt: status?.platformStatusFetchedAt ?? null,
      };
    };
  }

  private async sessionsOf(workOrderId: WorkOrderId) {
    const rows = await this.db
      .select({ deviceCode: Devices.DeviceCode, startedAt: TrackingSessions.StartedAt, endedAt: TrackingSessions.EndedAt })
      .from(TrackingSessions)
      .innerJoin(Devices, eq(Devices.Id, TrackingSessions.DeviceId))
      .where(and(eq(TrackingSessions.WorkOrderId, workOrderId), notMissingDevice()))
      .orderBy(asc(TrackingSessions.StartedAt), asc(TrackingSessions.Id));
    return rows.map((r) => ({ deviceCode: r.deviceCode, startedAt: r.startedAt.toISOString(), endedAt: iso(r.endedAt) }));
  }
}

function assertTeamScope(user: AuthUser): void {
  if (!isTeamScoped(user.roleCode)) {
    throw new AppException(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ใช้งานส่วนนี้');
  }
}

function hasPermission(user: AuthUser, code: PermissionCode): boolean {
  return user.permissions.includes(code);
}

function toJobRow(r: WorkOrderRecord, cameras: MobileJobCameraDto[]): MobileJobRowDto {
  return {
    workOrderId: String(r.id),
    workOrderNo: r.workOrderNo,
    status: r.status,
    title: r.title,
    externalJobNo: r.externalJobNo,
    doNo: r.doNo,
    shNo: r.shNo,
    plannedStartAt: iso(r.plannedStartAt),
    plannedEndAt: iso(r.plannedEndAt),
    checkInAt: iso(r.checkInAt),
    checkOutAt: iso(r.checkOutAt),
    site: r.siteName !== null || r.siteAddress !== null ? { name: r.siteName, address: r.siteAddress } : null,
    cameras,
  };
}
