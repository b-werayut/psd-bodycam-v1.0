import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../../common/auth/auth-user';
import type { SettingsService } from '../../common/settings/settings.service';
import type { DrizzleDB } from '../../db/db.types';
import type { DeviceStatusDisplayService } from '../devices/device-status-display.service';
import { selectWorkOrderRecords } from '../work-orders/work-order-records.query';
import type { WorkOrderRecord } from '../work-orders/work-order.view';
import { MobileService } from './mobile.service';
import type { TeamScopeService } from './team-scope.service';

vi.mock('../work-orders/work-order-records.query', () => ({ selectWorkOrderRecords: vi.fn() }));

const record: WorkOrderRecord = {
  id: 41n,
  workOrderNo: 'WO-209704-00001',
  title: 'งานทดสอบ',
  status: 1,
  closeReason: null,
  needsReview: false,
  reviewReasons: null,
  note: null,
  openedAt: new Date('2097-04-10T02:00:00.000Z'),
  closedAt: null,
  rowVersion: 1,
  teamId: null,
  teamCode: null,
  teamName: null,
  leaderId: null,
  leaderFirstName: null,
  leaderLastName: null,
  jobId: 51n,
  sourceSystem: 'BOOKING',
  externalJobId: 'JOB-1',
  externalJobNo: null,
  doNo: null,
  shNo: null,
  jobStatus: 2,
  rawStatus: null,
  plannedStartAt: null,
  plannedEndAt: null,
  scheduledDate: null,
  checkInAt: new Date('2097-04-10T02:00:00.000Z'),
  checkOutAt: null,
  deviceRefs: ['CAM-5'],
  siteName: null,
  siteAddress: null,
  siteLat: null,
  siteLng: null,
  lastSyncedAt: new Date('2097-04-10T02:00:00.000Z'),
};

const leader: AuthUser = {
  id: 7n,
  username: 'leader',
  roleId: 5n,
  roleCode: 'TEAM_LEADER',
  permissions: ['work-orders:read', 'booking:read', 'devices:read', 'streaming:view-live'],
};

describe('MobileService.job', () => {
  it('a camera whose device row is gone between reads shows default kind, unknown status and no live action', async () => {
    vi.mocked(selectWorkOrderRecords).mockReturnValue({
      where: () => ({ limit: async () => [record] }),
    } as unknown as ReturnType<typeof selectWorkOrderRecords>);
    const resolvedRef = { id: 5n, deviceCode: 'CAM-5', name: null, vendorDeviceId: 'cam-5', vendorMissingSince: null, serialNo: null };
    const select = vi
      .fn()
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [resolvedRef] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
      .mockReturnValueOnce({ from: () => ({ innerJoin: () => ({ where: () => ({ orderBy: async () => [] }) }) }) });
    const scope = {
      teamOf: async () => null,
      jobCondition: vi.fn(),
      cameras: async () => [{ id: 5n }],
    };
    const statuses = vi.fn<DeviceStatusDisplayService['statuses']>().mockResolvedValue(new Map());
    const service = new MobileService(
      { select } as unknown as DrizzleDB,
      scope as unknown as TeamScopeService,
      { getBool: async () => true } as unknown as SettingsService,
      { statuses } as unknown as DeviceStatusDisplayService,
    );

    const detail = await service.job(leader, '41');

    expect(detail.cameras).toEqual([
      {
        deviceId: '5',
        deviceCode: 'CAM-5',
        name: null,
        kind: 1,
        platformState: 'unknown',
        platformStatusFetchedAt: null,
        availableActions: [],
      },
    ]);
    expect(statuses).toHaveBeenCalledWith([]);
  });
});
