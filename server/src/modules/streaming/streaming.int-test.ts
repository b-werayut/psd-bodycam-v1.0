import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../../common/auth/auth-user';
import { hashPassword } from '../../common/auth/password';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { cleanupBooking, ingestJob } from '../../test/booking-fixtures';
import { bearerFor, bootHttpContext, createTestUsers, dropTestUsers, recordingGateway, withGrants, type HttpContext } from '../../test/int-helpers';
import { mobileSignIn, phoneBearerFor, testDevice } from '../../test/mobile-session';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { LiveStreamProvider } from './live-stream.provider';
import { StreamingService } from './streaming.service';

const PREFIX = 't_stream_';
const CODE = 'TEST-LIVE-WALL';
const PASSWORD = 'Test@12345';
const BOOKING = 'TSTR-';
const OTHER_CODE = 'TSTR-CAM-2';
const LEADER_REF = 'TSTR-EMP-L';
const CHECK_IN = '2097-05-10T02:00:00Z';
let ctx: HttpContext;
let owner: string;
let other: string;
let leader: string;
let admin: string;
let provider: LiveStreamProvider;
let originalSettings: { key: string; value: string | null }[];
const start = (auth = owner) => ctx.http.post('/api/streams/live').set('Authorization', auth).send({ deviceCode: CODE });
const mediaRefs = (playlist: string) => [...playlist.matchAll(/^segment\?s=\S+|(?<=URI=")segment\?s=[^"]+/gm)].map(([ref]) => ref);
const mediaPath = (playbackUrl: string, ref: string) => {
  const url = new URL(ref, `http://gateway.test${playbackUrl}`);
  return url.pathname + url.search;
};
const setting = async (key: string, value: string) => {
  await ctx.sql`update "Settings" set "SettingValue" = ${value} where "SettingKey" = ${key}`;
  ctx.app.get(SettingsService).invalidate(key);
};

beforeAll(async () => {
  vi.stubEnv('STREAM_ALLOWED_HOSTS', 'media.test');
  ctx = await bootHttpContext();
  originalSettings = await ctx.sql`select "SettingKey" as key, "SettingValue" as value from "Settings" where "Category" = 'streaming'`;
  await ctx.sql`delete from "StreamingSessions" where "DeviceId" in (select "Id" from "Devices" where "DeviceCode" = ${CODE})`;
  await ctx.sql`delete from "Devices" where "DeviceCode" = ${CODE}`;
  await ctx.sql`insert into "Devices" ("DeviceCode", "VendorDeviceId", "Name", "Kind") values (${CODE}, 'vendor-test-live', 'Test live camera', 1)`;
  await createTestUsers(ctx.sql, [
    { username: `${PREFIX}owner`, role: 'OPERATOR' },
    { username: `${PREFIX}other`, role: 'OPERATOR' },
    { username: `${PREFIX}leader`, role: 'TEAM_LEADER' },
    { username: `${PREFIX}admin`, role: 'ADMIN' },
  ], await hashPassword(PASSWORD));
  owner = await bearerFor(ctx.http, `${PREFIX}owner`, PASSWORD);
  other = await bearerFor(ctx.http, `${PREFIX}other`, PASSWORD);
  leader = await phoneBearerFor(ctx.http, `${PREFIX}leader`, PASSWORD);
  admin = await bearerFor(ctx.http, `${PREFIX}admin`, PASSWORD);
  provider = ctx.app.get(LiveStreamProvider);
  await ctx.sql`update "Users" set "BookingEmployeeRef" = ${LEADER_REF} where "Username" = ${`${PREFIX}leader`}`;
  await cleanupBooking(ctx.sql, BOOKING);
  await ctx.sql`delete from "Devices" where "DeviceCode" = ${OTHER_CODE}`;
  await ctx.sql`insert into "Devices" ("DeviceCode", "VendorDeviceId", "Name", "Kind") values (${OTHER_CODE}, ${OTHER_CODE}, 'Other team camera', 1)`;
});

beforeEach(async () => {
  await cleanupBooking(ctx.sql, BOOKING);
  await ctx.sql`delete from "StreamingSessions" where "DeviceId" in (select "Id" from "Devices" where "DeviceCode" in (${CODE}, ${OTHER_CODE}))`;
  await ctx.sql`update "Devices" set "StreamingEnabled" = true, "Status" = 1, "VendorMissingSince" = null where "DeviceCode" = ${CODE}`;
  await setting('streaming.enabled', 'true');
  await setting('streaming.max-concurrent-per-user', '3');
  vi.spyOn(provider, 'requestLive').mockResolvedValue({ vendorUrl: 'https://media.test/live/index.m3u8', vendorSessionId: 'vendor-test-live$1$0$0' });
  vi.spyOn(provider, 'fetchMedia').mockImplementation(async (url) => ({
    url, status: 200, contentRange: null,
    contentType: url.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t',
    body: url.endsWith('.m3u8') ? Buffer.from('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\n#EXTINF:4,\nseg.ts\n') : Buffer.from([0, 1, 255]),
  }));
});
afterEach(() => { vi.restoreAllMocks(); });
afterAll(async () => {
  if (ctx) {
    await cleanupBooking(ctx.sql, BOOKING);
    await ctx.sql`delete from "StreamingSessions" where "DeviceId" in (select "Id" from "Devices" where "DeviceCode" in (${CODE}, ${OTHER_CODE}))`;
    await ctx.sql`delete from "Devices" where "DeviceCode" in (${CODE}, ${OTHER_CODE})`;
    for (const row of originalSettings ?? []) await setting(row.key, row.value ?? '');
    await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
    await ctx.close();
  }
  vi.unstubAllEnvs();
});

describe('live wall HTTP sessions', () => {
  it('requires auth and wall permission, validates the body before contacting DSS', async () => {
    expect((await ctx.http.post('/api/streams/live').send({ deviceCode: CODE })).status).toBe(401);
    expect((await start(leader)).body.code).toBe('DEVICE_NOT_FOUND');
    expect((await ctx.http.post('/api/streams/live').set('Authorization', owner).send({ deviceCode: CODE, channel: 2 })).status).toBe(400);
    expect(provider.requestLive).not.toHaveBeenCalled();
  });
  it('opens a real provider ticket and proxies playlists, encryption keys and binary segments', async () => {
    const opened = await start();
    expect(opened.status).toBe(200);
    expect(opened.body).toMatchObject({ protocol: 1, channel: 1, device: { deviceCode: CODE } });
    expect(opened.body.playbackUrl).not.toContain('media.test');
    const playlist = await ctx.http.get(opened.body.playbackUrl);
    expect(playlist.status).toBe(200);
    expect(playlist.text).toContain('#EXTM3U');
    expect(playlist.text).not.toContain('media.test');
    expect(playlist.text).not.toContain('/api/');
    const refs = mediaRefs(playlist.text);
    expect(refs).toHaveLength(2);
    const behindPrefix = new URL(refs[1], `http://gateway.test/psd-bwc${opened.body.playbackUrl}`);
    expect(behindPrefix.pathname).toBe(`/psd-bwc/api/streams/${opened.body.sessionToken}/segment`);
    const segment = await ctx.http.get(mediaPath(opened.body.playbackUrl, refs[1]));
    expect(segment.status).toBe(200);
    expect(segment.body).toEqual(Buffer.from([0, 1, 255]));
    expect((await ctx.http.get(mediaPath(opened.body.playbackUrl, refs[0]))).status).toBe(200);
    expect((await ctx.http.get('/api/streams/sessions').set('Authorization', owner)).body.data).toHaveLength(1);
  });
  it('a role with streaming:view-live but without streaming:live-wall can start, list and stop a live view', async () => {
    const grant = `select rp."RoleId" as role, rp."PermissionId" as perm from "RolePermissions" rp join "Permissions" p on p."Id" = rp."PermissionId" join "Roles" r on r."Id" = rp."RoleId" where r."Code" = 'OPERATOR' and p."Code" = 'streaming:live-wall'`;
    const [row] = await ctx.sql.unsafe(grant);
    expect(row).toBeTruthy();
    await ctx.sql`delete from "RolePermissions" where "RoleId" = ${row.role} and "PermissionId" = ${row.perm}`;
    try {
      const noWall = await bearerFor(ctx.http, `${PREFIX}owner`, PASSWORD);
      const res = await ctx.http.post('/api/streams/live').set('Authorization', noWall).send({ deviceCode: CODE });
      expect(res.status).toBe(200);
      expect((await ctx.http.get('/api/streams/sessions').set('Authorization', noWall)).status).toBe(200);
      expect((await ctx.http.post(`/api/streams/${res.body.sessionToken}/stop`).set('Authorization', noWall)).status).toBe(200);
    } finally {
      await ctx.sql`insert into "RolePermissions" ("RoleId", "PermissionId") values (${row.role}, ${row.perm}) on conflict do nothing`;
    }
  });
  it('stops only the owner session, idempotently, and revokes its media URL', async () => {
    const { body: session } = await start();
    const path = `/api/streams/${session.sessionToken}/stop`;
    expect((await ctx.http.post(path).set('Authorization', other)).status).toBe(404);
    expect((await ctx.http.post(path).set('Authorization', owner)).status).toBe(200);
    expect((await ctx.http.post(path).set('Authorization', owner)).status).toBe(200);
    expect((await ctx.http.get(session.playbackUrl)).status).toBe(404);
  });
  it('enforces the quota atomically for simultaneous requests and releases failed reservations', async () => {
    const responses = await Promise.all(Array.from({ length: 4 }, () => start()));
    expect(responses.map((r) => r.status).sort()).toEqual([200, 200, 200, 429]);
    expect(provider.requestLive).toHaveBeenCalledTimes(3);
    for (const response of responses.filter((r) => r.status === 200)) await ctx.http.post(`/api/streams/${response.body.sessionToken}/stop`).set('Authorization', owner);
    vi.mocked(provider.requestLive).mockRejectedValueOnce(new Error('vendor unavailable'));
    expect((await start()).status).toBe(502);
    expect((await start()).status).toBe(200);
  });
  it('rejects tampering and cross-session URL reuse', async () => {
    const a = (await start()).body;
    const b = (await start()).body;
    expect((await ctx.http.get(a.playbackUrl.replace(a.sessionToken, b.sessionToken))).status).toBe(404);
    expect((await ctx.http.get(`${a.playbackUrl.slice(0, -3)}AAA`)).status).toBe(404);
  });
  it('ends idle streams and frees the quota', async () => {
    const session = (await start()).body;
    await ctx.sql`update "StreamingSessions" set "LastAccessAt" = now() - interval '10 minutes' where "SessionToken" = ${session.sessionToken}`;
    expect((await ctx.http.get(session.playbackUrl)).status).toBe(404);
    const [row] = await ctx.sql`select "Status", "EndReason" from "StreamingSessions" where "SessionToken" = ${session.sessionToken}`;
    expect(row).toMatchObject({ Status: 3, EndReason: 2 });
  });
  it('measures idleness from the start, then the request time, when a row has no last access', async () => {
    const fromStart = (await start()).body;
    await ctx.sql`update "StreamingSessions" set "LastAccessAt" = null, "StartedAt" = now() - interval '10 minutes' where "SessionToken" = ${fromStart.sessionToken}`;
    expect((await ctx.http.get(fromStart.playbackUrl)).status).toBe(404);
    const fromRequest = (await start()).body;
    await ctx.sql`
      update "StreamingSessions" set "LastAccessAt" = null, "StartedAt" = null, "RequestedAt" = now() - interval '10 minutes'
      where "SessionToken" = ${fromRequest.sessionToken}`;
    expect((await ctx.http.get(fromRequest.playbackUrl)).status).toBe(404);
    const ended = await ctx.sql`
      select "Status", "EndReason" from "StreamingSessions"
      where "SessionToken" in (${fromStart.sessionToken}, ${fromRequest.sessionToken})`;
    expect(ended).toEqual([{ Status: 3, EndReason: 2 }, { Status: 3, EndReason: 2 }]);
  });
  it('refuses a malformed token, a missing seal and an oversized seal before looking anything up', async () => {
    const session = (await start()).body;
    const sealed = new URL(session.playbackUrl, 'http://x').searchParams.get('s') as string;
    expect((await ctx.http.get(`/api/streams/short/playlist.m3u8?s=${sealed}`)).status).toBe(404);
    expect((await ctx.http.get(`/api/streams/${session.sessionToken}/playlist.m3u8`)).status).toBe(404);
    expect((await ctx.http.get(`/api/streams/${session.sessionToken}/playlist.m3u8?s=${'A'.repeat(8193)}`)).status).toBe(404);
    expect(provider.fetchMedia).not.toHaveBeenCalled();
    expect((await ctx.http.get(session.playbackUrl)).status).toBe(200);
  });
  it('passes a partial segment through with its status and Content-Range', async () => {
    const opened = (await start()).body;
    const playlist = await ctx.http.get(opened.playbackUrl);
    const refs = mediaRefs(playlist.text);
    vi.mocked(provider.fetchMedia).mockImplementationOnce(async (url, range) => ({
      url, status: 206, contentRange: `bytes 0-2/10 (${range})`, contentType: 'video/mp2t', body: Buffer.from([0, 1, 2]),
    }));
    const partial = await ctx.http.get(mediaPath(opened.playbackUrl, refs[1])).set('Range', 'bytes=0-2');
    expect(partial.status).toBe(206);
    expect(partial.headers['content-range']).toBe('bytes 0-2/10 (bytes=0-2)');
    expect(partial.body).toEqual(Buffer.from([0, 1, 2]));
  });
  it('refuses live of a missing camera without org:manage', async () => {
    await ctx.sql`update "Devices" set "VendorMissingSince" = now() where "DeviceCode" = ${CODE}`;
    const hidden = await start();
    expect(hidden.status).toBe(404);
    expect(hidden.body.code).toBe('DEVICE_NOT_FOUND');
    expect((await start(admin)).status).toBe(200);
  });
  it('ends an open live session when its camera goes missing', async () => {
    const mine = (await start()).body;
    const admins = (await start(admin)).body;
    await ctx.sql`update "Devices" set "VendorMissingSince" = now() where "DeviceCode" = ${CODE}`;
    const cut = await ctx.http.get(mine.playbackUrl);
    expect(cut.status).toBe(404);
    expect(cut.body.code).toBe('STREAM_NOT_FOUND');
    const [row] = await ctx.sql`select "Status", "EndReason" from "StreamingSessions" where "SessionToken" = ${mine.sessionToken}`;
    expect(row).toEqual({ Status: 3, EndReason: 4 });
    expect((await ctx.http.get(admins.playbackUrl)).status).toBe(200);
  });
  it('checks current device and account policy on every media request', async () => {
    const session = (await start()).body;
    await ctx.sql`update "Devices" set "StreamingEnabled" = false where "DeviceCode" = ${CODE}`;
    expect((await ctx.http.get(session.playbackUrl)).status).toBe(404);
    expect((await start()).status).toBe(403);
    await ctx.sql`update "Devices" set "StreamingEnabled" = true where "DeviceCode" = ${CODE}`;
    const next = (await start()).body;
    await ctx.sql`update "Users" set "Status" = 2 where "Username" = ${`${PREFIX}owner`}`;
    try { expect((await ctx.http.get(next.playbackUrl)).status).toBe(404); }
    finally { await ctx.sql`update "Users" set "Status" = 1 where "Username" = ${`${PREFIX}owner`}`; }
  });
  it('keeps a gateway failure separate from a successful start and normalizes TS segment types', async () => {
    const gateway = ctx.app.get(RealtimeGateway);
    vi.spyOn(gateway, 'bus', 'get').mockImplementation(() => { throw new Error('realtime disconnected'); });
    const opened = await start();
    expect(opened.status).toBe(200);
    const playlist = await ctx.http.get(opened.body.playbackUrl);
    expect(playlist.status).toBe(200);
    const refs = mediaRefs(playlist.text);
    expect(refs).toHaveLength(2);
    vi.mocked(provider.fetchMedia).mockImplementation(async (url) => ({
      url, status: 200, contentRange: null, contentType: 'application/octet-stream', body: Buffer.from([0, 1, 255]),
    }));
    expect((await ctx.http.get(mediaPath(opened.body.playbackUrl, refs[1]))).headers['content-type']).toBe('video/mp2t');
    expect((await ctx.http.get(mediaPath(opened.body.playbackUrl, refs[0]))).headers['content-type']).toBe('application/octet-stream');
  });

  it('returns a temporary media error when DSS fails, without ending the live session', async () => {
    const opened = await start();
    expect(opened.status).toBe(200);
    vi.mocked(provider.fetchMedia).mockRejectedValueOnce(new Error('upstream failure'));
    const unavailable = await ctx.http.get(opened.body.playbackUrl);
    expect([unavailable.status, unavailable.body.code]).toEqual([502, 'STREAM_MEDIA_FAILED']);
    expect((await ctx.http.get(opened.body.playbackUrl)).status).toBe(200);
  });

  it('does not return media that finishes downloading after the session was stopped', async () => {
    const opened = await start();
    expect(opened.status).toBe(200);
    vi.mocked(provider.fetchMedia).mockImplementationOnce(async (url) => {
      const stopped = await ctx.http.post(`/api/streams/${opened.body.sessionToken}/stop`).set('Authorization', owner);
      expect(stopped.status).toBe(200);
      return { url, status: 200, contentRange: null, contentType: 'video/mp2t', body: Buffer.from([1]) };
    });
    const response = await ctx.http.get(opened.body.playbackUrl);
    expect([response.status, response.body.code]).toEqual([404, 'STREAM_NOT_FOUND']);
  });

  it('preserves a stop while DSS is opening the live session', async () => {
    vi.mocked(provider.requestLive).mockImplementationOnce(async () => {
      const [reserved] = await ctx.sql`select "SessionToken" from "StreamingSessions" where "Status" = 1`;
      const stopped = await ctx.http.post(`/api/streams/${reserved.SessionToken}/stop`).set('Authorization', owner);
      expect(stopped.status).toBe(200);
      return { vendorUrl: 'https://media.test/live/index.m3u8', vendorSessionId: 'late-fixture' };
    });
    const response = await start();
    expect([response.status, response.body.code]).toEqual([404, 'STREAM_NOT_FOUND']);
    const [row] = await ctx.sql`
      select "Status", "EndReason", "DurationSeconds", "VendorSessionId"
      from "StreamingSessions" where "DeviceId" = (select "Id" from "Devices" where "DeviceCode" = ${CODE})`;
    expect(row).toEqual({ Status: 3, EndReason: 1, DurationSeconds: 0, VendorSessionId: null });
  });

  it('blocks disabled live streaming and unknown cameras before asking DSS for a ticket', async () => {
    await setting('streaming.enabled', 'false');
    const disabled = await start();
    expect([disabled.status, disabled.body.code]).toEqual([403, 'STREAMING_DISABLED']);
    await setting('streaming.enabled', 'true');
    const missing = await ctx.http.post('/api/streams/live').set('Authorization', owner).send({ deviceCode: 'NONEXISTENT' });
    expect([missing.status, missing.body.code]).toEqual([404, 'DEVICE_NOT_FOUND']);
    expect(provider.requestLive).not.toHaveBeenCalled();
  });

  it('expires idle sessions when listing streams and returns a free quota', async () => {
    const opened = await start();
    expect(opened.status).toBe(200);
    await ctx.sql`update "StreamingSessions" set "LastAccessAt" = now() - interval '1 day' where "SessionToken" = ${opened.body.sessionToken}`;
    const response = await ctx.http.get('/api/streams/sessions').set('Authorization', owner);
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([]);
    const [expired] = await ctx.sql`select "EndReason" from "StreamingSessions" where "SessionToken" = ${opened.body.sessionToken}`;
    expect(expired.EndReason).toBe(2);
  });

  it('records each start and stop in the audit log', async () => {
    const session = (await start()).body;
    await ctx.http.post(`/api/streams/${session.sessionToken}/stop`).set('Authorization', owner);
    const rows = await ctx.sql`select "Action" from "AuditLogs" where "ActorUsername" = ${`${PREFIX}owner`} and "Action" in ('START_LIVE_STREAM', 'STOP_LIVE_STREAM')`;
    expect(rows.map((r) => r.Action)).toEqual(expect.arrayContaining(['START_LIVE_STREAM', 'STOP_LIVE_STREAM']));
  });
});

describe('live views of a web account whose sessions are cut', () => {
  const name = `${PREFIX}cut`;
  const NEW_PASSWORD = 'Changed@12345';
  let userId: bigint;

  const watch = async (auth: string) => {
    const r = await start(auth);
    expect(r.status).toBe(200);
    expect((await ctx.http.get(r.body.playbackUrl)).status).toBe(200);
    return r.body as { sessionToken: string; playbackUrl: string };
  };
  const rowOf = async (sessionToken: string) =>
    (await ctx.sql`select "Status", "EndReason", "EndedAt" is not null as ended from "StreamingSessions" where "SessionToken" = ${sessionToken}`)[0];
  const expectEnded = async (view: { sessionToken: string; playbackUrl: string }) => {
    expect(await rowOf(view.sessionToken)).toEqual({ Status: 3, EndReason: 5, ended: true });
    expect((await ctx.http.get(view.playbackUrl)).status).toBe(404);
  };

  beforeEach(async () => {
    const users = await createTestUsers(
      ctx.sql,
      [{ username: name, role: 'OPERATOR', azureObjectId: 'f0200000-0000-4000-8000-000000000001' }],
      await hashPassword(PASSWORD),
    );
    userId = users.get(name)!;
  });

  it('end when the password is changed, so the next sign-in has the whole quota again', async () => {
    const bearer = await bearerFor(ctx.http, name, PASSWORD);
    const views = [await watch(bearer), await watch(bearer), await watch(bearer)];
    const neighbour = await watch(owner);

    const changed = await ctx.http
      .post('/api/auth/change-password')
      .set('Authorization', bearer)
      .send({ oldPassword: PASSWORD, newPassword: NEW_PASSWORD });

    expect(changed.status).toBe(204);
    for (const view of views) await expectEnded(view);
    expect((await ctx.http.get(neighbour.playbackUrl)).status).toBe(200);
    expect((await start(await bearerFor(ctx.http, name, NEW_PASSWORD))).status).toBe(200);
  });

  it('end when the password is set with a setup code', async () => {
    const view = await watch(await bearerFor(ctx.http, name, PASSWORD));
    const issued = await ctx.http.post(`/api/users/${userId}/setup-code`).set('Authorization', admin);

    const set = await ctx.http
      .post('/api/auth/setup-password')
      .send({ username: name, setupCode: issued.body.setupCode, newPassword: NEW_PASSWORD });

    expect(set.status).toBe(204);
    await expectEnded(view);
  });

  it('end when the account is suspended, without waiting for the next media request', async () => {
    const view = await watch(await bearerFor(ctx.http, name, PASSWORD));

    expect((await ctx.http.patch(`/api/users/${userId}/access`).set('Authorization', admin).send({ enabled: false })).status).toBe(200);

    await expectEnded(view);
  });

  it('end when Microsoft sign-in is turned off, and the open player is told', async () => {
    const view = await watch(await bearerFor(ctx.http, name, PASSWORD));
    const recorder = recordingGateway();
    vi.spyOn(ctx.app.get(RealtimeGateway), 'bus', 'get').mockReturnValue(recorder.gateway.bus as RealtimeGateway['bus']);

    expect((await ctx.http.patch(`/api/users/${userId}`).set('Authorization', admin).send({ ssoEnabled: false })).status).toBe(200);

    await expectEnded(view);
    expect(recorder.emits).toContainEqual([
      `user:${userId}`,
      'stream:status',
      { sessionToken: view.sessionToken, deviceId: expect.any(String), status: 3, endReason: 5 },
    ]);
  });

  it('keep playing in one browser when the person signs out in another', async () => {
    const here = await watch(await bearerFor(ctx.http, name, PASSWORD));
    const elsewhere = await ctx.http.post('/api/auth/login').send({ username: name, password: PASSWORD });
    const cookie = ([] as string[]).concat(elsewhere.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');

    expect((await ctx.http.post('/api/auth/logout').set('Cookie', cookie)).status).toBe(204);

    expect((await ctx.http.get(here.playbackUrl)).status).toBe(200);
  });
});

describe('team leader live', () => {
  const ingest = (job: Parameters<typeof ingestJob>[3]) =>
    ingestJob(ctx.sql, ctx.app.get<DrizzleDB>(DRIZZLE), BOOKING, job, new Date('2097-05-10T03:00:00Z'));
  const openTeamJob = (jobId: string, deviceRefs: string[]) =>
    ingest({ jobId, status: 'IN_PROGRESS', teamRef: 'TSTR-TEAM-A', leaderRef: LEADER_REF, checkInAt: CHECK_IN, deviceRefs });

  it('team leader starts live on a team camera', async () => {
    await openTeamJob('TSTR-J1', [CODE]);
    const r = await start(leader);
    expect(r.status).toBe(200);
    expect(r.body.device.deviceCode).toBe(CODE);
  });

  it('live outside scope is 404', async () => {
    const outside = await start(leader);
    expect([outside.status, outside.body.code]).toEqual([404, 'DEVICE_NOT_FOUND']);

    await ingest({ jobId: 'TSTR-J2', leaderRef: LEADER_REF, deviceRefs: [OTHER_CODE] });
    await ingest({
      jobId: 'TSTR-J3',
      status: 'IN_PROGRESS',
      teamRef: 'TSTR-TEAM-B',
      leaderRef: 'TSTR-EMP-OTHER',
      checkInAt: CHECK_IN,
      deviceRefs: [OTHER_CODE],
    });
    const taken = await ctx.http.post('/api/streams/live').set('Authorization', leader).send({ deviceCode: OTHER_CODE });
    expect([taken.status, taken.body.code]).toEqual([404, 'DEVICE_NOT_FOUND']);
    expect(provider.requestLive).not.toHaveBeenCalled();
  });

  it('media stops after scope loss', async () => {
    const workOrderId = await openTeamJob('TSTR-J4', [CODE]);
    const opened = await start(leader);
    expect(opened.status).toBe(200);
    expect((await ctx.http.get(opened.body.playbackUrl)).status).toBe(200);

    await ctx.sql`update "WorkOrders" set "Status" = 2, "ClosedAt" = now() where "Id" = ${workOrderId}`;
    expect((await ctx.http.get(opened.body.playbackUrl)).status).toBe(200);

    const later = Date.now() + 16_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    const r = await ctx.http.get(opened.body.playbackUrl);
    expect([r.status, r.body.code]).toEqual([404, 'STREAM_NOT_FOUND']);
    const [row] = await ctx.sql`select "Status", "EndReason" from "StreamingSessions" where "SessionToken" = ${opened.body.sessionToken}`;
    expect(row).toEqual({ Status: 3, EndReason: 4 });
  });

  it('team leader still cannot use playback or recordings', async () => {
    await openTeamJob('TSTR-J5', [CODE]);
    const [device] = await ctx.sql`select "Id" from "Devices" where "DeviceCode" = ${CODE}`;
    const playback = await ctx.http
      .post('/api/streams/playback')
      .set('Authorization', leader)
      .send({ deviceCode: CODE, startAt: '2097-05-10T02:00:00Z', endAt: '2097-05-10T02:10:00Z' });
    expect(playback.status).toBe(403);
    const recordings = await ctx.http
      .get(`/api/streams/recordings?deviceId=${device.Id}&from=2097-05-10T00:00:00Z&to=2097-05-10T02:00:00Z`)
      .set('Authorization', leader);
    expect(recordings.status).toBe(403);
  });

  describe('live views opened from a phone', () => {
    const leaderName = `${PREFIX}leader`;
    let leaderId: bigint;
    const phone = async (deviceName: string) => {
      const device = testDevice({ deviceName });
      const r = await mobileSignIn(ctx.http, leaderName, PASSWORD, device);
      if (r.status !== 200) throw new Error(`mobile login failed: ${r.status} ${JSON.stringify(r.body)}`);
      return { bearer: `Bearer ${r.body.accessToken as string}`, deviceId: r.body.device.id as string, device };
    };
    const startWith = async (auth: string) => {
      const r = await ctx.http.post('/api/streams/live').set('Authorization', auth).send({ deviceCode: CODE });
      expect(r.status).toBe(200);
      return r.body as { sessionToken: string; playbackUrl: string };
    };
    const rowOf = async (sessionToken: string) =>
      (await ctx.sql`select "Status", "EndReason", "UserDeviceId" from "StreamingSessions" where "SessionToken" = ${sessionToken}`)[0];

    beforeEach(async () => {
      leaderId = (await ctx.sql`select "Id" from "Users" where "Username" = ${leaderName}`)[0].Id as bigint;
      await ctx.sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)}, "PinHash" = null, "PinSetAt" = null where "Id" = ${leaderId}`;
      await ctx.sql`delete from "RefreshTokens" where "UserId" = ${leaderId} and "UserDeviceId" is not null`;
      await ctx.sql`delete from "StreamingSessions" where "UserId" = ${leaderId}`;
      await ctx.sql`delete from "UserDevices" where "UserId" = ${leaderId}`;
      await openTeamJob('TSTR-J6', [CODE]);
    });

    it('records the phone a live view was opened from, and nothing for a web live view', async () => {
      const a = await phone('Phone A');
      const fromPhone = await startWith(a.bearer);
      const fromWeb = await startWith(owner);
      expect(String((await rowOf(fromPhone.sessionToken)).UserDeviceId)).toBe(a.deviceId);
      expect((await rowOf(fromWeb.sessionToken)).UserDeviceId).toBeNull();
    });

    it('revoking one phone ends its live view at the next media request and leaves the other phone playing', async () => {
      const a = await phone('Phone A');
      const b = await phone('Phone B');
      const viewA = await startWith(a.bearer);
      const viewB = await startWith(b.bearer);
      expect((await ctx.http.get(viewA.playbackUrl)).status).toBe(200);

      expect((await ctx.http.delete(`/api/auth/devices/${a.deviceId}`).set('Authorization', b.bearer)).status).toBe(200);
      const r = await ctx.http.get(viewA.playbackUrl);
      expect([r.status, r.body.code]).toEqual([404, 'STREAM_NOT_FOUND']);
      expect(await rowOf(viewA.sessionToken)).toMatchObject({ Status: 3, EndReason: 4 });
      expect((await ctx.http.get(viewB.playbackUrl)).status).toBe(200);
    });

    it('reset-access ends the live views of every phone of the account', async () => {
      const a = await phone('Phone A');
      const b = await phone('Phone B');
      const views = [await startWith(a.bearer), await startWith(b.bearer)];

      expect((await ctx.http.post(`/api/users/${leaderId}/reset-access`).set('Authorization', admin)).status).toBe(200);
      for (const view of views) expect((await ctx.http.get(view.playbackUrl)).status).toBe(404);
    });

    it('does not restore an old live view when its phone is unlocked by rebinding', async () => {
      const a = await phone('Phone A');
      const b = await phone('Phone B');
      const viewA = await startWith(a.bearer);
      const viewB = await startWith(b.bearer);
      for (let i = 0; i < 5; i++) {
        const { body } = await ctx.http.post('/api/auth/pin/challenge').send({ deviceId: a.deviceId });
        const r = await ctx.http.post('/api/auth/pin/login').send({ deviceId: a.deviceId, challenge: body.challenge, signature: a.device.key.sign(body.challenge), pin: '999999' });
        expect(r.status).toBe(i === 4 ? 423 : 401);
      }
      const rebound = await mobileSignIn(ctx.http, leaderName, PASSWORD, a.device);
      expect(rebound.status).toBe(200);
      expect((await ctx.http.get(viewA.playbackUrl)).status).toBe(404);
      expect(await rowOf(viewA.sessionToken)).toMatchObject({ Status: 3, EndReason: 4 });
      expect((await ctx.http.get(viewB.playbackUrl)).status).toBe(200);
    });
  });
});

describe('an account that lost its access after the guard let the request in', () => {
  const startAt = new Date(Date.now() - 7_200_000).toISOString();
  const endAt = new Date(Date.now() - 3_600_000).toISOString();

  it.each<[string, (service: StreamingService, user: AuthUser) => Promise<unknown>]>([
    ['live', (service, user) => service.startLive(user, CODE)],
    ['recording search', (service, user) => service.searchRecordings(user, { deviceId: '1', from: startAt, to: endAt })],
    ['playback', (service, user) => service.startPlayback(user, { deviceCode: CODE, startAt, endAt })],
  ])('%s is refused by the service itself', async (_name, run) => {
    const [user] = await ctx.sql`select "Id" as id from "Users" where "Username" = ${`${PREFIX}other`}`;
    await withGrants(ctx.sql, 'OPERATOR', ['devices:read'], () =>
      expect(run(ctx.app.get(StreamingService), { id: user.id } as AuthUser)).rejects.toMatchObject({ code: 'FORBIDDEN' }));
  });
});
