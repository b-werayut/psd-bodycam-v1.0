import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import type { AuthUser } from '../../common/auth/auth-user';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import {
  bearerFor,
  bootHttpContext,
  createTestUsers,
  dropTestUsers,
  eventually,
  recordingGateway,
  resetDevices,
  type HttpContext,
} from '../../test/int-helpers';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import { AlertPublisher } from './alert-publisher.service';
import { AlertWriterService } from './alert-writer.service';
import { AlertsService } from './alerts.service';

const PREFIX = 't9a_';
const PASSWORD = 'Test@12345';

let ctx: HttpContext;
let db: DrizzleDB;
let ids: Map<string, bigint>;
let tokens: Record<'super' | 'admin' | 'operator' | 'viewer', string>;

const usernames = {
  super: `${PREFIX}super`,
  admin: `${PREFIX}admin`,
  operator: `${PREFIX}operator`,
  viewer: `${PREFIX}viewer`,
};

let seq = 0;
const insertAlert = async (options: { status?: number; occurredAt?: string } = {}): Promise<string> => {
  seq += 1;
  const code = `T9A-${seq}`;
  const [device] = await ctx.sql`
    insert into "Devices" ("DeviceCode", "VendorDeviceId", "Name", "Kind")
    values (${code}, ${code}, ${`กล้อง ${seq}`}, 1) returning "Id"`;
  const [alert] = await ctx.sql`
    insert into "Alerts" ("AlertType", "Severity", "Status", "DeviceId", "Title", "Message", "DedupeKey", "OccurredAt")
    values (13, 2, ${options.status ?? 1}, ${device.Id}, ${`กล้อง ${code} หาย`}, 'ตรวจที่ DSS',
            ${`13:device:${device.Id}`}, ${options.occurredAt ?? new Date().toISOString()})
    returning "Id"`;
  return String(alert.Id);
};

const get = (path: string, token: string) => ctx.http.get(`/api/alerts${path}`).set('Authorization', token);
const post = (path: string, token: string) => ctx.http.post(`/api/alerts${path}`).set('Authorization', token);

const superUser = (): AuthUser => ({
  id: ids.get(usernames.super)!,
  username: usernames.super,
  roleId: 0n,
  roleCode: 'SUPER_ADMIN',
  permissions: [],
});

beforeAll(async () => {
  ctx = await bootHttpContext();
  db = ctx.app.get<DrizzleDB>(DRIZZLE);
  await resetDevices(ctx.sql);
  const hash = await hashPassword(PASSWORD);
  ids = await createTestUsers(
    ctx.sql,
    [
      { username: usernames.super, role: 'SUPER_ADMIN' },
      { username: usernames.admin, role: 'ADMIN' },
      { username: usernames.operator, role: 'OPERATOR' },
      { username: usernames.viewer, role: 'VIEWER' },
    ],
    hash,
  );
  await ctx.sql`update "Users" set "FirstName" = 'สมศักดิ์', "LastName" = 'ดูแล' where "Id" = ${ids.get(usernames.super)!}`;
  tokens = {
    super: await bearerFor(ctx.http, usernames.super, PASSWORD),
    admin: await bearerFor(ctx.http, usernames.admin, PASSWORD),
    operator: await bearerFor(ctx.http, usernames.operator, PASSWORD),
    viewer: await bearerFor(ctx.http, usernames.viewer, PASSWORD),
  };
});

beforeEach(async () => {
  await resetDevices(ctx.sql);
});

afterAll(async () => {
  await resetDevices(ctx.sql);
  await ctx.sql`delete from "AuditLogs" where "ActorUsername" like ${`${PREFIX}%`}`;
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

describe('GET /api/alerts', () => {
  it('super admin lists alert 13 with device and actions', async () => {
    const id = await insertAlert();
    const res = await get('?status=1', tokens.super);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 20, total: 1 });
    expect(res.body.data[0]).toMatchObject({
      id,
      alertType: 13,
      severity: 2,
      status: 1,
      device: { code: 'T9A-' + seq, name: `กล้อง ${seq}` },
      acknowledgedBy: null,
      resolvedBySystem: false,
      availableActions: ['acknowledge', 'resolve'],
    });
  });

  it('other roles see nothing', async () => {
    await insertAlert();
    for (const token of [tokens.admin, tokens.operator, tokens.viewer]) {
      const list = await get('', token);
      expect(list.status).toBe(200);
      expect(list.body).toMatchObject({ data: [], total: 0 });
      const counts = await get('/counts', token);
      expect(counts.status).toBe(200);
      expect(counts.body).toEqual({ new: 0, acknowledged: 0 });
    }
  });

  it('filters by status, orders newest first and pages', async () => {
    const oldest = await insertAlert({ occurredAt: '2026-12-01T01:00:00Z' });
    const middle = await insertAlert({ occurredAt: '2026-12-01T02:00:00Z' });
    const newest = await insertAlert({ occurredAt: '2026-12-01T03:00:00Z' });
    await insertAlert({ status: 2 });
    const first = await get('?status=1&pageSize=2', tokens.super);
    expect(first.body.total).toBe(3);
    expect(first.body.data.map((row: { id: string }) => row.id)).toEqual([newest, middle]);
    const second = await get('?status=1&pageSize=2&page=2', tokens.super);
    expect(second.body.data.map((row: { id: string }) => row.id)).toEqual([oldest]);
    expect((await get('', tokens.super)).body.total).toBe(4);
  });

  it('rejects an unknown status', async () => {
    const res = await get('?status=4', tokens.super);
    expect(res.status).toBe(400);
  });

  it('shows resolvedBySystem after the writer resolves', async () => {
    const id = await insertAlert();
    const [row] = await ctx.sql`select "DedupeKey" from "Alerts" where "Id" = ${id}`;
    const writer = new AlertWriterService(db, new AlertPublisher(db, recordingGateway().gateway as unknown as RealtimeGateway));
    await writer.resolve(row.DedupeKey as string);
    const res = await get('?status=3', tokens.super);
    expect(res.body.data[0]).toMatchObject({ id, status: 3, resolvedBy: null, resolvedBySystem: true, availableActions: [] });
  });
});

describe('GET /api/alerts/counts', () => {
  it('counts new and acknowledged alerts', async () => {
    await insertAlert();
    await insertAlert();
    await insertAlert({ status: 2 });
    await insertAlert({ status: 3 });
    const res = await get('/counts', tokens.super);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ new: 2, acknowledged: 1 });
  });
});

describe('POST /api/alerts/:id/ack and /resolve', () => {
  it('acknowledges then resolves with the actor and rejects repeats', async () => {
    const id = await insertAlert();
    const ack = await post(`/${id}/ack`, tokens.super);
    expect(ack.status).toBe(200);
    expect(ack.body).toMatchObject({ id, status: 2, acknowledgedBy: { name: 'สมศักดิ์ ดูแล' }, availableActions: ['resolve'] });
    expect(ack.body.acknowledgedAt).toEqual(expect.any(String));

    const again = await post(`/${id}/ack`, tokens.super);
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ code: 'ALERT_STATE_CONFLICT', details: { status: 2 } });

    const resolved = await post(`/${id}/resolve`, tokens.super);
    expect(resolved.status).toBe(200);
    expect(resolved.body).toMatchObject({ id, status: 3, resolvedBy: { name: 'สมศักดิ์ ดูแล' }, resolvedBySystem: false });

    const resolvedAgain = await post(`/${id}/resolve`, tokens.super);
    expect(resolvedAgain.status).toBe(409);
    expect(resolvedAgain.body).toMatchObject({ code: 'ALERT_STATE_CONFLICT', details: { status: 3 } });
  });

  it('resolves straight from new and keeps acknowledgedAt null', async () => {
    const id = await insertAlert();
    const res = await post(`/${id}/resolve`, tokens.super);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 3, acknowledgedAt: null, acknowledgedBy: null });
  });

  it('concurrent acks give one 200 and one 409', async () => {
    const id = await insertAlert();
    const results = await Promise.all([post(`/${id}/ack`, tokens.super), post(`/${id}/ack`, tokens.super)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('hidden alert is 404 for roles that cannot see it', async () => {
    const id = await insertAlert();
    for (const token of [tokens.admin, tokens.operator]) {
      for (const action of ['ack', 'resolve']) {
        const res = await post(`/${id}/${action}`, token);
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('ALERT_NOT_FOUND');
      }
    }
    const [row] = await ctx.sql`select "Status" from "Alerts" where "Id" = ${id}`;
    expect(row.Status).toBe(1);
  });

  it('viewer cannot act', async () => {
    const id = await insertAlert();
    const res = await post(`/${id}/ack`, tokens.viewer);
    expect(res.status).toBe(403);
  });

  it('bad or unknown id is 404', async () => {
    for (const id of ['abc', '0', '999999999999']) {
      const res = await post(`/${id}/ack`, tokens.super);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('ALERT_NOT_FOUND');
    }
  });

  it('audits acknowledge and resolve', async () => {
    const id = await insertAlert();
    await post(`/${id}/ack`, tokens.super);
    await post(`/${id}/resolve`, tokens.super);
    for (const action of ['ACKNOWLEDGE_ALERT', 'RESOLVE_ALERT']) {
      const row = await eventually(async () => {
        const [found] = await ctx.sql`
          select "ResourceType", "ResourceId" from "AuditLogs"
          where "Action" = ${action} and "ActorUsername" = ${usernames.super} and "ResourceId" = ${id}`;
        return found;
      });
      expect(row.ResourceType).toBe('Alerts');
    }
  });

  it('pushes alert:changed to super admins', async () => {
    const id = await insertAlert();
    const recorder = recordingGateway();
    const service = new AlertsService(db, new AlertPublisher(db, recorder.gateway as unknown as RealtimeGateway));
    await service.acknowledge(id, superUser());
    expect(recorder.emits).toContainEqual([
      `user:${ids.get(usernames.super)}`,
      'alert:changed',
      { alertId: id, alertType: 13, status: 2 },
    ]);
  });
});
