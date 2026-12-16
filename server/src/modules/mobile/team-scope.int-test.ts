import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { cleanupBooking, ingestJob } from '../../test/booking-fixtures';
import { bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../test/int-helpers';
import { TeamScopeService } from './team-scope.service';

const PREFIX = 'T5S-';
const USER_PREFIX = 't5c_';
const NOW = new Date('2097-03-10T03:00:00Z');
const CHECK_IN = '2097-03-10T02:00:00Z';

let ctx: HttpContext;
let db: DrizzleDB;
let scope: TeamScopeService;
let leaderA: bigint;
let leaderB: bigint;
const cams: Record<'one' | 'two' | 'three', bigint> = { one: 0n, two: 0n, three: 0n };

const ingest = (job: Parameters<typeof ingestJob>[3]) => ingestJob(ctx.sql, db, PREFIX, job, NOW);
const cameraIds = async (userId: bigint) => (await scope.cameras(userId)).map((c) => c.id);

const dropDevices = () => ctx.sql`delete from "Devices" where "DeviceCode" like ${PREFIX + '%'}`;

beforeAll(async () => {
  ctx = await bootHttpContext();
  db = ctx.app.get<DrizzleDB>(DRIZZLE);
  scope = ctx.app.get(TeamScopeService);
  await cleanupBooking(ctx.sql, PREFIX);
  await dropDevices();
  const users = await createTestUsers(
    ctx.sql,
    [
      { username: `${USER_PREFIX}lead_a`, role: 'TEAM_LEADER' },
      { username: `${USER_PREFIX}lead_b`, role: 'TEAM_LEADER' },
    ],
    await hashPassword('Test@12345'),
  );
  leaderA = users.get(`${USER_PREFIX}lead_a`)!;
  leaderB = users.get(`${USER_PREFIX}lead_b`)!;
  await ctx.sql`update "Users" set "BookingEmployeeRef" = 'T5S-EMP-A' where "Id" = ${leaderA}`;
  await ctx.sql`update "Users" set "BookingEmployeeRef" = 'T5S-EMP-B' where "Id" = ${leaderB}`;
  for (const [key, code] of [['one', 'T5S-CAM-1'], ['two', 'T5S-CAM-2'], ['three', 'T5S-CAM-3']] as const) {
    const [row] = await ctx.sql`
      insert into "Devices" ("DeviceCode", "VendorDeviceId", "Name", "Kind")
      values (${code}, ${code}, ${`กล้อง ${code}`}, 1) returning "Id"`;
    cams[key] = row.Id as bigint;
  }
});

beforeEach(async () => {
  await cleanupBooking(ctx.sql, PREFIX);
  await ctx.sql`update "Devices" set "IsDeleted" = false, "VendorMissingSince" = null where "DeviceCode" like ${PREFIX + '%'}`;
});

afterAll(async () => {
  await cleanupBooking(ctx.sql, PREFIX);
  await dropTestUsers(ctx.sql, [`${USER_PREFIX}%`]);
  await dropDevices();
  await ctx.close();
});

describe('TeamScopeService', () => {
  it('no team and no jobs gives empty scope', async () => {
    expect(await scope.teamOf(leaderA)).toBeNull();
    expect(await scope.cameras(leaderA)).toEqual([]);
  });

  it('leader ref on a planned job puts its cameras in scope before check-in', async () => {
    await ingest({ jobId: 'T5S-J1', leaderRef: 'T5S-EMP-A', deviceRefs: ['T5S-CAM-1'] });

    expect(await scope.teamOf(leaderA)).toBeNull();
    expect(await cameraIds(leaderA)).toEqual([cams.one]);
    expect(await cameraIds(leaderB)).toEqual([]);
  });

  it('check-in makes the user leader of the team and team jobs come into scope', async () => {
    await ingest({
      jobId: 'T5S-J2',
      status: 'IN_PROGRESS',
      teamRef: 'T5S-TEAM-A',
      leaderRef: 'T5S-EMP-A',
      checkInAt: CHECK_IN,
      deviceRefs: ['T5S-CAM-1'],
    });
    await ingest({ jobId: 'T5S-J3', teamRef: 'T5S-TEAM-A', deviceRefs: ['T5S-CAM-3'] });

    const team = await scope.teamOf(leaderA);
    expect(team?.code).toBe('T5S-TEAM-A');
    expect(await cameraIds(leaderA)).toEqual([cams.one, cams.three]);
  });

  it('other team open job wins over my planned job', async () => {
    await ingest({
      jobId: 'T5S-J4',
      status: 'IN_PROGRESS',
      teamRef: 'T5S-TEAM-B',
      leaderRef: 'T5S-EMP-B',
      checkInAt: CHECK_IN,
      deviceRefs: ['T5S-CAM-2'],
    });
    await ingest({ jobId: 'T5S-J5', leaderRef: 'T5S-EMP-A', deviceRefs: ['t5s-cam-2', 'T5S-CAM-1'] });

    expect(await scope.canViewDevice({ userId: leaderA, deviceId: cams.two })).toBe(false);
    expect(await scope.canViewDevice({ userId: leaderA, deviceId: cams.one })).toBe(true);
    expect(await scope.canViewDevice({ userId: leaderB, deviceId: cams.two })).toBe(true);
  });

  it('other team open job without a known leader still wins', async () => {
    await ingest({
      jobId: 'T5S-J9',
      status: 'IN_PROGRESS',
      teamRef: 'T5S-TEAM-C',
      leaderRef: 'T5S-EMP-NOBODY',
      checkInAt: CHECK_IN,
      deviceRefs: ['T5S-CAM-3'],
    });
    await ingest({ jobId: 'T5S-J10', leaderRef: 'T5S-EMP-A', deviceRefs: ['T5S-CAM-3'] });

    expect(await scope.canViewDevice({ userId: leaderA, deviceId: cams.three })).toBe(false);
  });

  it('closed jobs give no cameras', async () => {
    await ingest({
      jobId: 'T5S-J6',
      status: 'COMPLETED',
      leaderRef: 'T5S-EMP-A',
      checkInAt: CHECK_IN,
      checkOutAt: '2097-03-10T02:30:00Z',
      deviceRefs: ['T5S-CAM-1'],
    });

    expect(await scope.cameras(leaderA)).toEqual([]);
  });

  it('deleted devices are excluded', async () => {
    await ingest({ jobId: 'T5S-J7', leaderRef: 'T5S-EMP-A', deviceRefs: ['T5S-CAM-1', 'T5S-CAM-3'] });
    await ctx.sql`update "Devices" set "IsDeleted" = true where "Id" = ${cams.three}`;

    expect(await cameraIds(leaderA)).toEqual([cams.one]);
  });

  it("leaves a missing camera out of the leader's scope", async () => {
    await ingest({ jobId: 'T5S-J9', leaderRef: 'T5S-EMP-A', deviceRefs: ['T5S-CAM-1', 'T5S-CAM-3'] });
    await ctx.sql`update "Devices" set "VendorMissingSince" = now() where "Id" = ${cams.three}`;

    expect(await cameraIds(leaderA)).toEqual([cams.one]);
    expect((await scope.cameraIdsByOwner([{ userId: leaderA, teamId: null }])).get(leaderA)).toEqual([cams.one]);
  });

  it('returns camera details for the app', async () => {
    await ingest({ jobId: 'T5S-J8', leaderRef: 'T5S-EMP-A', deviceRefs: ['T5S-CAM-1'] });

    expect(await scope.cameras(leaderA)).toEqual([
      expect.objectContaining({
        id: cams.one,
        deviceCode: 'T5S-CAM-1',
        name: 'กล้อง T5S-CAM-1',
        kind: 1,
        streamingEnabled: true,
        status: 1,
      }),
    ]);
  });
});
