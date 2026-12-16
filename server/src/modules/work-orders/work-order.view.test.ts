import { describe, expect, it } from 'vitest';
import type { ResolvedDevice } from '../devices/device-refs';
import type { DisplayStatus } from '../devices/device-status-display.service';
import {
  bookingFullOf,
  camerasOf,
  toWorkOrderEvent,
  workWindowOf,
  type WorkOrderEventRecord,
  type WorkOrderRecord,
} from './work-order.view';

const at = (iso: string) => new Date(iso);

describe('workWindowOf', () => {
  it('workWindow: no check-in ⇒ null; open ⇒ to null; closed ⇒ checkOutAt; cancelled ⇒ closedAt', () => {
    expect(workWindowOf(null, null, null)).toBeNull();
    expect(workWindowOf(null, at('2026-11-03T05:00:00Z'), at('2026-11-03T06:00:00Z'))).toBeNull();
    expect(workWindowOf(at('2026-11-03T01:00:00Z'), null, null)).toEqual({ from: '2026-11-03T01:00:00.000Z', to: null });
    expect(workWindowOf(at('2026-11-03T01:00:00Z'), at('2026-11-03T05:00:00Z'), at('2026-11-03T05:00:01Z'))).toEqual({
      from: '2026-11-03T01:00:00.000Z',
      to: '2026-11-03T05:00:00.000Z',
    });
    expect(workWindowOf(at('2026-11-03T01:00:00Z'), null, at('2026-11-03T07:00:00Z'))).toEqual({
      from: '2026-11-03T01:00:00.000Z',
      to: '2026-11-03T07:00:00.000Z',
    });
  });
});

const record = (over: Partial<WorkOrderRecord> = {}): WorkOrderRecord => ({
  id: 31n,
  workOrderNo: 'WO-202611-00031',
  title: 'ติดตั้งกล้อง อาคาร B',
  status: 1,
  closeReason: null,
  needsReview: false,
  reviewReasons: null,
  note: null,
  openedAt: at('2026-11-03T01:00:00Z'),
  closedAt: null,
  rowVersion: 2,
  teamId: null,
  teamCode: null,
  teamName: null,
  leaderId: null,
  leaderFirstName: null,
  leaderLastName: null,
  jobId: 41n,
  sourceSystem: 'BOOKING',
  externalJobId: 'BK-41',
  externalJobNo: 'JN-41',
  doNo: 'DO-41',
  shNo: null,
  jobStatus: 3,
  rawStatus: 'IN_PROGRESS',
  plannedStartAt: at('2026-11-03T00:30:00Z'),
  plannedEndAt: null,
  scheduledDate: '2026-11-03',
  checkInAt: at('2026-11-03T01:00:00Z'),
  checkOutAt: null,
  deviceRefs: ['SIM-0001'],
  siteName: 'อาคาร B',
  siteAddress: null,
  siteLat: 13.7,
  siteLng: null,
  lastSyncedAt: at('2026-11-03T01:00:05Z'),
  ...over,
});

describe('camerasOf', () => {
  it('no deviceRefs ⇒ no cameras', () => {
    expect(camerasOf(null, new Map(), new Map())).toEqual([]);
  });

  it('a resolved camera takes its status; one without a cached status or not resolved at all shows unknown', () => {
    const resolved = new Map<string, ResolvedDevice>([
      ['SIM-0001', { id: 7n, deviceCode: 'SIM-0001', name: 'กล้อง 1', vendorDeviceId: '1000027', vendorMissingSince: null }],
      ['sim-0002', { id: 8n, deviceCode: 'SIM-0002', name: null, vendorDeviceId: '1000028', vendorMissingSince: null }],
    ]);
    const statuses = new Map<string, DisplayStatus>([
      ['7', { platformState: 'online', platformStatusFetchedAt: '2026-11-03T01:00:00.000Z' }],
    ]);

    expect(camerasOf(['SIM-0001', 'sim-0002', 'NO-SUCH-CAM'], resolved, statuses)).toEqual([
      {
        deviceRef: 'SIM-0001',
        deviceId: '7',
        deviceCode: 'SIM-0001',
        name: 'กล้อง 1',
        platformState: 'online',
        platformStatusFetchedAt: '2026-11-03T01:00:00.000Z',
        fromSession: false,
      },
      {
        deviceRef: 'sim-0002',
        deviceId: '8',
        deviceCode: 'SIM-0002',
        name: null,
        platformState: 'unknown',
        platformStatusFetchedAt: null,
        fromSession: false,
      },
      {
        deviceRef: 'NO-SUCH-CAM',
        deviceId: null,
        deviceCode: null,
        name: null,
        platformState: 'unknown',
        platformStatusFetchedAt: null,
        fromSession: false,
      },
    ]);
  });
});

describe('bookingFullOf', () => {
  it('shows every booking field with ISO times and the device refs it is given', () => {
    expect(bookingFullOf(record(), ['SIM-0001'])).toEqual({
      id: '41',
      sourceSystem: 'BOOKING',
      externalJobId: 'BK-41',
      externalJobNo: 'JN-41',
      doNo: 'DO-41',
      shNo: null,
      status: 3,
      rawStatus: 'IN_PROGRESS',
      plannedStartAt: '2026-11-03T00:30:00.000Z',
      plannedEndAt: null,
      scheduledDate: '2026-11-03',
      checkInAt: '2026-11-03T01:00:00.000Z',
      checkOutAt: null,
      deviceRefs: ['SIM-0001'],
      site: { name: 'อาคาร B', address: null, lat: 13.7, lng: null },
      lastSyncedAt: '2026-11-03T01:00:05.000Z',
      detail: true,
    });
    expect(bookingFullOf(record({ deviceRefs: ['SIM-0001', 'SIM-0002'] }), ['SIM-0001']).deviceRefs).toEqual(['SIM-0001']);
  });
});

describe('toWorkOrderEvent', () => {
  const event = (over: Partial<WorkOrderEventRecord> = {}): WorkOrderEventRecord => ({
    id: 51n,
    eventType: 2,
    fromStatus: 6,
    toStatus: 1,
    source: 2,
    actorUserId: null,
    trackingSessionId: null,
    reason: 'BookingCheckIn',
    detail: null,
    occurredAt: at('2026-11-03T01:00:00Z'),
    ...over,
  });

  it('a Booking event has no actor, session or detail', () => {
    expect(toWorkOrderEvent(event({ detail: undefined }))).toEqual({
      id: '51',
      eventType: 2,
      fromStatus: 6,
      toStatus: 1,
      source: 2,
      actorUserId: null,
      trackingSessionId: null,
      reason: 'BookingCheckIn',
      detail: null,
      occurredAt: '2026-11-03T01:00:00.000Z',
    });
  });

  it('an event with an actor, a session and detail serialises the IDs as strings', () => {
    expect(toWorkOrderEvent(event({ actorUserId: 61n, trackingSessionId: 71n, detail: { note: 'x' } }))).toMatchObject({
      actorUserId: '61',
      trackingSessionId: '71',
      detail: { note: 'x' },
    });
  });
});
