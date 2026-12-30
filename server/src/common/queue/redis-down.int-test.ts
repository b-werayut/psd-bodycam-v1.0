import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bangkokToday } from '../../modules/gps-export/gps-export-rules';
import { bearerFor, bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../test/int-helpers';
import { mobileSignIn, TEST_PIN, testDevice } from '../../test/mobile-session';
import { hashPassword } from '../auth/password';

const PREFIX = 't_redis_down_';
const CODE = 'TEST-REDIS-DOWN-CAM';
const PASSWORD = 'Test@12345';
const ANSWER_WITHIN_MS = 5_000;

let ctx: HttpContext;
let operator: string;
let deviceId: string;

beforeAll(async () => {
  vi.stubEnv('REDIS_URL', 'redis://127.0.0.1:1');
  vi.stubEnv('REDIS_CONNECT_TIMEOUT_MS', '500');
  ctx = await bootHttpContext();
  await ctx.sql`delete from "Devices" where "DeviceCode" = ${CODE}`;
  const [device] = await ctx.sql`
    insert into "Devices" ("DeviceCode", "VendorDeviceId", "Name", "Kind") values (${CODE}, ${CODE}, 'Redis down camera', 1) returning "Id"`;
  deviceId = String(device.Id);
  await ctx.sql`insert into "GpsLocations" ("DeviceId", "RecordedAt", "Lat", "Lng", "IsValidFix") values (${deviceId}, now(), 13.7, 100.5, true)`;
  const ids = await createTestUsers(
    ctx.sql,
    [
      { username: `${PREFIX}operator`, role: 'OPERATOR' },
      { username: `${PREFIX}leader`, role: 'TEAM_LEADER' },
    ],
    await hashPassword(PASSWORD),
  );
  await ctx.sql`update "Users" set "EmployeeCode" = 'T-REDIS-DOWN', "Phone" = '081-234-5678' where "Id" = ${ids.get(`${PREFIX}leader`)!}`;
  operator = await bearerFor(ctx.http, `${PREFIX}operator`, PASSWORD);
});

afterAll(async () => {
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.sql`delete from "GpsLocations" where "DeviceId" = ${deviceId}`;
  await ctx.sql`delete from "Devices" where "Id" = ${deviceId}`;
  await ctx.close();
  vi.unstubAllEnvs();
});

describe('an api that started while Redis was down still answers requests that queue a job', () => {
  it('an MP4 request', async () => {
    const endAt = new Date(Date.now() - 3_600_000);
    endAt.setMilliseconds(0);
    const startAt = new Date(endAt.getTime() - 600_000);
    const res = await ctx.http.post('/api/evidence-exports').set('Authorization', operator).send({ deviceCode: CODE, startAt, endAt });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe(1);
  }, ANSWER_WITHIN_MS);

  it('a GPS export request', async () => {
    const today = bangkokToday();
    const res = await ctx.http.post('/api/tracking/exports').set('Authorization', operator).send({ deviceIds: [deviceId], fromDate: today, toDate: today });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe(1);
  }, ANSWER_WITHIN_MS);

  it('binding a second phone, which notifies the first', async () => {
    const first = await mobileSignIn(ctx.http, `${PREFIX}leader`, PASSWORD, testDevice(), { pushToken: `t-${randomUUID()}` });
    expect(first.status).toBe(200);
    const second = await mobileSignIn(ctx.http, `${PREFIX}leader`, PASSWORD);
    expect(second.status).toBe(200);
  }, 2 * ANSWER_WITHIN_MS);

  it('a password reset request, which sends a code', async () => {
    const res = await ctx.http
      .post('/api/auth/password-reset/request')
      .send({ employeeCode: 'T-REDIS-DOWN', phone: '0812345678', pin: TEST_PIN, installationId: randomUUID() });
    expect(res.status).toBe(200);
  }, ANSWER_WITHIN_MS);
});
