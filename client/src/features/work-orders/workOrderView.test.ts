import { describe, expect, it } from 'vitest';

import { keepDateWithTime, routeHistoryOf, workOrderStatusView, workWindowText } from './workOrderView';
import type { WorkOrderCamera } from './workOrders.api';

describe('workOrderStatusView', () => {
  it('status labels and tones', () => {
    expect(workOrderStatusView(6)).toEqual({ labelKey: 'workOrders.status.planned', tone: 'info' });
    expect(workOrderStatusView(1)).toEqual({ labelKey: 'workOrders.status.open', tone: 'success' });
    expect(workOrderStatusView(2)).toEqual({ labelKey: 'workOrders.status.closed', tone: 'neutral' });
    expect(workOrderStatusView(3)).toEqual({ labelKey: 'workOrders.status.cancelled', tone: 'destructive' });
  });

  it('does not display an unrecognized work order status as planned', () => {
    expect(workOrderStatusView(99).tone).toBe('neutral');
    expect(workOrderStatusView(99).labelKey).not.toBe('workOrders.status.planned');
  });
});

describe('keepDateWithTime', () => {
  it.each([
    ['30 ธ.ค. 2569 08:00', '30 ธ.ค. 2569\u00a008:00'],
    ['30 Dec 2026, 08:00 to now', '30 Dec 2026,\u00a008:00 to now'],
    ['30 ธ.ค. 2569 08:00 – 30 ธ.ค. 2569 12:00', '30 ธ.ค. 2569\u00a008:00 – 30 ธ.ค. 2569\u00a012:00'],
    ['ยังไม่เริ่มงาน', 'ยังไม่เริ่มงาน'],
  ])('never leaves the time alone on the next line of "%s"', (text, kept) => {
    expect(keepDateWithTime(text)).toBe(kept);
  });
});

describe('workWindowText', () => {
  it('work window: checked in, open ⇒ to now; planned ⇒ plan time', () => {
    const open = workWindowText(
      {
        status: 1,
        workWindow: { from: '2026-11-25T01:00:00.000Z', to: null },
        booking: { plannedStartAt: null },
      },
      'th',
    );
    expect(open.key).toBe('workOrders.window.actualOpen');
    expect(open.params.from).toBeTruthy();

    const done = workWindowText(
      {
        status: 2,
        workWindow: { from: '2026-11-25T01:00:00.000Z', to: '2026-11-25T03:00:00.000Z' },
        booking: { plannedStartAt: null },
      },
      'th',
    );
    expect(done.key).toBe('workOrders.window.actual');
    expect(done.params.to).toBeTruthy();

    const planned = workWindowText(
      { status: 6, workWindow: null, booking: { plannedStartAt: '2026-11-26T02:00:00.000Z' } },
      'th',
    );
    expect(planned.key).toBe('workOrders.window.planned');
    expect(planned.params.plan).toBeTruthy();

    const none = workWindowText(
      { status: 6, workWindow: null, booking: { plannedStartAt: null } },
      'th',
    );
    expect(none.key).toBe('workOrders.window.waiting');
  });

  it('a cancelled order that never checked in shows only the plan, never "not started"', () => {
    const cancelled = workWindowText(
      { status: 3, workWindow: null, booking: { plannedStartAt: '2026-11-26T02:00:00.000Z' } },
      'th',
    );
    expect(cancelled.key).toBe('workOrders.window.plannedOnly');
    expect(cancelled.params.plan).toBeTruthy();

    const cancelledNoPlan = workWindowText(
      { status: 3, workWindow: null, booking: { plannedStartAt: null } },
      'th',
    );
    expect(cancelledNoPlan).toEqual({ key: 'workOrders.window.none', params: {} });
  });

  it('a closed order without check-in / check-out times shows "—" or the plan, never "not started"', () => {
    const closedNoTimes = workWindowText(
      { status: 2, workWindow: null, booking: { plannedStartAt: null } },
      'th',
    );
    expect(closedNoTimes).toEqual({ key: 'workOrders.window.none', params: {} });

    const closedWithPlan = workWindowText(
      { status: 2, workWindow: null, booking: { plannedStartAt: '2026-11-26T02:00:00.000Z' } },
      'th',
    );
    expect(closedWithPlan.key).toBe('workOrders.window.plannedOnly');
  });

  it('a cancelled order that did check in still shows the real window', () => {
    const r = workWindowText(
      {
        status: 3,
        workWindow: { from: '2026-11-25T01:00:00.000Z', to: '2026-11-25T03:00:00.000Z' },
        booking: { plannedStartAt: '2026-11-25T00:00:00.000Z' },
      },
      'th',
    );
    expect(r.key).toBe('workOrders.window.actual');
  });
});

describe('routeHistoryOf', () => {
  const camera = (deviceId: string | null): WorkOrderCamera => ({
    deviceRef: `REF-${deviceId ?? 'x'}`, deviceId, deviceCode: deviceId ? `BC-${deviceId}` : null, name: null,
    platformState: 'online', platformStatusFetchedAt: null, fromSession: false,
  });

  it('targets the first camera in the system over the whole work time', () => {
    expect(routeHistoryOf({
      workWindow: { from: '2026-12-09T01:00:00.000Z', to: '2026-12-09T03:30:00.000Z' },
      cameras: [camera(null), camera('7'), camera('8')],
    })).toEqual({ target: { deviceId: '7', startAt: '2026-12-09T01:00:00.000Z', endAt: '2026-12-09T03:30:00.000Z' } });
    expect(routeHistoryOf({ workWindow: { from: '2026-11-25T02:00:00.000Z', to: null }, cameras: [camera('7')] }))
      .toEqual({ target: { deviceId: '7', startAt: '2026-11-25T02:00:00.000Z', endAt: null } });
  });

  it('is blocked without a work time or a camera in the system', () => {
    expect(routeHistoryOf({ workWindow: null, cameras: [camera('7')] }))
      .toEqual({ blockedKey: 'workOrders.routeHistory.noWindow' });
    expect(routeHistoryOf({ workWindow: { from: '2026-12-09T01:00:00.000Z', to: null }, cameras: [camera(null)] }))
      .toEqual({ blockedKey: 'workOrders.routeHistory.noCamera' });
  });
});
