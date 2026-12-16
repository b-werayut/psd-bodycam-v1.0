import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../../common/auth/auth-user';
import { hashPassword } from '../../common/auth/password';
import { PermissionCheckService } from '../../common/auth/permission-check.service';
import { GPS_EXPORT_QUEUE } from '../../common/queue/queue.module';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { bearerFor, bootHttpContext, createTestUsers, dropTestUsers, eventually, type HttpContext } from '../../test/int-helpers';
import { mobileSignIn } from '../../test/mobile-session';
import { sealDownloadTicket } from '../evidence-export/download-ticket';
import { streamUrlKey } from '../streaming/url-seal';
import { bangkokToday, earliestExportDay } from './gps-export-rules';
import { GpsExportService } from './gps-export.service';

const PREFIX = 'gpsx-http-';
const CODE_PREFIX = 'TEST-GPSX-';
const PASSWORD = 'Test@12345';
const FILE = Buffer.from('xlsx-bytes-0123456789');
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const FILE_NAME = 'gps-history_20261201-20261202.xlsx';

let ctx: HttpContext;
let storageDir: string;
const deviceIds: string[] = [];
let operator: string;
let operatorId: bigint;
let admin: string;
let viewer: string;
let teamLeader: string;
let other: string;
let queueAdd: ReturnType<typeof vi.fn>;

const today = () => bangkokToday();

const bytes = (res: { on(e: string, f: (c?: Buffer) => void): void }, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c) => chunks.push(c as Buffer));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

const body = (ids: string[], from = today(), to = today()) => ({ deviceIds: ids, fromDate: from, toDate: to });

const post = (token: string, payload: unknown) => ctx.http.post('/api/tracking/exports').set('Authorization', token).send(payload as object);

const clearExports = async () => {
  await ctx.sql`delete from "GpsExports" where "RequestedBy" in (select "Id" from "Users" where "Username" like ${`${PREFIX}%`})`;
};

const insertRow = async (overrides: { status?: number; expired?: boolean; withFile?: boolean; userId?: bigint; ageHours?: number; expiresInHours?: number } = {}) => {
  const rel = `gps-exports/test-${Date.now()}-${Math.random().toString(36).slice(2)}.xlsx`;
  const status = overrides.status ?? 3;
  if (status === 3 && overrides.withFile !== false) writeFileSync(join(storageDir, rel), FILE);
  const expires = overrides.expired ? new Date(Date.now() - 60_000) : new Date(Date.now() + 3_600_000);
  const requestedAt = new Date(Date.now() - (overrides.ageHours ?? 0) * 3_600_000);
  const ready = status === 3;
  const expiresAt = overrides.expiresInHours === undefined ? (ready ? expires : null) : new Date(Date.now() + overrides.expiresInHours * 3_600_000);
  const [row] = await ctx.sql`
    insert into "GpsExports" ("Status", "DeviceIds", "FromDate", "ToDate", "StartAt", "EndAt", "FilePath", "FileName", "FileSizeBytes", "RequestedBy", "RequestedAt", "ExpiresAt")
    values (${status}, ${ctx.sql.array([deviceIds[0]], 20)}, ${today()}, ${today()}, now() - interval '1 day', now(),
      ${ready ? rel : null}, ${ready ? FILE_NAME : null}, ${ready ? FILE.length : null}, ${overrides.userId ?? operatorId}, ${requestedAt}, ${expiresAt})
    returning "Id"`;
  return String(row.Id);
};

const ticketFor = (id: string, token = operator) => ctx.http.post(`/api/tracking/exports/${id}/download-ticket`).set('Authorization', token);

const setGrant = async (roleCode: string, permission: string, on: boolean) => {
  const [r] = await ctx.sql`select r."Id" as "RoleId", p."Id" as "PermissionId" from "Roles" r, "Permissions" p where r."Code" = ${roleCode} and p."Code" = ${permission}`;
  if (on) {
    await ctx.sql`insert into "RolePermissions" ("RoleId", "PermissionId") values (${r.RoleId}, ${r.PermissionId}) on conflict do nothing`;
  } else {
    await ctx.sql`delete from "RolePermissions" where "RoleId" = ${r.RoleId} and "PermissionId" = ${r.PermissionId}`;
  }
};

beforeAll(async () => {
  storageDir = mkdtempSync(join(tmpdir(), 'gpsx-int-'));
  mkdirSync(join(storageDir, 'gps-exports'));
  vi.stubEnv('STORAGE_LOCAL_DIR', storageDir);
  vi.stubEnv('GPS_EXPORT_RATE_LIMIT_PER_HOUR', '100000');
  ctx = await bootHttpContext();
  queueAdd = vi.fn().mockResolvedValue({});
  (ctx.app.get(GPS_EXPORT_QUEUE) as { add: unknown }).add = queueAdd;
  await ctx.sql`delete from "Devices" where "DeviceCode" like ${`${CODE_PREFIX}%`}`;
  for (let i = 0; i < 31; i += 1) {
    const [dev] = await ctx.sql`insert into "Devices" ("DeviceCode", "VendorDeviceId", "Name", "Kind") values (${`${CODE_PREFIX}${String(i).padStart(2, '0')}`}, ${`vendor-gpsx-${i}`}, ${`Test GPS export camera ${i}`}, 1) returning "Id"`;
    deviceIds.push(String(dev.Id));
  }
  const hash = await hashPassword(PASSWORD);
  const ids = await createTestUsers(
    ctx.sql,
    [
      { username: `${PREFIX}operator`, role: 'OPERATOR' },
      { username: `${PREFIX}admin`, role: 'ADMIN' },
      { username: `${PREFIX}viewer`, role: 'VIEWER' },
      { username: `${PREFIX}leader`, role: 'TEAM_LEADER' },
      { username: `${PREFIX}other`, role: 'OPERATOR' },
    ],
    hash,
  );
  operatorId = ids.get(`${PREFIX}operator`) as bigint;
  operator = await bearerFor(ctx.http, `${PREFIX}operator`, PASSWORD);
  admin = await bearerFor(ctx.http, `${PREFIX}admin`, PASSWORD);
  viewer = await bearerFor(ctx.http, `${PREFIX}viewer`, PASSWORD);
  const leaderLogin = await mobileSignIn(ctx.http, `${PREFIX}leader`, PASSWORD);
  teamLeader = `Bearer ${leaderLogin.body.accessToken}`;
  other = await bearerFor(ctx.http, `${PREFIX}other`, PASSWORD);
});

beforeEach(async () => {
  queueAdd.mockClear();
  await clearExports();
});

afterAll(async () => {
  if (ctx) {
    await setGrant('VIEWER', 'tracking:export', false);
    await clearExports();
    await ctx.sql`delete from "AuditLogs" where "ActorUsername" like ${`${PREFIX}%`}`;
    await ctx.sql`delete from "Devices" where "DeviceCode" like ${`${CODE_PREFIX}%`}`;
    await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
    await ctx.close();
  }
  vi.unstubAllEnvs();
  rmSync(storageDir, { recursive: true, force: true });
});

describe('POST /tracking/exports', () => {
  it('refuses a GPS export that includes a missing camera without org:manage', async () => {
    await ctx.sql`update "Devices" set "VendorMissingSince" = now() where "Id" = ${deviceIds[4]}`;
    try {
      const hidden = await post(operator, body([deviceIds[0], deviceIds[4]]));
      expect(hidden.status).toBe(404);
      expect(hidden.body.code).toBe('DEVICE_NOT_FOUND');
      expect((await post(admin, body([deviceIds[0], deviceIds[4]]))).status).toBe(201);
    } finally {
      await ctx.sql`update "Devices" set "VendorMissingSince" = null where "Id" = ${deviceIds[4]}`;
    }
  });

  it('forbids VIEWER and TEAM_LEADER', async () => {
    expect((await post(viewer, body([deviceIds[0]]))).status).toBe(403);
    expect((await post(teamLeader, body([deviceIds[0]]))).status).toBe(403);
  });

  it.each(['operator', 'admin'])('%s gets 201 with a queued view and enqueues the job', async (who) => {
    const token = who === 'operator' ? operator : admin;
    const res = await post(token, body([deviceIds[0], deviceIds[1]]));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 1, progress: 0, deviceCount: 2, fromDate: today(), toDate: today(), fileName: null });
    expect(queueAdd).toHaveBeenCalledWith('export', { exportId: res.body.id }, { jobId: `gps-export-${res.body.id}` });
  });

  it('persists a queued export when Redis cannot enqueue it', async () => {
    queueAdd.mockRejectedValueOnce(new Error('queue temporarily unavailable'));
    const response = await post(operator, body([deviceIds[0]]));

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ status: 1, progress: 0, fileName: null });
    const [row] = await ctx.sql`select "Status", "StartedAt" from "GpsExports" where "Id" = ${response.body.id as string}`;
    expect(row).toEqual({ Status: 1, StartedAt: null });
  });

  it('works for VIEWER once tracking:export is granted in the DB', async () => {
    await setGrant('VIEWER', 'tracking:export', true);
    try {
      const granted = await bearerFor(ctx.http, `${PREFIX}viewer`, PASSWORD);
      expect((await post(granted, body([deviceIds[0]]))).status).toBe(201);
    } finally {
      await setGrant('VIEWER', 'tracking:export', false);
    }
  });

  it('validates the device list', async () => {
    const tooMany = await post(operator, body(deviceIds));
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.code).toBe('VALIDATION_FAILED');
    expect((await post(operator, body([deviceIds[0], deviceIds[0]]))).status).toBe(400);
    expect((await post(operator, body([]))).status).toBe(400);
    for (const ids of [['9999999999999999999'], ['1', '01'], ['0']]) {
      const res = await post(operator, body(ids));
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    }
  });

  it('rejects a range that starts before the earliest export day', async () => {
    const res = await post(operator, body([deviceIds[0]], '2000-01-01', today()));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_RANGE');
    expect(earliestExportDay() > '2000-01-01').toBe(true);
  });

  it('only queues a timed export when at least one selected camera has a valid point inside the interval', async () => {
    const startAt = new Date(Date.now() - 86_400_000).toISOString();
    const endAt = new Date(Date.parse(startAt) + 600_000).toISOString();
    const payload = { deviceIds: [deviceIds[0], deviceIds[1]], startAt, endAt };

    try {
      await ctx.sql`
        insert into "GpsLocations" ("DeviceId", "RecordedAt", "Lat", "Lng", "IsValidFix") values
        (${deviceIds[0]}, ${endAt}, 13, 100, true),
        (${deviceIds[1]}, ${startAt}, 13, 100, false),
        (${deviceIds[2]}, ${startAt}, 13, 100, true)`;
      const refused = await post(operator, payload);
      expect(refused.status).toBe(400);
      expect(refused.body.code).toBe('GPS_EXPORT_NO_DATA');
      expect(queueAdd).not.toHaveBeenCalled();

      await ctx.sql`
        update "GpsLocations" set "IsValidFix" = true
        where "DeviceId" = ${deviceIds[1]} and "RecordedAt" = ${startAt}`;
      const accepted = await post(operator, payload);
      expect(accepted.status).toBe(201);
      expect(accepted.body).toMatchObject({ startAt, endAt, deviceCount: 2 });
      const [stored] = await ctx.sql`select "StartAt", "EndAt" from "GpsExports" where "Id" = ${accepted.body.id as string}`;
      expect(stored).toEqual({ StartAt: new Date(startAt), EndAt: new Date(endAt) });
      expect(queueAdd).toHaveBeenCalledOnce();
    } finally {
      await ctx.sql`delete from "GpsLocations" where "DeviceId" in ${ctx.sql(deviceIds.slice(0, 3))}`;
    }
  });

  it('rejects incomplete or mixed date and time bounds', async () => {
    const startAt = new Date(Date.now() - 86_400_000).toISOString();
    const endAt = new Date().toISOString();
    expect((await post(operator, { deviceIds: [deviceIds[0]], startAt })).status).toBe(400);
    expect((await post(operator, { ...body([deviceIds[0]]), startAt, endAt })).status).toBe(400);
    expect(queueAdd).not.toHaveBeenCalled();
  });

  it('404 DEVICE_NOT_FOUND for unknown and soft-deleted cameras, 201 for retired', async () => {
    const unknown = await post(operator, body([deviceIds[0], '999999999']));
    expect(unknown.status).toBe(404);
    expect(unknown.body.code).toBe('DEVICE_NOT_FOUND');

    await ctx.sql`update "Devices" set "IsDeleted" = true where "Id" = ${deviceIds[2]}`;
    try {
      const deleted = await post(operator, body([deviceIds[2]]));
      expect(deleted.status).toBe(404);
      expect(deleted.body.code).toBe('DEVICE_NOT_FOUND');
    } finally {
      await ctx.sql`update "Devices" set "IsDeleted" = false where "Id" = ${deviceIds[2]}`;
    }

    await ctx.sql`update "Devices" set "Status" = 4 where "Id" = ${deviceIds[3]}`;
    try {
      expect((await post(operator, body([deviceIds[3]]))).status).toBe(201);
    } finally {
      await ctx.sql`update "Devices" set "Status" = 1 where "Id" = ${deviceIds[3]}`;
    }
  });

  it('second request while one is queued is 409, then allowed once the first is Ready', async () => {
    const first = await post(operator, body([deviceIds[0]]));
    expect(first.status).toBe(201);
    const second = await post(operator, body([deviceIds[1]]));
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('GPS_EXPORT_IN_PROGRESS');
    expect(second.body.message).toBe('มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน');
    expect((await post(other, body([deviceIds[1]]))).status).toBe(201);
    await ctx.sql`update "GpsExports" set "Status" = 3 where "Id" = ${first.body.id}`;
    expect((await post(operator, body([deviceIds[1]]))).status).toBe(201);
  });

  it('writes an audit row with the request body', async () => {
    const request = body([deviceIds[0]]);
    const res = await post(operator, request);
    expect(res.status).toBe(201);
    const row = await eventually(async () => {
      const [audit] = await ctx.sql`select "ResourceType", "ResourceId", "Changes" from "AuditLogs"
        where "ActorUsername" = ${`${PREFIX}operator`} and "Action" = 'REQUEST_GPS_EXPORT'
          and "ResourceId" = ${res.body.id as string}`;
      return audit;
    });
    expect(row.ResourceType).toBe('GpsExports');
    expect(String(row.ResourceId)).toBe(res.body.id);
    expect(row.Changes).toMatchObject(request);
  });
});

describe('GET /tracking/exports', () => {
  it('lists only my recent exports, newest first, in the envelope', async () => {
    const older = await insertRow({ status: 4 });
    const newer = await insertRow({ status: 3 });
    await insertRow({ ageHours: 25, status: 4 });
    await insertRow({ userId: ((await ctx.sql`select "Id" from "Users" where "Username" = ${`${PREFIX}other`}`)[0].Id as bigint) });
    const res = await ctx.http.get('/api/tracking/exports').set('Authorization', operator);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);
    expect(res.body.page).toBe(1);
    expect(res.body.pageSize).toBe(20);
    expect(res.body.data.map((r: { id: string }) => r.id)).toEqual([newer, older]);
  });

  it('keeps a file requested over 24 hours ago that has not expired yet', async () => {
    const id = await insertRow({ status: 3, ageHours: 25 });
    const res = await ctx.http.get('/api/tracking/exports').set('Authorization', operator);
    expect(res.status).toBe(200);
    expect(res.body.data.map((r: { id: string }) => r.id)).toEqual([id]);
  });

  it('keeps a queued or processing export however old it is', async () => {
    const processing = await insertRow({ status: 2, ageHours: 28 });
    const queued = await insertRow({ status: 1, ageHours: 30 });
    const res = await ctx.http.get('/api/tracking/exports').set('Authorization', operator);
    expect(res.body.total).toBe(2);
    expect(res.body.data.map((r: { id: string }) => r.id)).toEqual([processing, queued]);
  });

  it('drops expired and failed exports requested over 24 hours ago', async () => {
    await insertRow({ status: 5, ageHours: 25, expiresInHours: -1 });
    await insertRow({ status: 4, ageHours: 25 });
    const recent = await insertRow({ status: 4, ageHours: 23 });
    const res = await ctx.http.get('/api/tracking/exports').set('Authorization', operator);
    expect(res.body.total).toBe(1);
    expect(res.body.data.map((r: { id: string }) => r.id)).toEqual([recent]);
  });

  it('forbids a role without tracking:export', async () => {
    expect((await ctx.http.get('/api/tracking/exports').set('Authorization', viewer)).status).toBe(403);
  });
});

describe('GET /tracking/exports/:id', () => {
  it('returns my export and hides another user\'s as 404 EXPORT_NOT_FOUND', async () => {
    const id = await insertRow();
    expect((await ctx.http.get(`/api/tracking/exports/${id}`).set('Authorization', operator)).status).toBe(200);
    const res = await ctx.http.get(`/api/tracking/exports/${id}`).set('Authorization', other);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('EXPORT_NOT_FOUND');
  });
});

describe('download ticket and file', () => {
  it('queued row: EXPORT_NOT_READY; expired: EXPORT_EXPIRED; other user: EXPORT_NOT_FOUND', async () => {
    const queued = await insertRow({ status: 1 });
    const notReady = await ticketFor(queued);
    expect(notReady.status).toBe(404);
    expect(notReady.body.code).toBe('EXPORT_NOT_READY');
    const expiredId = await insertRow({ expired: true });
    const expired = await ticketFor(expiredId);
    expect(expired.status).toBe(404);
    expect(expired.body.code).toBe('EXPORT_EXPIRED');
    const foreign = await ticketFor(await insertRow(), other);
    expect(foreign.status).toBe(404);
    expect(foreign.body.code).toBe('EXPORT_NOT_FOUND');
  });

  it('ready row: ticket, then file with xlsx headers, audited', async () => {
    const id = await insertRow();
    const t = await ticketFor(id);
    expect(t.status).toBe(201);
    expect(t.body.fileName).toBe(FILE_NAME);
    expect(t.body.url).toMatch(/^\/api\/tracking\/exports\/download\?ticket=/);
    const res = await ctx.http.get(t.body.url).buffer(true).parse(bytes);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain(XLSX_TYPE);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['content-disposition']).toContain(FILE_NAME);
    expect(Buffer.compare(res.body as Buffer, FILE)).toBe(0);
    const audit = await ctx.sql`select 1 from "AuditLogs" where "ActorUsername" = ${`${PREFIX}operator`} and "Action" = 'DOWNLOAD_GPS_EXPORT'`;
    expect(audit.length).toBeGreaterThanOrEqual(1);
  });

  it('a user suspended after the ticket was issued gets 403', async () => {
    const id = await insertRow();
    const t = await ticketFor(id);
    await ctx.sql`update "Users" set "Status" = 2 where "Username" = ${`${PREFIX}operator`}`;
    try {
      expect((await ctx.http.get(t.body.url)).status).toBe(403);
    } finally {
      await ctx.sql`update "Users" set "Status" = 1 where "Username" = ${`${PREFIX}operator`}`;
    }
  });

  it('a role that lost tracking:export after the ticket was issued gets 403', async () => {
    const id = await insertRow();
    const t = await ticketFor(id);
    await setGrant('OPERATOR', 'tracking:export', false);
    try {
      expect((await ctx.http.get(t.body.url)).status).toBe(403);
    } finally {
      await setGrant('OPERATOR', 'tracking:export', true);
    }
  });

  it('evidence tickets cannot download a gps export and gps tickets cannot download evidence', async () => {
    const id = await insertRow();
    const evidence = sealDownloadTicket({ kind: 'evidence-export', exportId: BigInt(id), userId: operatorId, fileName: FILE_NAME }, streamUrlKey());
    expect((await ctx.http.get(`/api/tracking/exports/download?ticket=${encodeURIComponent(evidence)}`)).status).toBe(404);
    const t = await ticketFor(id);
    const ticket = new URL(t.body.url, 'http://x').searchParams.get('ticket') as string;
    expect((await ctx.http.get(`/api/evidence-exports/download?ticket=${encodeURIComponent(ticket)}`)).status).toBe(404);
  });

  it('a ready row whose file is gone is 404 EXPORT_EXPIRED and becomes Expired', async () => {
    const id = await insertRow({ withFile: false });
    const res = await ticketFor(id);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('EXPORT_EXPIRED');
    const [row] = await ctx.sql`select "Status" from "GpsExports" where "Id" = ${id}`;
    expect(row.Status).toBe(5);
  });
});

describe('queue trouble', () => {
  it('logs a non-Error enqueue failure as unknown and keeps the export Queued', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    queueAdd.mockRejectedValueOnce('queue temporarily unavailable');
    try {
      const response = await post(operator, body([deviceIds[0]]));
      expect(response.status).toBe(201);
      expect(warn).toHaveBeenCalledWith(`Failed to enqueue GPS export ${response.body.id}: unknown error`);
    } finally {
      warn.mockRestore();
    }
  });

  it('without a queue (REDIS_URL missing) the export is still created and stays Queued', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const service = new GpsExportService(ctx.app.get<DrizzleDB>(DRIZZLE), null, ctx.app.get(PermissionCheckService));
    try {
      const view = await service.request({ id: operatorId } as AuthUser, body([deviceIds[0]]));
      expect(view).toMatchObject({ status: 1, rowCount: null, deviceCount: 1 });
      expect(warn).toHaveBeenCalledWith(`Failed to enqueue GPS export ${view.id}: queue not configured because REDIS_URL is missing`);
    } finally {
      warn.mockRestore();
    }
    expect(queueAdd).not.toHaveBeenCalled();
  });
});

describe('ready export view and download edge cases', () => {
  it('GET :id of a Ready export shows the row count and file size as strings', async () => {
    const id = await insertRow();
    await ctx.sql`update "GpsExports" set "RowCount" = 12345 where "Id" = ${id}`;
    const res = await ctx.http.get(`/api/tracking/exports/${id}`).set('Authorization', operator);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, status: 3, rowCount: '12345', fileSizeBytes: String(FILE.length) });
  });

  it('a download without a ticket is 400 and a ticket over 2048 characters is 404', async () => {
    expect((await ctx.http.get('/api/tracking/exports/download')).status).toBe(400);
    const long = await ctx.http.get(`/api/tracking/exports/download?ticket=${'a'.repeat(2049)}`);
    expect(long.status).toBe(404);
    expect(long.body.code).toBe('EXPORT_NOT_FOUND');
  });

  it('a ticket whose export row is gone is 404 EXPORT_NOT_FOUND', async () => {
    const id = await insertRow();
    const t = await ticketFor(id);
    await ctx.sql`delete from "GpsExports" where "Id" = ${id}`;
    const res = await ctx.http.get(t.body.url);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('EXPORT_NOT_FOUND');
  });
});
