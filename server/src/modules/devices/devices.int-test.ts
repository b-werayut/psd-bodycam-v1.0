import type { RedisClientType } from 'redis';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import { DSS_CLIENT, type DssClient } from '../../common/dss/dss-client';
import { lockKey } from '../../common/lock/lock-key';
import { deviceStatusCacheKey } from '../../common/redis/cache-key';
import { REDIS_CLIENT } from '../../common/redis/redis.module';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import {
  bearerFor,
  bootHttpContext,
  createTestUsers,
  dropTestUsers,
  eventually,
  resetDevices,
  type HttpContext,
} from '../../test/int-helpers';
import { DeviceStatusDisplayService } from './device-status-display.service';
import { DeviceSyncService } from './device-sync.service';

const PREFIX = 't8d_';
const PASSWORD = 'Test@12345';

let ctx: HttpContext;
let dss: DssClient;
let viewer: string;
let admin: string;
let operator: string;
let ids: bigint[];

const clearCache = async () => {
  const redis = ctx.app.get<RedisClientType | null>(REDIS_CLIENT);
  if (redis?.isReady && ids.length) await redis.del(ids.map((id) => deviceStatusCacheKey(id)));
};
const setCacheSeconds = async (value: string) => {
  await ctx.sql`update "Settings" set "SettingValue" = ${value} where "SettingKey" = 'status.display-cache-seconds'`;
  ctx.app.get(SettingsService).invalidate();
};
const list = (query = 'pageSize=100') => ctx.http.get(`/api/devices?${query}`).set('Authorization', viewer);
type Row = { deviceCode: string; platformState: string; platformStatusFetchedAt: string | null };
const byCode = (rows: Row[], code: string) => rows.find((r) => r.deviceCode === code)!;

beforeAll(async () => {
  ctx = await bootHttpContext();
  await resetDevices(ctx.sql);
  await createTestUsers(
    ctx.sql,
    [
      { username: `${PREFIX}viewer`, role: 'VIEWER' },
      { username: `${PREFIX}admin`, role: 'ADMIN' },
      { username: `${PREFIX}operator`, role: 'OPERATOR' },
    ],
    await hashPassword(PASSWORD),
  );
  viewer = await bearerFor(ctx.http, `${PREFIX}viewer`, PASSWORD);
  admin = await bearerFor(ctx.http, `${PREFIX}admin`, PASSWORD);
  operator = await bearerFor(ctx.http, `${PREFIX}operator`, PASSWORD);
  dss = ctx.app.get<DssClient>(DSS_CLIENT);
  await ctx.app.get(DeviceSyncService).syncOnce();
  ids = (await ctx.sql`select "Id" from "Devices" order by "Id"`).map((r) => r.Id as bigint);
});

beforeEach(async () => {
  await clearCache();
  await setCacheSeconds('10');
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await clearCache();
  await setCacheSeconds('10');
  await resetDevices(ctx.sql);
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

describe('GET /api/devices', () => {
  it('lists cameras by code with the status DSS gives (VIEWER can read)', async () => {
    const r = await list();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ page: 1, pageSize: 100, total: 100 });
    expect(r.body.data[0]).toMatchObject({
      deviceCode: 'SIM-0001',
      vendorDeviceId: 'SIM-0001',
      kind: 1,
      status: 1,
      streamingEnabled: true,
      vendorMissingSince: null,
      platformState: 'online',
      currentTeam: null,
    });
    expect(typeof r.body.data[0].id).toBe('string');
    expect(byCode(r.body.data, 'SIM-0010').platformState).toBe('offline');
    expect(Date.parse(r.body.data[0].platformStatusFetchedAt)).not.toBeNaN();
    expect(Date.parse(r.body.data[0].vendorSeenAt)).not.toBeNaN();
  });

  it('hides cameras missing from DSS from users without org:manage', async () => {
    const hidden = ids[1];
    await ctx.sql`update "Devices" set "VendorMissingSince" = now() where "Id" = ${hidden}`;
    try {
      const asOperator = await ctx.http.get('/api/devices?pageSize=100').set('Authorization', operator);
      const asViewer = await list();
      const asAdmin = await ctx.http.get('/api/devices?pageSize=100').set('Authorization', admin);

      for (const r of [asOperator, asViewer]) {
        expect(r.status).toBe(200);
        expect(r.body.total).toBe(99);
        expect(r.body.data.map((d: { id: string }) => d.id)).not.toContain(String(hidden));
      }
      expect(asAdmin.body.total).toBe(100);
      const row = asAdmin.body.data.find((d: { id: string }) => d.id === String(hidden));
      expect(typeof row.vendorMissingSince).toBe('string');
    } finally {
      await ctx.sql`update "Devices" set "VendorMissingSince" = null where "Id" = ${hidden}`;
    }
  });

  it('two requests within the cache window call DSS once (DL45)', async () => {
    const spy = vi.spyOn(dss, 'listDevices');
    await list();
    await list();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('status.display-cache-seconds = 0 ⇒ DSS on every request', async () => {
    await setCacheSeconds('0');
    const spy = vi.spyOn(dss, 'listDevices');
    await list();
    await list();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('DSS down ⇒ status from DeviceState, platformStatusFetchedAt null', async () => {
    await setCacheSeconds('0');
    vi.spyOn(dss, 'listDevices').mockRejectedValue(new Error('DSS down'));
    await ctx.sql`
      update "DeviceState" set "PlatformState" = 1, "LastObservedAt" = now()
      where "DeviceId" = (select "Id" from "Devices" where "DeviceCode" = 'SIM-0001')`;
    const r = await list();
    expect(r.status).toBe(200);
    expect(byCode(r.body.data, 'SIM-0001')).toMatchObject({ platformState: 'online', platformStatusFetchedAt: null });
    expect(byCode(r.body.data, 'SIM-0002')).toMatchObject({ platformState: 'unknown', platformStatusFetchedAt: null });
  });

  it('filters by computed status, searches by code, pages', async () => {
    const offline = await list('pageSize=100&online=offline');
    expect(offline.body.total).toBe(10);
    expect(offline.body.data.every((d: Row) => d.platformState === 'offline')).toBe(true);
    const search = await list('q=SIM-000');
    expect(search.body.total).toBe(9);
    const page2 = await list('pageSize=20&page=2');
    expect(page2.body.data[0].deviceCode).toBe('SIM-0021');
  });

  it('filters by camera status and kind', async () => {
    expect((await list('pageSize=100&status=1&kind=1')).body.total).toBe(100);
    expect((await list('status=4')).body.total).toBe(0);
    expect((await list('kind=2')).body.total).toBe(0);
  });

  it('rejects a bad filter and an anonymous caller', async () => {
    expect((await list('online=maybe')).status).toBe(400);
    expect((await ctx.http.get('/api/devices')).status).toBe(401);
  });
});

describe('POST /api/devices/sync', () => {
  const sync = (token: string) => ctx.http.post('/api/devices/sync').set('Authorization', token);

  it('ADMIN syncs with DSS now and gets the result, audited as SYNC_DEVICES', async () => {
    await ctx.sql`delete from "AuditLogs" where "ActorUsername" = ${`${PREFIX}admin`} and "Action" = 'SYNC_DEVICES'`;
    const r = await sync(admin);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      vendorTotal: 100,
      complete: true,
      created: 0,
      createdCodes: [],
      missingCodes: [],
      reappearedCodes: [],
      skippedItems: [],
    });
    const audit = await eventually(async () => {
      const [row] = await ctx.sql`
        select "ResourceType" from "AuditLogs" where "ActorUsername" = ${`${PREFIX}admin`} and "Action" = 'SYNC_DEVICES'`;
      return row;
    });
    expect(audit).toMatchObject({ ResourceType: 'Devices' });
  });

  it('OPERATOR and VIEWER cannot sync (org:manage)', async () => {
    expect((await sync(operator)).status).toBe(403);
    expect((await sync(viewer)).status).toBe(403);
  });

  it('409 DEVICE_SYNC_BUSY while another sync holds the lock', async () => {
    const redis = ctx.app.get<RedisClientType | null>(REDIS_CLIENT);
    if (!redis?.isReady) throw new Error('integration tests need Redis');
    const key = lockKey('device:sync');
    await redis.set(key, 'held-by-test', { EX: 30 });
    try {
      const r = await sync(admin);
      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({ code: 'DEVICE_SYNC_BUSY' });
    } finally {
      await redis.del(key);
    }
  });

  it('502 DEVICE_SYNC_FAILED when DSS cannot give the device list', async () => {
    vi.spyOn(dss, 'listDevices').mockRejectedValue(new Error('DSS down'));
    const r = await sync(admin);
    expect(r.status).toBe(502);
    expect(r.body).toMatchObject({ code: 'DEVICE_SYNC_FAILED', message: 'ดึงรายการกล้องจาก DSS ไม่สำเร็จ ลองอีกครั้ง' });
  });
});

describe('DeviceStatusDisplayService fail-open (Redis)', () => {
  const service = (redis: unknown) =>
    new DeviceStatusDisplayService(
      redis as RedisClientType | null,
      dss,
      ctx.app.get(SettingsService),
      ctx.app.get<DrizzleDB>(DRIZZLE),
    );
  const sample = async () =>
    (await ctx.sql`select "Id", "VendorDeviceId" from "Devices" order by "Id" limit 3`).map((r) => ({
      id: r.Id as bigint,
      vendorDeviceId: r.VendorDeviceId as string,
    }));

  it('no Redis ⇒ still asks DSS', async () => {
    const spy = vi.spyOn(dss, 'listDevices');
    const map = await service(null).statuses(await sample());
    expect(spy).toHaveBeenCalledTimes(1);
    expect([...map.values()].map((s) => s.platformState)).toEqual(['online', 'online', 'online']);
  });

  it('concurrent lookups share one DSS call (review #6)', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const real = dss.listDevices.bind(dss);
    const spy = vi.spyOn(dss, 'listDevices').mockImplementation(async () => {
      await gate;
      return real();
    });
    const one = service(null);
    const devices = await sample();
    await ctx.app.get(SettingsService).getInt('status.display-cache-seconds');
    const pending = Promise.all([one.statuses(devices), one.statuses(devices), one.statuses(devices)]);
    await new Promise((resolve) => setTimeout(resolve, 200));
    release();
    const results = await pending;
    expect(spy).toHaveBeenCalledTimes(1);
    expect(results.every((m) => m.size === 3)).toBe(true);
  });

  it('DSS down: the next lookup within the cache window falls back at once (review #6)', async () => {
    const spy = vi.spyOn(dss, 'listDevices').mockRejectedValue(new Error('DSS down'));
    const one = service(null);
    const devices = await sample();
    await one.statuses(devices);
    const second = await one.statuses(devices);
    expect(spy).toHaveBeenCalledTimes(1);
    expect([...second.values()].every((s) => s.platformStatusFetchedAt === null)).toBe(true);
  });

  it('a paged (incomplete) list: cameras not on it use DeviceState, not "unknown" (review #5)', async () => {
    const devices = await sample();
    await ctx.sql`update "DeviceState" set "PlatformState" = 2, "LastObservedAt" = now() where "DeviceId" = ${devices[2].id}`;
    const listed = (await dss.listDevices()).devices.filter((d) => d.vendorDeviceId !== devices[2].vendorDeviceId);
    vi.spyOn(dss, 'listDevices').mockResolvedValue({ devices: listed, complete: false, fetchedAt: new Date() });
    const map = await service(null).statuses(devices);
    expect(map.get(String(devices[2].id))).toEqual({ platformState: 'offline', platformStatusFetchedAt: null });
    expect(map.get(String(devices[0].id))?.platformStatusFetchedAt).not.toBeNull();
  });

  it('Redis throwing on read and write ⇒ still asks DSS, no error', async () => {
    const broken = {
      isReady: true,
      mGet: () => Promise.reject(new Error('READONLY')),
      set: () => Promise.reject(new Error('READONLY')),
    };
    const map = await service(broken).statuses(await sample());
    expect(map.size).toBe(3);
  });
});
