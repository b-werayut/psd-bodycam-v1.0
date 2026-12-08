import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../../common/auth/auth-user';
import { AlertsService } from './alerts.service';

const queryResult = (rows: unknown[]): unknown => {
  const chain: unknown = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === 'then' ? (resolve: (value: unknown[]) => unknown) => resolve(rows) : () => chain,
    },
  );
  return chain;
};

const superAdmin: AuthUser = { id: 1n, username: 'admin', roleId: 1n, roleCode: 'SUPER_ADMIN', permissions: [] };

const serviceReading = (rows: unknown[]) => {
  const publish = vi.fn().mockResolvedValue(undefined);
  const db = { update: () => queryResult([{ alertType: 13 }]), select: () => queryResult(rows) };
  const [drizzle, publisher] = [db, { publish }] as unknown as ConstructorParameters<typeof AlertsService>;
  return { service: new AlertsService(drizzle, publisher), publish };
};

const record = {
  id: 5n,
  alertType: 13,
  severity: 2,
  status: 2,
  title: 'กล้องหาย',
  message: 'ตรวจที่ DSS',
  deviceId: null,
  deviceCode: null,
  deviceName: null,
  occurredAt: new Date('2026-12-08T01:00:00Z'),
  acknowledgedAt: new Date('2026-12-08T02:00:00Z'),
  ackUsername: 'somsak',
  ackFirstName: 'สมศักดิ์',
  ackLastName: 'ดูแล',
  ackRoleCode: null,
  resolvedAt: null,
  resolveUsername: null,
  resolveFirstName: null,
  resolveLastName: null,
  resolveRoleCode: null,
};

describe('AlertsService transitions', () => {
  it('reports not found when the alert is gone before it can be read back', async () => {
    const { service, publish } = serviceReading([]);

    await expect(service.acknowledge('5', superAdmin)).rejects.toMatchObject({ code: 'ALERT_NOT_FOUND' });
    expect(publish).toHaveBeenCalledWith(13, 'alert:changed', { alertId: '5', alertType: 13, status: 2 });
  });

  it('shows the acknowledging user by name when the role cannot be read', async () => {
    const { service } = serviceReading([record]);

    const row = await service.acknowledge('5', superAdmin);

    expect(row).toMatchObject({ id: '5', status: 2, acknowledgedBy: { name: 'สมศักดิ์ ดูแล' }, resolvedBy: null });
  });
});
