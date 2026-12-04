import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../test/int-helpers';
import { GpsExportCleanupJob } from './gps-export-cleanup.job';
import { GpsExportWorker } from './gps-export.worker';

const PREFIX = 'gpsx-clean-';
const CODE = 'GPSX-CLEAN-CAM';
const NOW = new Date('2026-12-03T05:00:00.000Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let ctx: HttpContext;
let db: DrizzleDB;
let storageDir: string;
let userId: bigint;
let deviceId: bigint;

const exportDir = () => join(storageDir, 'gps-exports');
const statusOf = async (id: bigint) => (await ctx.sql`select "Status" from "GpsExports" where "Id" = ${id}`)[0].Status;
const rowOf = async (id: bigint) => (await ctx.sql`select * from "GpsExports" where "Id" = ${id}`)[0];

const jobCall = (id: bigint) => ['export', { exportId: String(id) }, { jobId: `gps-export-${id}` }] as const;

const file = (name: string, mtime?: Date): string => {
  const path = join(exportDir(), name);
  writeFileSync(path, 'x');
  if (mtime) utimesSync(path, mtime, mtime);
  return path;
};

const insertRow = async (values: {
  status: number;
  filePath?: string | null;
  expiresAt?: Date | null;
  startedAt?: Date | null;
  createdAt?: Date;
}): Promise<bigint> => {
  const [row] = await ctx.sql`
    insert into "GpsExports" ("Status", "DeviceIds", "FromDate", "ToDate", "StartAt", "EndAt", "RequestedBy",
                              "FilePath", "FileName", "ExpiresAt", "StartedAt", "CreatedAt")
    values (${values.status}, ${[String(deviceId)]}::bigint[], '2026-12-01', '2026-12-02',
            '2026-11-30T17:00:00Z', '2026-12-02T17:00:00Z', ${userId},
            ${values.filePath ?? null}, ${values.filePath ? 'gps-history_20261201-20261202.xlsx' : null},
            ${values.expiresAt ?? null}, ${values.startedAt ?? null}, ${values.createdAt ?? new Date()})
    returning "Id"`;
  return row.Id as bigint;
};

beforeAll(async () => {
  storageDir = mkdtempSync(join(tmpdir(), 'gpsx-clean-storage-'));
  vi.stubEnv('STORAGE_LOCAL_DIR', storageDir);
  ctx = await bootHttpContext();
  db = ctx.app.get<DrizzleDB>(DRIZZLE);
  await ctx.sql`delete from "Devices" where "DeviceCode" = ${CODE}`;
  const ids = await createTestUsers(ctx.sql, [{ username: `${PREFIX}op`, role: 'OPERATOR' }], await hashPassword('Test@12345'));
  userId = ids.get(`${PREFIX}op`)!;
  const [device] = await ctx.sql`
    insert into "Devices" ("DeviceCode", "VendorDeviceId", "Name", "Kind") values (${CODE}, 'vendor-gpsx-clean', 'Test GPS export camera', 1)
    returning "Id"`;
  deviceId = device.Id as bigint;
});

beforeEach(async () => {
  await ctx.sql`delete from "GpsExports" where "RequestedBy" = ${userId}`;
  rmSync(exportDir(), { recursive: true, force: true });
  mkdirSync(exportDir(), { recursive: true });
  vi.stubEnv('GPS_EXPORT_TIMEOUT_MINUTES', '60');
});

afterAll(async () => {
  if (ctx) {
    await ctx.sql`delete from "Devices" where "DeviceCode" = ${CODE}`;
    await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
    await ctx.close();
  }
  vi.unstubAllEnvs();
  rmSync(storageDir, { recursive: true, force: true });
});

describe('GpsExportCleanupJob.purgeExpired', () => {
  it('expired Ready -> file deleted and Expired; unexpired Ready untouched', async () => {
    const oldPath = file('old_1.xlsx');
    const freshPath = file('fresh_2.xlsx');
    const old = await insertRow({ status: 3, filePath: 'gps-exports/old_1.xlsx', expiresAt: new Date(NOW.getTime() - 1000) });
    const fresh = await insertRow({ status: 3, filePath: 'gps-exports/fresh_2.xlsx', expiresAt: new Date(NOW.getTime() + HOUR) });

    const count = await new GpsExportCleanupJob(db).purgeExpired(NOW);

    expect(count).toBeGreaterThanOrEqual(1);
    expect(await statusOf(old)).toBe(5);
    expect(existsSync(oldPath)).toBe(false);
    expect(await statusOf(fresh)).toBe(3);
    expect(existsSync(freshPath)).toBe(true);
  });

  it('removes gps-exports/*.part older than 1 h, keeps fresh ones and finished files', async () => {
    const oldPart = file('a_1.xlsx.part', new Date(NOW.getTime() - 2 * HOUR));
    const freshPart = file('b_2.xlsx.part', new Date(NOW.getTime() - 5 * MINUTE));
    const finished = file('keep_3.xlsx', new Date(NOW.getTime() - 5 * HOUR));

    await new GpsExportCleanupJob(db).purgeExpired(NOW);

    expect(existsSync(oldPart)).toBe(false);
    expect(existsSync(freshPart)).toBe(true);
    expect(existsSync(finished)).toBe(true);
  });

  it('Processing older than the timeout + 5 min -> Failed; a row inside it stays', async () => {
    const stuck = await insertRow({ status: 2, startedAt: new Date(NOW.getTime() - 66 * MINUTE) });
    const inside = await insertRow({ status: 2, startedAt: new Date(NOW.getTime() - 64 * MINUTE) });

    await new GpsExportCleanupJob(db).purgeExpired(NOW);

    const row = await rowOf(stuck);
    expect(row.Status).toBe(4);
    expect(row.ErrorMessage).toBe('งานค้าง ให้สั่งใหม่');
    expect(row.CompletedAt).toBeInstanceOf(Date);
    expect(await statusOf(inside)).toBe(2);
  });

  it('no gps-exports directory yet is fine', async () => {
    rmSync(exportDir(), { recursive: true, force: true });

    await expect(new GpsExportCleanupJob(db).purgeExpired(NOW)).resolves.toBe(0);
  });
});

describe('GpsExportCleanupJob.requeueStale', () => {
  it('adds only Queued rows older than 2 minutes, with the job id gps-export-{id}', async () => {
    const old = await insertRow({ status: 1, createdAt: new Date(Date.now() - 3 * MINUTE) });
    const fresh = await insertRow({ status: 1, createdAt: new Date(Date.now() - 30_000) });
    const processing = await insertRow({ status: 2, createdAt: new Date(Date.now() - 10 * MINUTE), startedAt: new Date() });
    const add = vi.fn().mockResolvedValue({});

    const added = await new GpsExportCleanupJob(db, { add } as never).requeueStale(new Date());

    expect(added).toBeGreaterThanOrEqual(1);
    expect(add).toHaveBeenCalledWith(...jobCall(old));
    expect(add).not.toHaveBeenCalledWith(...jobCall(fresh));
    expect(add).not.toHaveBeenCalledWith(...jobCall(processing));
  });

  it('an add error is logged and does not stop the cleanup round', async () => {
    const queued = await insertRow({ status: 1, createdAt: new Date(Date.now() - 5 * MINUTE) });
    const add = vi.fn().mockRejectedValue(new Error('redis down'));

    await expect(new GpsExportCleanupJob(db, { add } as never).purgeExpired(new Date())).resolves.toBeTypeOf('number');
    expect(add).toHaveBeenCalledWith(...jobCall(queued));
  });
});

describe('GpsExportWorker.recoverOnStart', () => {
  it('fails Processing rows older than the timeout and re-enqueues every Queued row', async () => {
    const stale = await insertRow({ status: 2, startedAt: new Date(Date.now() - 61 * MINUTE) });
    const fresh = await insertRow({ status: 2, startedAt: new Date(Date.now() - 5 * MINUTE) });
    const queued = await insertRow({ status: 1 });
    const add = vi.fn().mockResolvedValue({});
    const worker = new GpsExportWorker(db, { process: vi.fn(), abortActive: vi.fn() } as never, { add } as never);

    await worker.recoverOnStart();

    expect(await statusOf(stale)).toBe(4);
    expect((await rowOf(stale)).ErrorMessage).toBe('งานค้าง ให้สั่งใหม่');
    expect(await statusOf(fresh)).toBe(2);
    expect(add).toHaveBeenCalledWith(...jobCall(queued));
    expect(add).not.toHaveBeenCalledWith(...jobCall(stale));
    expect(add).not.toHaveBeenCalledWith(...jobCall(fresh));
  });

  it('no queue (REDIS_URL unset): still fails stale Processing rows', async () => {
    const stale = await insertRow({ status: 2, startedAt: new Date(Date.now() - 2 * HOUR) });

    await new GpsExportWorker(db, { process: vi.fn(), abortActive: vi.fn() } as never, null).recoverOnStart();

    expect(await statusOf(stale)).toBe(4);
  });
});
