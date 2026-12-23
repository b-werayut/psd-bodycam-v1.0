import { describe, expect, it } from 'vitest';
import { audienceOf, visibleAlertTypes } from './alert-types';
import { actorName, alertActions, toAlertRow, type AlertActor, type AlertViewer } from './alert.view';

const operatorOnly = { 13: 'admin', 4: 'operator', 9: 'operator' } as const;

describe('visibleAlertTypes', () => {
  it('gives super admin every type', () => {
    expect(visibleAlertTypes('SUPER_ADMIN', operatorOnly)).toEqual([4, 9, 13]);
  });

  it('gives other roles operator types only', () => {
    expect(visibleAlertTypes('ADMIN', operatorOnly)).toEqual([4, 9]);
    expect(visibleAlertTypes('VIEWER', operatorOnly)).toEqual([4, 9]);
  });

  it('hides alert 13 from ADMIN with the real map', () => {
    expect(visibleAlertTypes('ADMIN')).toEqual([]);
    expect(visibleAlertTypes('SUPER_ADMIN')).toEqual([13]);
  });
});

describe('audienceOf', () => {
  it('treats an unknown type as admin', () => {
    expect(audienceOf(99, operatorOnly)).toBe('admin');
    expect(audienceOf(4, operatorOnly)).toBe('operator');
  });
});

const superViewer: AlertViewer = { roleCode: 'SUPER_ADMIN', permissions: [] };
const operator: AlertViewer = { roleCode: 'OPERATOR', permissions: ['alerts:view', 'alerts:manage'] };
const viewer: AlertViewer = { roleCode: 'VIEWER', permissions: ['alerts:view'] };
const superActor: AlertActor = { firstName: 'Dev', lastName: 'Ops', username: 'admin', roleCode: 'SUPER_ADMIN' };

describe('actorName', () => {
  it('hides super admin from other roles', () => {
    expect(actorName(superActor, operator)).toEqual({ name: 'ทีมผู้พัฒนาระบบ' });
    expect(actorName(superActor, superViewer)).toEqual({ name: 'Dev Ops' });
  });

  it('falls back to username and null', () => {
    expect(actorName({ firstName: null, lastName: null, username: 'op1', roleCode: 'OPERATOR' }, viewer)).toEqual({
      name: 'op1',
    });
    expect(actorName(null, viewer)).toBeNull();
  });
});

describe('alertActions', () => {
  it('follow status and alerts:manage', () => {
    expect(alertActions(1, operator)).toEqual(['acknowledge', 'resolve']);
    expect(alertActions(2, operator)).toEqual(['resolve']);
    expect(alertActions(3, operator)).toEqual([]);
    expect(alertActions(1, viewer)).toEqual([]);
    expect(alertActions(1, superViewer)).toEqual(['acknowledge', 'resolve']);
  });
});

describe('toAlertRow', () => {
  it('maps ids, dates, device and resolvedBySystem', () => {
    const row = toAlertRow(
      {
        id: 7n,
        alertType: 13,
        severity: 2,
        status: 3,
        title: null,
        message: 'm',
        deviceId: 5n,
        deviceCode: 'SIM-0005',
        deviceName: 'กล้อง 5',
        occurredAt: new Date('2026-12-02T03:00:00Z'),
        acknowledgedAt: null,
        acknowledgedBy: null,
        resolvedAt: new Date('2026-12-02T04:00:00Z'),
        resolvedBy: null,
      },
      superViewer,
    );
    expect(row).toEqual({
      id: '7',
      alertType: 13,
      severity: 2,
      status: 3,
      title: '',
      message: 'm',
      device: { id: '5', code: 'SIM-0005', name: 'กล้อง 5' },
      occurredAt: '2026-12-02T03:00:00.000Z',
      acknowledgedAt: null,
      acknowledgedBy: null,
      resolvedAt: '2026-12-02T04:00:00.000Z',
      resolvedBy: null,
      resolvedBySystem: true,
      availableActions: [],
    });
  });

  it('keeps the actor and has no device when DeviceId is null', () => {
    const row = toAlertRow(
      {
        id: 8n,
        alertType: 13,
        severity: 2,
        status: 2,
        title: 't',
        message: null,
        deviceId: null,
        deviceCode: null,
        deviceName: null,
        occurredAt: new Date('2026-12-02T03:00:00Z'),
        acknowledgedAt: new Date('2026-12-02T03:30:00Z'),
        acknowledgedBy: superActor,
        resolvedAt: null,
        resolvedBy: null,
      },
      operator,
    );
    expect(row).toMatchObject({
      device: null,
      message: '',
      acknowledgedAt: '2026-12-02T03:30:00.000Z',
      acknowledgedBy: { name: 'ทีมผู้พัฒนาระบบ' },
      resolvedBySystem: false,
      availableActions: ['resolve'],
    });
  });
});
