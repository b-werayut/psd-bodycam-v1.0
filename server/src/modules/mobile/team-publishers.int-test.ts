import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { cleanupBooking, ingestJob } from '../../test/booking-fixtures';
import { bootHttpContext, createTestUsers, dropTestUsers, recordingGateway, type HttpContext } from '../../test/int-helpers';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import { MOBILE_CAMERA_STATUS_CHANGED, TeamCameraStatusPublisher } from './team-camera-status.publisher';
import { TeamGpsPublisher } from './team-gps.publisher';
import { TeamScopeService } from './team-scope.service';

const PREFIX = 'T5G-';
const USER_PREFIX = 't5g_';
const NOW = new Date('2097-05-10T03:00:00Z');
const CHECK_IN = '2097-05-10T02:00:00Z';

let ctx: HttpContext;
let db: DrizzleDB;
let leaderA: bigint;
let leaderB: bigint;
const cams: Record<'one' | 'two' | 'three', bigint> = { one: 0n, two: 0n, three: 0n };

type Point = { deviceId: string; lat: number };
type Emit = [string, string, { points: Point[] }];

const ingest = (job: Parameters<typeof ingestJob>[3]) => ingestJob(ctx.sql, db, PREFIX, job, NOW);
const dropDevices = () => ctx.sql`delete from "Devices" where "DeviceCode" like ${PREFIX + '%'}`;
const pointsFor = (...ids: bigint[]): Point[] => ids.map((id) => ({ deviceId: String(id), lat: 13.75 }));

const record = async (send: (gateway: RealtimeGateway) => Promise<void>) => {
  const recorder = recordingGateway();
  await send(recorder.gateway as unknown as RealtimeGateway);
  return (recorder.emits as Emit[]).sort((a, b) => a[0].localeCompare(b[0]));
};
const publish = (points: Point[]) =>
  record((gateway) => new TeamGpsPublisher(ctx.app.get(TeamScopeService), gateway).publish(points));
const statusChanged = (...ids: bigint[]) =>
  record((gateway) => new TeamCameraStatusPublisher(ctx.app.get(TeamScopeService), gateway).publish(ids.map(String)));

const setLeaderGrant = (code: string, granted: boolean) =>
  granted
    ? ctx.sql`
        insert into "RolePermissions" ("RoleId", "PermissionId")
        select r."Id", p."Id" from "Roles" r join "Permissions" p on p."Code" = ${code}
        where r."Code" = 'TEAM_LEADER' on conflict do nothing`
    : ctx.sql`
        delete from "RolePermissions"
        where "RoleId" = (select "Id" from "Roles" where "Code" = 'TEAM_LEADER')
          and "PermissionId" = (select "Id" from "Permissions" where "Code" = ${code})`;
const restoreLeaderGrants = async () => {
  await setLeaderGrant('tracking:view', true);
  await setLeaderGrant('devices:read', true);
};

const twoTeamsWorking = async () => {
  await ingest({ jobId: 'T5G-J1', leaderRef: 'T5G-EMP-A', deviceRefs: ['T5G-CAM-1'] });
  await ingest({
    jobId: 'T5G-J2',
    status: 'IN_PROGRESS',
    teamRef: 'T5G-TEAM-B',
    leaderRef: 'T5G-EMP-B',
    checkInAt: CHECK_IN,
    deviceRefs: ['T5G-CAM-2'],
  });
};

beforeAll(async () => {
  ctx = await bootHttpContext();
  db = ctx.app.get<DrizzleDB>(DRIZZLE);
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
  await ctx.sql`update "Users" set "BookingEmployeeRef" = 'T5G-EMP-A' where "Id" = ${leaderA}`;
  await ctx.sql`update "Users" set "BookingEmployeeRef" = 'T5G-EMP-B' where "Id" = ${leaderB}`;
  for (const [key, code] of [['one', 'T5G-CAM-1'], ['two', 'T5G-CAM-2'], ['three', 'T5G-CAM-3']] as const) {
    const [row] = await ctx.sql`
      insert into "Devices" ("DeviceCode", "VendorDeviceId", "Kind") values (${code}, ${code}, 1) returning "Id"`;
    cams[key] = row.Id as bigint;
  }
});

beforeEach(async () => {
  await cleanupBooking(ctx.sql, PREFIX);
  await restoreLeaderGrants();
  await ctx.sql`update "Users" set "Status" = 1 where "Id" in (${leaderA}, ${leaderB})`;
  await ctx.sql`update "Devices" set "VendorMissingSince" = null where "DeviceCode" like ${PREFIX + '%'}`;
});

afterAll(async () => {
  await restoreLeaderGrants();
  await cleanupBooking(ctx.sql, PREFIX);
  await dropTestUsers(ctx.sql, [`${USER_PREFIX}%`]);
  await dropDevices();
  await ctx.close();
});

describe('TeamGpsPublisher', () => {
  it('each team leader gets gps:batch with only the cameras in their scope', async () => {
    await twoTeamsWorking();

    expect(await publish(pointsFor(cams.one, cams.two, cams.three))).toEqual([
      [`user:${leaderA}`, 'gps:batch', { points: pointsFor(cams.one) }],
      [`user:${leaderB}`, 'gps:batch', { points: pointsFor(cams.two) }],
    ]);
  });

  it('sends no GPS of a missing camera to the leader', async () => {
    await twoTeamsWorking();
    await ctx.sql`update "Devices" set "VendorMissingSince" = now() where "Id" = ${cams.two}`;

    expect(await publish(pointsFor(cams.one, cams.two))).toEqual([
      [`user:${leaderA}`, 'gps:batch', { points: pointsFor(cams.one) }],
    ]);
  });

  it('a leader with no camera among the points gets nothing', async () => {
    await twoTeamsWorking();

    expect(await publish(pointsFor(cams.two))).toEqual([[`user:${leaderB}`, 'gps:batch', { points: pointsFor(cams.two) }]]);
  });

  it('a camera another team has open is not pushed to my planned job', async () => {
    await twoTeamsWorking();
    await ingest({ jobId: 'T5G-J3', leaderRef: 'T5G-EMP-A', deviceRefs: ['T5G-CAM-2'] });

    expect(await publish(pointsFor(cams.two))).toEqual([[`user:${leaderB}`, 'gps:batch', { points: pointsFor(cams.two) }]]);
  });

  it('nothing is pushed when TEAM_LEADER lacks tracking:view', async () => {
    await twoTeamsWorking();
    await setLeaderGrant('tracking:view', false);

    expect(await publish(pointsFor(cams.one, cams.two))).toEqual([]);
  });

  it('an inactive leader gets nothing', async () => {
    await twoTeamsWorking();
    await ctx.sql`update "Users" set "Status" = 2 where "Id" = ${leaderA}`;

    expect(await publish(pointsFor(cams.one, cams.two))).toEqual([
      [`user:${leaderB}`, 'gps:batch', { points: pointsFor(cams.two) }],
    ]);
  });
});

describe('TeamCameraStatusPublisher', () => {
  it('tells only the leaders whose cameras changed, without a payload', async () => {
    await twoTeamsWorking();

    expect(await statusChanged(cams.one, cams.three)).toEqual([[`user:${leaderA}`, MOBILE_CAMERA_STATUS_CHANGED, undefined]]);
  });

  it('each leader is told once even when several of their cameras changed', async () => {
    await twoTeamsWorking();
    await ingest({ jobId: 'T5G-J4', leaderRef: 'T5G-EMP-A', deviceRefs: ['T5G-CAM-3'] });

    expect(await statusChanged(cams.one, cams.two, cams.three)).toEqual([
      [`user:${leaderA}`, MOBILE_CAMERA_STATUS_CHANGED, undefined],
      [`user:${leaderB}`, MOBILE_CAMERA_STATUS_CHANGED, undefined],
    ]);
  });

  it('nothing is sent when TEAM_LEADER lacks devices:read', async () => {
    await twoTeamsWorking();
    await setLeaderGrant('devices:read', false);

    expect(await statusChanged(cams.one, cams.two)).toEqual([]);
  });

  it('no changed camera means no query and no notice', async () => {
    await twoTeamsWorking();

    expect(await statusChanged()).toEqual([]);
  });
});
