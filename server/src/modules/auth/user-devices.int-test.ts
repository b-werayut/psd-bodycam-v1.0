import { randomUUID } from 'node:crypto';
import supertest from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import { bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../test/int-helpers';
import { mobileSignIn, testDevice } from '../../test/mobile-session';
import { RealtimeGateway } from '../realtime/realtime.gateway';

const PREFIX = 't5d_';
const PASSWORD = 'Test@12345';
const owner = `${PREFIX}owner`;
const other = `${PREFIX}other`;

type Session = { accessToken: string; refreshToken: string; device: { id: string; installationId: string } };

let ctx: HttpContext;
let http: ReturnType<typeof supertest>;
let ownerId: bigint;
let otherId: bigint;

const mobileLogin = async (username: string, deviceName = 'Pixel 8'): Promise<Session> => {
  const r = await mobileSignIn(http, username, PASSWORD, testDevice({ deviceName }));
  if (r.status !== 200) throw new Error(`mobile login failed: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body as Session;
};
const bearer = (s: Session) => `Bearer ${s.accessToken}`;

beforeAll(async () => {
  ctx = await bootHttpContext();
  http = supertest(ctx.app.getHttpServer());
  const ids = await createTestUsers(
    ctx.sql,
    [
      { username: owner, role: 'TEAM_LEADER' },
      { username: other, role: 'TEAM_LEADER' },
    ],
    await hashPassword(PASSWORD),
  );
  ownerId = ids.get(owner)!;
  otherId = ids.get(other)!;
});

beforeEach(async () => {
  for (const id of [ownerId, otherId]) {
    await ctx.sql`delete from "PushTokens" where "UserId" = ${id}`;
    await ctx.sql`delete from "RefreshTokens" where "UserId" = ${id}`;
    await ctx.sql`delete from "UserDevices" where "UserId" = ${id}`;
  }
  vi.restoreAllMocks();
});

afterAll(async () => {
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

describe('/api/auth/devices', () => {
  it('lists only own devices', async () => {
    const a = await mobileLogin(owner, 'A');
    await mobileLogin(owner, 'B');
    await mobileLogin(other);

    const r = await http.get('/api/auth/devices').set('Authorization', bearer(a));
    expect(r.status).toBe(200);
    expect(r.body.data.map((d: { deviceName: string }) => d.deviceName).sort()).toEqual(['A', 'B']);
    expect(r.body.data[0]).toEqual({
      id: expect.any(String),
      installationId: expect.any(String),
      platform: 1,
      deviceName: expect.any(String),
      pushEnabled: true,
      isRevoked: false,
      lastSeenAt: expect.any(String),
      createdAt: expect.any(String),
      boundAt: expect.any(String),
      pinLocked: false,
      biometricEnabled: false,
    });
  });

  it('patch pushEnabled and deviceName', async () => {
    const a = await mobileLogin(owner);
    const r = await http
      .patch(`/api/auth/devices/${a.device.id}`)
      .set('Authorization', bearer(a))
      .send({ pushEnabled: false, deviceName: '  มือถือทีม  ' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: a.device.id, pushEnabled: false, deviceName: 'มือถือทีม' });
  });

  it("other user's device is 404", async () => {
    const a = await mobileLogin(owner);
    const b = await mobileLogin(other);
    const patch = await http.patch(`/api/auth/devices/${b.device.id}`).set('Authorization', bearer(a)).send({ pushEnabled: false });
    expect([patch.status, patch.body.code]).toEqual([404, 'USER_DEVICE_NOT_FOUND']);
    const del = await http.delete(`/api/auth/devices/${b.device.id}`).set('Authorization', bearer(a));
    expect([del.status, del.body.code]).toEqual([404, 'USER_DEVICE_NOT_FOUND']);
  });

  it('bad id is 404', async () => {
    const a = await mobileLogin(owner);
    const r = await http.delete('/api/auth/devices/abc').set('Authorization', bearer(a));
    expect([r.status, r.body.code]).toEqual([404, 'USER_DEVICE_NOT_FOUND']);
  });

  it('delete revokes the device sessions and push tokens, other devices keep working', async () => {
    const a = await mobileLogin(owner);
    const b = await mobileLogin(owner);
    await ctx.sql`
      insert into "PushTokens" ("UserId", "UserDeviceId", "Token", "Platform")
      values (${ownerId}, ${a.device.id}, ${`t5d-push-${randomUUID()}`}, 1)`;

    const r = await http.delete(`/api/auth/devices/${a.device.id}`).set('Authorization', bearer(b));
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ id: a.device.id, revoked: true, revokedSessions: 1, revokedPushTokens: 1 });

    const refreshA = await http.post('/api/auth/refresh').set('x-refresh-token', a.refreshToken);
    expect([refreshA.status, refreshA.body.code]).toEqual([401, 'DEVICE_REVOKED']);
    expect((await http.post('/api/auth/refresh').set('x-refresh-token', b.refreshToken)).status).toBe(200);
  });

  it('delete pushes session:revoked to the device room only', async () => {
    const gateway = ctx.app.get(RealtimeGateway);
    const spy = vi.spyOn(gateway, 'revokeDeviceSessions');
    const userSpy = vi.spyOn(gateway, 'revokeUserSessions');
    const a = await mobileLogin(owner);

    await http.delete(`/api/auth/devices/${a.device.id}`).set('Authorization', bearer(a));

    expect(spy).toHaveBeenCalledWith(BigInt(a.device.id), {
      scope: 'device',
      userDeviceId: a.device.id,
      reason: 'เครื่องนี้ถูกเพิกถอนแล้ว',
    });
    expect(userSpy).not.toHaveBeenCalled();
  });

  it('device changes are audited', async () => {
    const a = await mobileLogin(owner);
    const [{ last }] = await ctx.sql`select coalesce(max("Id"), 0) as last from "AuditLogs"`;
    await http.patch(`/api/auth/devices/${a.device.id}`).set('Authorization', bearer(a)).send({ pushEnabled: false }).expect(200);
    await http.delete(`/api/auth/devices/${a.device.id}`).set('Authorization', bearer(a)).expect(200);
    await vi.waitFor(async () => {
      const rows = await ctx.sql`
        select "Action" from "AuditLogs"
        where "Id" > ${last} and "ActorUsername" = ${owner} and "Action" in ('UPDATE_USER_DEVICE', 'REVOKE_USER_DEVICE')`;
      expect(rows.map((r) => r.Action).sort()).toEqual(['REVOKE_USER_DEVICE', 'UPDATE_USER_DEVICE']);
    });
  });
});

it('an empty patch returns the current device settings', async () => {
  const session = await mobileLogin(owner, 'Existing device');
  const response = await http.patch(`/api/auth/devices/${session.device.id}`).set('Authorization', bearer(session)).send({});
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ id: session.device.id, deviceName: 'Existing device', pushEnabled: true });
});

it('a blank deviceName clears the name and a device never seen lists lastSeenAt as null', async () => {
  const session = await mobileLogin(owner, 'Old name');
  await ctx.sql`update "UserDevices" set "LastSeenAt" = null where "Id" = ${session.device.id}`;

  const response = await http.patch(`/api/auth/devices/${session.device.id}`).set('Authorization', bearer(session)).send({ deviceName: '   ' });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ id: session.device.id, deviceName: null, lastSeenAt: null });
});

it('lists a revoked device with boundAt null', async () => {
  const a = await mobileLogin(owner);
  const b = await mobileLogin(owner);
  expect((await http.delete(`/api/auth/devices/${a.device.id}`).set('Authorization', bearer(b))).status).toBe(200);

  const list = await http.get('/api/auth/devices').set('Authorization', bearer(b));
  expect(list.status).toBe(200);
  expect(list.body.data.find((d: { id: string }) => d.id === a.device.id)).toMatchObject({ isRevoked: true, boundAt: null });
});
