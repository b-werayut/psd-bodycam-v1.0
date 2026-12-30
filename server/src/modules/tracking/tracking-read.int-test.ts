import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { bearerFor, bootHttpContext, createTestUsers, dropTestUsers, eventually, noTeamGps, recordingGateway, resetDevices, type HttpContext, withGrants } from '../../test/int-helpers';
import { DeviceSyncService } from '../devices/device-sync.service';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import { GpsIngestService } from './gps-ingest.service';
import { TrackingReadService } from './tracking-read.service';

const PREFIX = 't9r_';
const PASSWORD = 'Test@12345';
const MAP_LIMIT_MS = 35 * 24 * 3_600_000;

let ctx: HttpContext;
let viewer: string;
let admin: string;
let viewerWithoutGrants: string;
let sim1: string;
let t0: number;

const shiftNorth = (lat: number, meters: number) => lat + meters / 110_540;

beforeAll(async () => {
  ctx = await bootHttpContext();
  await resetDevices(ctx.sql);
  await createTestUsers(
    ctx.sql,
    [
      { username: `${PREFIX}viewer`, role: 'VIEWER' },
      { username: `${PREFIX}admin`, role: 'ADMIN' },
      { username: `${PREFIX}noperm`, role: 'VIEWER' },
    ],
    await hashPassword(PASSWORD),
  );
  viewer = await bearerFor(ctx.http, `${PREFIX}viewer`, PASSWORD);
  admin = await bearerFor(ctx.http, `${PREFIX}admin`, PASSWORD);
  viewerWithoutGrants = await bearerFor(ctx.http, `${PREFIX}noperm`, PASSWORD);

  await ctx.app.get(DeviceSyncService).syncOnce();
  const [row] = await ctx.sql`select "Id" from "Devices" where "DeviceCode" = 'SIM-0001'`;
  sim1 = String(row.Id);

  t0 = Date.now() - 2 * 3_600_000;
  const ingest = new GpsIngestService(
    ctx.app.get<DrizzleDB>(DRIZZLE),
    ctx.app.get(SettingsService),
    recordingGateway().gateway as unknown as RealtimeGateway,
    noTeamGps(),
  );
  const fixes: { at: number; lat: number }[] = [];
  for (let s = 0; s <= 600; s += 30) fixes.push({ at: s, lat: 13.75 });
  for (let s = 630; s <= 1200; s += 30) fixes.push({ at: s, lat: shiftNorth(13.75, (s - 600) * 1.4) });
  await ingest.ingest(
    fixes.map((f) => ({ deviceId: BigInt(sim1), recordedAt: new Date(t0 + f.at * 1000), lat: f.lat, lng: 100.5, speedKph: null })),
  );
  await ingest.ingest([
    { deviceId: BigInt(sim1), recordedAt: new Date(t0 + 1230_000), lat: 14.5, lng: 100.5, speedKph: null },
  ]);
  await ctx.sql`update "Devices" set "Status" = 4 where "DeviceCode" = 'SIM-0100'`;
});

afterAll(async () => {
  await resetDevices(ctx.sql);
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

describe('GET /api/tracking/positions', () => {
  it('every live camera with its last fix and screen status (tracking:view)', async () => {
    const r = await ctx.http.get('/api/tracking/positions').set('Authorization', viewer);
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(99);
    expect(r.body.fixActiveSeconds).toBe(150);
    const one = r.body.data.find((d: { deviceId: string }) => d.deviceId === sim1);
    expect(one).toMatchObject({ deviceCode: 'SIM-0001', fixValid: true, platformState: 'online' });
    expect(one.lat).toBeCloseTo(shiftNorth(13.75, 600 * 1.4), 9);
    expect(Date.parse(one.lastFixAt)).toBe(t0 + 1200_000);
    const noFix = r.body.data.find((d: { deviceCode: string }) => d.deviceCode === 'SIM-0002');
    expect(noFix).toMatchObject({ lat: null, lng: null, lastFixAt: null });
    expect(r.body.data.some((d: { deviceCode: string }) => d.deviceCode === 'SIM-0100')).toBe(false);
  });

  it('needs tracking:view', async () => {
    const refused = await withGrants(ctx.sql, 'VIEWER', [], async () =>
      ctx.http.get('/api/tracking/positions').set('Authorization', viewerWithoutGrants));
    expect(refused.status).toBe(403);
    expect((await ctx.http.get('/api/tracking/positions')).status).toBe(401);
  });
});

describe('GET /api/tracking/devices/:id/history', () => {
  const history = (id: string, from: string, to: string, auth = viewer) =>
    ctx.http
      .get(`/api/tracking/devices/${id}/history`)
      .query({ from, to })
      .set('Authorization', auth)
      .set('X-Correlation-Id', `t9r-${Date.parse(from)}`);
  const iso = (ms: number) => new Date(ms).toISOString();

  it('builds the route from valid points only and audits the view', async () => {
    const from = iso(t0 - 60_000);
    const r = await history(sim1, from, iso(t0 + 3_600_000));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      device: { id: sim1, code: 'SIM-0001' },
      pointCount: 41,
      suspectCount: 1,
      truncated: false,
      rules: { stopRadiusM: 50, stopMinMinutes: 5, gapSeconds: 150 },
    });
    expect(r.body.start).toMatchObject({ lat: 13.75, at: iso(t0) });
    expect(r.body.segments.length).toBeGreaterThan(0);
    expect(r.body.timeline[0]).toMatchObject({ kind: 'stop', index: 1, distanceFromPrevM: expect.any(Number) });
    expect(r.body.totalDistanceM).toEqual(expect.any(Number));
    expect(r.body.totalDistanceApprox).toEqual(expect.any(Boolean));

    const row = await eventually(async () => {
      const [found] = await ctx.sql`select "Action", "ResourceType", "ResourceId" from "AuditLogs"
                                    where "CorrelationId" = ${`t9r-${Date.parse(from)}`}`;
      return found;
    });
    expect(row).toMatchObject({ Action: 'VIEW_GPS_HISTORY', ResourceType: 'Devices', ResourceId: BigInt(sim1) });
  });

  it('accepts exactly 35 days and refuses 35 days + 1 ms with INVALID_RANGE', async () => {
    const to = t0 + 3_600_000;
    const longest = await history(sim1, iso(to - MAP_LIMIT_MS), iso(to));
    expect(longest.status).toBe(200);
    expect(longest.body.pointCount).toBe(41);

    const over = await history(sim1, iso(to - MAP_LIMIT_MS - 1), iso(to));
    expect(over.status).toBe(400);
    expect(over.body).toMatchObject({
      code: 'INVALID_RANGE',
      message: 'ดูเส้นทางบนแผนที่ได้ครั้งละไม่เกิน 35 วัน ช่วงที่ยาวกว่านี้ใช้ Export Excel',
    });
  });

  it('INVALID_RANGE for a bad range; 404 for an unknown camera; 403 without tracking:history', async () => {
    const bad = await history(sim1, iso(t0 + 3_600_000), iso(t0));
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('INVALID_RANGE');
    expect((await history(sim1, 'not-a-date', iso(t0))).body.code).toBe('INVALID_RANGE');
    expect((await history('999999999', iso(t0), iso(t0 + 3_600_000))).status).toBe(404);
    const refused = await withGrants(ctx.sql, 'VIEWER', [], async () => history(sim1, iso(t0), iso(t0 + 3_600_000), viewerWithoutGrants));
    expect(refused.status).toBe(403);
  });

  it('caps the points read and says so (truncated)', async () => {
    const service = ctx.app.get(TrackingReadService);
    const capped = await service.deviceHistory({ roleCode: 'SUPER_ADMIN', permissions: [] }, BigInt(sim1), new Date(t0), new Date(t0 + 3_600_000), 3);
    expect(capped.truncated).toBe(true);
    expect(capped.pointCount).toBe(3);
  });
});

describe('GET /api/tracking/devices/:id/last-fix', () => {
  const lastFix = (id: string, from: string, to: string, auth = viewer) =>
    ctx.http.get(`/api/tracking/devices/${id}/last-fix`).query({ from, to }).set('Authorization', auth);
  const iso = (ms: number) => new Date(ms).toISOString();

  it('returns the newest valid fix in the range, skipping a suspect one, over any length', async () => {
    const r = await lastFix(sim1, iso(t0 - 30 * 24 * 3_600_000), iso(t0 + 3_600_000));
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ lastFixAt: iso(t0 + 1_200_000) });
    expect((await lastFix(sim1, iso(t0), iso(t0 + 600_000))).body).toEqual({ lastFixAt: iso(t0 + 600_000) });
  });

  it('null when the camera has no valid fix in the range', async () => {
    const r = await lastFix(sim1, iso(t0 + 1_201_000), iso(t0 + 3_600_000));
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ lastFixAt: null });
  });

  it('INVALID_RANGE for a bad range; 404 for an unknown camera; 403 without tracking:history', async () => {
    expect((await lastFix(sim1, iso(t0 + 3_600_000), iso(t0))).body.code).toBe('INVALID_RANGE');
    expect((await lastFix('999999999', iso(t0), iso(t0 + 3_600_000))).status).toBe(404);
    const refused = await withGrants(ctx.sql, 'VIEWER', [], async () => lastFix(sim1, iso(t0), iso(t0 + 3_600_000), viewerWithoutGrants));
    expect(refused.status).toBe(403);
  });
});

describe('cameras missing from DSS', () => {
  const iso = (ms: number) => new Date(ms).toISOString();
  const range = () => ({ from: iso(t0 - 60_000), to: iso(t0 + 3_600_000) });

  it('treats a missing camera as unknown for users without org:manage', async () => {
    await ctx.sql`update "Devices" set "VendorMissingSince" = now() where "Id" = ${BigInt(sim1)}`;
    try {
      for (const [auth, visible] of [[viewer, false], [admin, true]] as const) {
        const positions = await ctx.http.get('/api/tracking/positions').set('Authorization', auth);
        expect(positions.status).toBe(200);
        expect(positions.body.data.some((p: { deviceId: string }) => p.deviceId === sim1)).toBe(visible);

        const history = await ctx.http.get(`/api/tracking/devices/${sim1}/history`).query(range()).set('Authorization', auth);
        const lastFix = await ctx.http.get(`/api/tracking/devices/${sim1}/last-fix`).query(range()).set('Authorization', auth);
        for (const r of [history, lastFix]) {
          if (visible) expect(r.status).toBe(200);
          else expect(r.body).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
        }
      }
    } finally {
      await ctx.sql`update "Devices" set "VendorMissingSince" = null where "Id" = ${BigInt(sim1)}`;
    }
  });
});
