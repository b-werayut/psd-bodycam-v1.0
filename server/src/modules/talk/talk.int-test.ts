import { Logger } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuditWriterService } from '../../common/audit/audit-writer.service';
import type { AuthUser } from '../../common/auth/auth-user';
import type { BroadcastTarget } from '../../common/realtime-bus/realtime-bus.types';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { eventually } from '../../test/int-helpers';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { userRoom } from '../realtime/realtime-rooms';
import { TALK_PROVIDER, TalkProviderError, type TalkProvider } from './provider/talk-provider.interface';
import { TALK_CLOSE_CODE, TALK_END_REASON, TALK_MESSAGE, TALK_STATUS, talkBusyMessage } from './talk-constants';
import { bootTalkKit, type TalkKit } from '../../test/talk-kit';
import { hashTalkTicket } from './talk-ticket';
import { TalkService } from './talk.service';

const PREFIX = 't_talk_';
let kit: TalkKit;
let talk: TalkService;
let provider: TalkProvider;
let settings: SettingsService;
const sql = () => kit.ctx.sql;

beforeAll(async () => {
  kit = await bootTalkKit(PREFIX);
  talk = kit.ctx.app.get(TalkService);
  provider = kit.ctx.app.get<TalkProvider>(TALK_PROVIDER);
  settings = kit.ctx.app.get(SettingsService);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await sql()`update "Users" set "Status" = 1 where "Username" like ${`${PREFIX}%`}`;
  await setting('streaming.enabled', 'true');
  await kit.cleanup();
});

afterAll(async () => {
  await kit?.close();
});

async function setting(key: string, value: string): Promise<void> {
  await sql()`update "Settings" set "SettingValue" = ${value} where "SettingKey" = ${key}`;
  settings.invalidate(key);
}

const talkRow = async (id: bigint | string) => (await sql()`select * from "TalkSessions" where "Id" = ${BigInt(id)}`)[0];
const stopAudits = (id: bigint | string) => sql()`
  select "ActorUsername","Changes" from "AuditLogs"
  where "Action" = 'STOP_TALK' and "ResourceType" = 'TalkSessions' and "ResourceId" = ${BigInt(id)} order by "Id"`;

async function startFor(who: 'owner' | 'other') {
  const device = await kit.makeDevice();
  const liveToken = await kit.openLive(kit.auth[who], device.code);
  const res = await kit.startTalk(kit.auth[who], liveToken);
  expect(res.status).toBe(200);
  return { device, liveToken, body: res.body, id: BigInt(res.body.talkSessionId as string) };
}

describe('talk occupancy', () => {
  it('tells nothing to an account that may not talk', async () => {
    expect(await talk.occupancy({ id: kit.ids.viewer } as AuthUser)).toEqual([]);
  });

  const occupancy = (auth: string) => kit.ctx.http.get('/api/talk/occupancy').set('Authorization', auth);

  it('notifies live viewers without names and returns the current speaker only on their open cameras', async () => {
    const device = await kit.makeDevice();
    const mine = await kit.openLive(kit.auth.owner, device.code);
    await kit.openLive(kit.auth.other, device.code);
    const emit = vi.fn();
    const to = vi.fn((): BroadcastTarget => ({ emit, to }));
    vi.spyOn(kit.ctx.app.get(RealtimeGateway), 'bus', 'get').mockReturnValue({ to });
    const expected = { deviceCode: device.code, speakerName: `Test ${PREFIX}owner` };
    const start = provider.start.bind(provider);
    vi.spyOn(provider, 'start').mockImplementationOnce(async (input) => {
      expect((await occupancy(kit.auth.other)).body).toEqual([{ ...expected, connecting: true }]);
      expect(emit).toHaveBeenCalledTimes(2);
      return start(input);
    });
    const call = await kit.startTalk(kit.auth.owner, mine);
    expect(call.status).toBe(200);
    const snapshot = await occupancy(kit.auth.other);
    expect(snapshot.headers['cache-control']).toContain('no-store');
    expect(snapshot.body).toEqual([{ ...expected, connecting: false }]);
    expect((await occupancy(kit.auth.viewer)).status).toBe(403);
    expect((await occupancy(kit.auth.leader)).status).toBe(403);
    expect((await kit.stopTalk(kit.auth.owner, call.body.talkSessionId)).status).toBe(200);
    expect((await occupancy(kit.auth.other)).body).toEqual([]);
    expect(emit.mock.calls).toEqual(Array(6).fill(['talk:changed']));
    expect(to.mock.calls.flat().sort()).toEqual(
      [userRoom(String(kit.ids.owner)), userRoom(String(kit.ids.other))].flatMap((room) => [room, room, room]).sort(),
    );
  });

  it('handles late viewers, disabled streaming and revoked permissions without leaking a name', async () => {
    const { device } = await startFor('owner');
    expect((await occupancy(kit.auth.other)).body).toEqual([]);
    await kit.openLive(kit.auth.other, device.code);
    expect((await occupancy(kit.auth.other)).body).toHaveLength(1);
    await kit.revokeTalk('OPERATOR');
    expect((await occupancy(kit.auth.other)).body).toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    await kit.grantTalk('OPERATOR');
    await setting('streaming.enabled', 'false');
    expect((await occupancy(kit.auth.other)).body).toEqual([]);
  });

  it('allows starting and releasing a call even when realtime is missing or delivery fails', async () => {
    const device = await kit.makeDevice();
    const liveToken = await kit.openLive(kit.auth.owner, device.code);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue(undefined);
    vi.spyOn(kit.ctx.app.get(RealtimeGateway), 'bus', 'get')
      .mockReturnValueOnce(null)
      .mockReturnValue({ to: () => { throw new Error('push offline'); } });
    const call = await kit.startTalk(kit.auth.owner, liveToken);
    expect(call.status).toBe(200);
    expect((await occupancy(kit.auth.owner)).body).toHaveLength(1);
    expect((await kit.stopTalk(kit.auth.owner, call.body.talkSessionId)).status).toBe(200);
    expect((await occupancy(kit.auth.owner)).body).toEqual([]);
    const failures = warn.mock.calls.filter(([message]) => String(message).startsWith('Talk notification failed'));
    expect(failures).toHaveLength(2);
  });
});

describe('start', () => {
  it('does not contact DSS when the database cannot create a talk session', async () => {
    const device = await kit.makeDevice();
    const token = await kit.openLive(kit.auth.owner, device.code);
    const db = kit.ctx.app.get<DrizzleDB>(DRIZZLE);
    const start = vi.spyOn(provider, 'start');
    vi.spyOn(db, 'insert').mockImplementationOnce(() => { throw new Error('insert unavailable'); });

    const response = await kit.startTalk(kit.auth.owner, token);
    expect(response.status).toBe(500);
    expect(start).not.toHaveBeenCalled();
  });

  it('opens ACTIVE, binds the live session, stores only the SHA-256 of the ticket', async () => {
    const device = await kit.makeDevice();
    const liveToken = await kit.openLive(kit.auth.owner, device.code);
    const res = await kit.startTalk(kit.auth.owner, liveToken);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ uplinkSampleRate: 8000, downlinkSampleRate: 8000, frameMs: 40, maxSeconds: 600 });
    const ticket = new URL(`http://x${res.body.wsUrl}`).searchParams.get('ticket') as string;
    expect(res.body.wsUrl).toBe(`/api/talk/ws?ticket=${ticket}`);
    const [live] = await sql()`select "Id" from "StreamingSessions" where "SessionToken" = ${liveToken}`;
    const row = await talkRow(res.body.talkSessionId);
    expect(row).toMatchObject({
      Status: TALK_STATUS.ACTIVE,
      DeviceId: device.id,
      UserId: kit.ids.owner,
      StreamingSessionId: live.Id,
      TicketHash: hashTalkTicket(ticket),
      UplinkSampleRate: 8000,
      FrameMs: 40,
    });
    expect(row.VendorTalkId).toMatch(/^[0-9a-f]{32}$/);
    expect((row.TicketExpiresAt as Date).getTime() - (row.StartedAt as Date).getTime()).toBe(30_000);
  });

  it('maxSeconds comes from streaming.talk-max-seconds and goes to the provider', async () => {
    const device = await kit.makeDevice();
    const liveToken = await kit.openLive(kit.auth.owner, device.code);
    const [before] = await sql()`select "SettingValue" from "Settings" where "SettingKey" = 'streaming.talk-max-seconds'`;
    await setting('streaming.talk-max-seconds', '900');
    const start = vi.spyOn(provider, 'start');
    try {
      const res = await kit.startTalk(kit.auth.owner, liveToken);
      expect(res.body.maxSeconds).toBe(900);
      expect(start).toHaveBeenCalledWith({ vendorDeviceId: `VENDOR-${device.code}`, maxSeconds: 900 });
    } finally {
      await setting('streaming.talk-max-seconds', before.SettingValue as string);
    }
  });

  it('audits START_TALK without the live token and rejects a malformed token with 400', async () => {
    const device = await kit.makeDevice();
    const liveToken = await kit.openLive(kit.auth.owner, device.code);
    expect((await kit.startTalk(kit.auth.owner, liveToken)).status).toBe(200);
    const log = await eventually(async () => {
      const [row] = await sql()`
        select "Result","Changes" from "AuditLogs"
        where "Action" = 'START_TALK' and "ActorUsername" = ${`${PREFIX}owner`} order by "Id" desc limit 1`;
      return row;
    });
    expect(log.Result).toBe(1);
    expect(JSON.stringify(log.Changes)).not.toContain(liveToken);
    expect((await kit.startTalk(kit.auth.owner, 'short')).status).toBe(400);
  });

  it('role grant revoked in DB while the JWT still carries it -> 403 FORBIDDEN from the service', async () => {
    const device = await kit.makeDevice();
    const liveToken = await kit.openLive(kit.auth.owner, device.code);
    await kit.revokeTalk('OPERATOR');
    const res = await kit.startTalk(kit.auth.owner, liveToken);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('streaming.enabled = false -> 403 STREAMING_DISABLED', async () => {
    const device = await kit.makeDevice();
    const liveToken = await kit.openLive(kit.auth.owner, device.code);
    await setting('streaming.enabled', 'false');
    const res = await kit.startTalk(kit.auth.owner, liveToken);
    expect([res.status, res.body.code]).toEqual([403, 'STREAMING_DISABLED']);
  });

  it('someone else\'s live, a stopped live and a non-live session -> 404 TALK_LIVE_NOT_FOUND', async () => {
    const device = await kit.makeDevice();
    const liveToken = await kit.openLive(kit.auth.owner, device.code);
    const foreign = await kit.startTalk(kit.auth.other, liveToken);
    expect([foreign.status, foreign.body.code]).toEqual([404, 'TALK_LIVE_NOT_FOUND']);

    await kit.ctx.http.post(`/api/streams/${liveToken}/stop`).set('Authorization', kit.auth.owner);
    const stopped = await kit.startTalk(kit.auth.owner, liveToken);
    expect([stopped.status, stopped.body.code]).toEqual([404, 'TALK_LIVE_NOT_FOUND']);

    const playbackToken = 'P'.repeat(43);
    await sql()`
      insert into "StreamingSessions" ("DeviceId","UserId","SessionToken","SessionType","Status")
      values (${device.id}, ${kit.ids.owner}, ${playbackToken}, 2, 2)`;
    const playback = await kit.startTalk(kit.auth.owner, playbackToken);
    expect([playback.status, playback.body.code]).toEqual([404, 'TALK_LIVE_NOT_FOUND']);
  });

  it('refuses a call on a camera that went missing during live -> 404 TALK_LIVE_NOT_FOUND', async () => {
    const device = await kit.makeDevice();
    const liveToken = await kit.openLive(kit.auth.owner, device.code);
    await sql()`update "Devices" set "VendorMissingSince" = now() where "Id" = ${device.id}`;
    const res = await kit.startTalk(kit.auth.owner, liveToken);
    expect([res.status, res.body.code]).toEqual([404, 'TALK_LIVE_NOT_FOUND']);
  });

  it('device retired or streaming turned off after the live opened -> 403 DEVICE_STREAM_DISABLED', async () => {
    const a = await kit.makeDevice();
    const tokenA = await kit.openLive(kit.auth.owner, a.code);
    await sql()`update "Devices" set "Status" = 4 where "Id" = ${a.id}`;
    const retired = await kit.startTalk(kit.auth.owner, tokenA);
    expect([retired.status, retired.body.code]).toEqual([403, 'DEVICE_STREAM_DISABLED']);

    const b = await kit.makeDevice();
    const tokenB = await kit.openLive(kit.auth.owner, b.code);
    await sql()`update "Devices" set "StreamingEnabled" = false where "Id" = ${b.id}`;
    const off = await kit.startTalk(kit.auth.owner, tokenB);
    expect([off.status, off.body.code]).toEqual([403, 'DEVICE_STREAM_DISABLED']);
  });

  it('another user talking on the device -> 409 TALK_DEVICE_BUSY naming them', async () => {
    const device = await kit.makeDevice();
    const mine = await kit.openLive(kit.auth.owner, device.code);
    const theirs = await kit.openLive(kit.auth.other, device.code);
    expect((await kit.startTalk(kit.auth.owner, mine)).status).toBe(200);

    const res = await kit.startTalk(kit.auth.other, theirs);
    expect([res.status, res.body.code]).toEqual([409, 'TALK_DEVICE_BUSY']);
    expect(res.body.message).toBe(talkBusyMessage(`Test ${PREFIX}owner`));
  });

  it('own stale ACTIVE call on the same device is hung up first (provider.stop + STOP_TALK audit)', async () => {
    const device = await kit.makeDevice();
    const liveToken = await kit.openLive(kit.auth.owner, device.code);
    const first = await kit.startTalk(kit.auth.owner, liveToken);
    const firstId = BigInt(first.body.talkSessionId as string);
    const vendorTalkId = (await talkRow(firstId)).VendorTalkId as string;
    const stop = vi.spyOn(provider, 'stop');

    const second = await kit.startTalk(kit.auth.owner, liveToken);

    expect(second.status).toBe(200);
    expect(await talkRow(firstId)).toMatchObject({ Status: TALK_STATUS.ENDED, EndReason: TALK_END_REASON.USER_STOPPED });
    expect((await talkRow(second.body.talkSessionId)).Status).toBe(TALK_STATUS.ACTIVE);
    expect(stop).toHaveBeenCalledWith(vendorTalkId);
    const [log] = await stopAudits(firstId);
    expect(log.ActorUsername).toBe(`${PREFIX}owner`);
    expect(log.Changes).toMatchObject({
      endReason: TALK_END_REASON.USER_STOPPED,
      closeCode: TALK_CLOSE_CODE.STOPPED,
      closedBy: 'system',
    });
  });

  it('own REQUESTED call (still connecting) is not stolen -> 409 TALK_ALREADY_STARTING', async () => {
    const device = await kit.makeDevice();
    const liveToken = await kit.openLive(kit.auth.owner, device.code);
    const [live] = await sql()`select "Id" from "StreamingSessions" where "SessionToken" = ${liveToken}`;
    await sql()`
      insert into "TalkSessions" ("DeviceId","UserId","StreamingSessionId","Status")
      values (${device.id}, ${kit.ids.owner}, ${live.Id}, 1)`;

    const res = await kit.startTalk(kit.auth.owner, liveToken);

    expect([res.status, res.body.code, res.body.message]).toEqual([409, 'TALK_ALREADY_STARTING', TALK_MESSAGE.ALREADY_STARTING]);
    const [open] = await sql()`select count(*)::int as n from "TalkSessions" where "DeviceId" = ${device.id} and "Status" = 1`;
    expect(open.n).toBe(1);
  });

  it('middleware failure -> 502 TALK_START_FAILED, row FAILED, next start on the device is not 409', async () => {
    const device = await kit.makeDevice();
    const liveToken = await kit.openLive(kit.auth.owner, device.code);
    vi.spyOn(provider, 'start').mockRejectedValueOnce(
      new TalkProviderError(TALK_MESSAGE.RTSP_FAILED, 1002, 'FastAPI refused start (code=1002) raw detail'),
    );

    const first = await kit.startTalk(kit.auth.owner, liveToken);

    expect([first.status, first.body.code]).toEqual([502, 'TALK_START_FAILED']);
    expect(first.body.message).toBe(TALK_MESSAGE.RTSP_FAILED);
    const [failed] = await sql()`select * from "TalkSessions" where "DeviceId" = ${device.id}`;
    expect(failed).toMatchObject({
      Status: TALK_STATUS.FAILED,
      EndReason: TALK_END_REASON.VENDOR_ERROR,
      TicketHash: null,
      VendorTalkId: null,
      DurationSeconds: null,
    });
    expect(failed.ErrorMessage).toContain('code=1002');
    expect((await kit.startTalk(kit.auth.owner, liveToken)).status).toBe(200);
  });

  it.each([
    ['an error that is not from the provider', new Error('socket hang up'), 'socket hang up'],
    ['a thrown string', 'socket hang up', 'socket hang up'],
  ])('middleware fails with %s -> 502 TALK_START_FAILED with the generic message, row FAILED with the detail', async (_case, failure, detail) => {
    const device = await kit.makeDevice();
    const liveToken = await kit.openLive(kit.auth.owner, device.code);
    vi.spyOn(provider, 'start').mockRejectedValueOnce(failure);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const res = await kit.startTalk(kit.auth.owner, liveToken);

    expect([res.status, res.body.code, res.body.message]).toEqual([502, 'TALK_START_FAILED', TALK_MESSAGE.SYSTEM_ERROR]);
    const [failed] = await sql()`select "Status", "ErrorMessage" from "TalkSessions" where "DeviceId" = ${device.id}`;
    expect(failed).toEqual({ Status: TALK_STATUS.FAILED, ErrorMessage: detail });
  });

  it('the service itself refuses a team leader and an account that is no longer active', async () => {
    const token = 'x'.repeat(43);
    await expect(talk.start({ id: kit.ids.leader } as AuthUser, token)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await sql()`update "Users" set "Status" = 2 where "Id" = ${kit.ids.owner}`;
    await expect(talk.start({ id: kit.ids.owner } as AuthUser, token)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('own call on the device that appears after the initial checks -> 409 TALK_ALREADY_STARTING', async () => {
    const device = await kit.makeDevice();
    const mine = await kit.openLive(kit.auth.owner, device.code);
    const [live] = await sql()`select "Id" from "StreamingSessions" where "SessionToken" = ${mine}`;
    const getInt = settings.getInt.bind(settings);
    vi.spyOn(settings, 'getInt').mockImplementation(async (key) => {
      if (key === 'streaming.talk-max-seconds') {
        await sql()`insert into "TalkSessions" ("DeviceId", "UserId", "StreamingSessionId", "Status")
          values (${device.id}, ${kit.ids.owner}, ${live.Id}, ${TALK_STATUS.REQUESTED})`;
      }
      return getInt(key);
    });
    const open = vi.spyOn(provider, 'start');

    const response = await kit.startTalk(kit.auth.owner, mine);

    expect([response.status, response.body.code, response.body.message]).toEqual([409, 'TALK_ALREADY_STARTING', TALK_MESSAGE.ALREADY_STARTING]);
    expect(open).not.toHaveBeenCalled();
  });

  it('a device conflict whose winner is already gone when looked up -> 409 TALK_DEVICE_BUSY without a name', async () => {
    const device = await kit.makeDevice();
    const mine = await kit.openLive(kit.auth.owner, device.code);
    const db = kit.ctx.app.get<DrizzleDB>(DRIZZLE);
    const conflict = Object.assign(new Error('duplicate key value violates unique constraint "UX_Talk_Device_Open"'), {
      code: '23505',
      constraint_name: 'UX_Talk_Device_Open',
    });
    vi.spyOn(db, 'insert').mockImplementationOnce(() => {
      throw conflict;
    });
    const open = vi.spyOn(provider, 'start');

    const response = await kit.startTalk(kit.auth.owner, mine);

    expect([response.status, response.body.code, response.body.message]).toEqual([409, 'TALK_DEVICE_BUSY', talkBusyMessage(null)]);
    expect(open).not.toHaveBeenCalled();
  });

  it('middleware says the device already has a call (1004) -> 409 TALK_DEVICE_BUSY, row FAILED', async () => {
    const device = await kit.makeDevice();
    const liveToken = await kit.openLive(kit.auth.owner, device.code);
    vi.spyOn(provider, 'start').mockRejectedValueOnce(new TalkProviderError(talkBusyMessage(null), 1004));

    const res = await kit.startTalk(kit.auth.owner, liveToken);

    expect([res.status, res.body.code, res.body.message]).toEqual([409, 'TALK_DEVICE_BUSY', talkBusyMessage(null)]);
    expect((await sql()`select "Status" from "TalkSessions" where "DeviceId" = ${device.id}`)[0].Status).toBe(TALK_STATUS.FAILED);
  });

  it('stops a vendor call that finishes opening after its local request has been stopped', async () => {
    const device = await kit.makeDevice();
    const token = await kit.openLive(kit.auth.owner, device.code);
    const start = provider.start.bind(provider);
    const stop = vi.spyOn(provider, 'stop');
    let vendorTalkId: string | undefined;
    vi.spyOn(provider, 'start').mockImplementationOnce(async (input) => {
      const [requested] = await sql()`select "Id" from "TalkSessions" where "DeviceId" = ${device.id}`;
      const response = await kit.stopTalk(kit.auth.owner, String(requested.Id));
      expect(response.status).toBe(200);
      const opened = await start(input);
      vendorTalkId = opened.talkId;
      return opened;
    });

    const failed = await kit.startTalk(kit.auth.owner, token);
    expect([failed.status, failed.body.code]).toEqual([502, 'TALK_START_FAILED']);
    expect(vendorTalkId).toBeDefined();
    expect(stop).toHaveBeenCalledWith(vendorTalkId);
    const [row] = await sql()`select "Status", "EndReason" from "TalkSessions" where "DeviceId" = ${device.id}`;
    expect(row).toEqual({ Status: TALK_STATUS.ENDED, EndReason: TALK_END_REASON.USER_STOPPED });
  });

  it.each([
    ['device', 'TALK_DEVICE_BUSY'],
    ['user', 'TALK_USER_BUSY'],
  ])('maps a %s conflict that appears after the initial checks', async (kind, expectedError) => {
    const device = await kit.makeDevice();
    const mine = await kit.openLive(kit.auth.owner, device.code);
    const winner = kind === 'device' ? device : await kit.makeDevice();
    const who = kind === 'device' ? 'other' : 'owner';
    const otherToken = await kit.openLive(kit.auth[who], winner.code);
    const [otherLive] = await sql()`select "Id" from "StreamingSessions" where "SessionToken" = ${otherToken}`;
    const getInt = settings.getInt.bind(settings);
    const insertWinner = vi.fn(async () => {
      await sql()`insert into "TalkSessions" ("DeviceId", "UserId", "StreamingSessionId", "Status")
        values (${winner.id}, ${kit.ids[who]}, ${otherLive.Id}, ${TALK_STATUS.REQUESTED})`;
    });
    vi.spyOn(settings, 'getInt').mockImplementation(async (key) => {
      if (key === 'streaming.talk-max-seconds') await insertWinner();
      return getInt(key);
    });
    const open = vi.spyOn(provider, 'start');

    const response = await kit.startTalk(kit.auth.owner, mine);
    expect(insertWinner).toHaveBeenCalledOnce();
    expect([response.status, response.body.code]).toEqual([409, expectedError]);
    expect(open).not.toHaveBeenCalled();
    if (kind === 'device') expect(response.body.message).toBe(talkBusyMessage(`Test ${PREFIX}other`));
  });

  it('same user, second device while a call is open -> 409 TALK_USER_BUSY; after stop it works', async () => {
    const a = await kit.makeDevice();
    const b = await kit.makeDevice();
    const tokenA = await kit.openLive(kit.auth.owner, a.code);
    const tokenB = await kit.openLive(kit.auth.owner, b.code);
    const first = await kit.startTalk(kit.auth.owner, tokenA);
    expect(first.status).toBe(200);

    const busy = await kit.startTalk(kit.auth.owner, tokenB);
    expect([busy.status, busy.body.code, busy.body.message]).toEqual([409, 'TALK_USER_BUSY', TALK_MESSAGE.USER_BUSY]);
    expect((await talkRow(first.body.talkSessionId)).Status).toBe(TALK_STATUS.ACTIVE);

    expect((await kit.stopTalk(kit.auth.owner, first.body.talkSessionId)).status).toBe(200);
    expect((await kit.startTalk(kit.auth.owner, tokenB)).status).toBe(200);
  });

  it('two users on one device at once -> one 200, one 409 (UX_Talk_Device_Open)', async () => {
    const device = await kit.makeDevice();
    const mine = await kit.openLive(kit.auth.owner, device.code);
    const theirs = await kit.openLive(kit.auth.other, device.code);

    const results = await Promise.all([kit.startTalk(kit.auth.owner, mine), kit.startTalk(kit.auth.other, theirs)]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)?.body.code).toBe('TALK_DEVICE_BUSY');
    const [open] = await sql()`select count(*)::int as n from "TalkSessions" where "DeviceId" = ${device.id} and "Status" in (1, 2)`;
    expect(open.n).toBe(1);
  });

  it('one user on two devices at once -> one 200, one 409 TALK_USER_BUSY (UX_Talk_User_Open)', async () => {
    const a = await kit.makeDevice();
    const b = await kit.makeDevice();
    const tokenA = await kit.openLive(kit.auth.owner, a.code);
    const tokenB = await kit.openLive(kit.auth.owner, b.code);

    const results = await Promise.all([kit.startTalk(kit.auth.owner, tokenA), kit.startTalk(kit.auth.owner, tokenB)]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)?.body.code).toBe('TALK_USER_BUSY');
  });
});

describe('stop', () => {
  it('own call -> ENDED USER_STOPPED with duration, provider.stop called, STOP_TALK audited once', async () => {
    const { id, body } = await startFor('owner');
    const vendorTalkId = (await talkRow(id)).VendorTalkId as string;
    const stop = vi.spyOn(provider, 'stop');

    const res = await kit.stopTalk(kit.auth.owner, body.talkSessionId);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      talkSessionId: body.talkSessionId,
      status: TALK_STATUS.ENDED,
      endReason: TALK_END_REASON.USER_STOPPED,
      durationSeconds: expect.any(Number),
    });
    expect(stop).toHaveBeenCalledWith(vendorTalkId);
    expect((await talkRow(id)).TicketHash).toBeNull();
    const logs = await eventually(async () => {
      const rows = await stopAudits(id);
      return rows.length ? rows : null;
    });
    expect(logs).toHaveLength(1);
  });

  it('returns the outcome already saved by the concurrent closer', async () => {
    const { id } = await startFor('owner');
    const stop = vi.spyOn(provider, 'stop');
    const end = talk.end.bind(talk);
    vi.spyOn(talk, 'end').mockImplementationOnce(async (row) => {
      await end(row, TALK_END_REASON.DISCONNECTED);
      return null;
    });

    const response = await kit.stopTalk(kit.auth.owner, String(id));
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ talkSessionId: String(id), status: TALK_STATUS.ENDED, endReason: TALK_END_REASON.DISCONNECTED });
    expect(stop).not.toHaveBeenCalled();
  });

  it('is idempotent: same result, provider not called again', async () => {
    const { body } = await startFor('owner');
    const first = await kit.stopTalk(kit.auth.owner, body.talkSessionId);
    const stop = vi.spyOn(provider, 'stop');
    const second = await kit.stopTalk(kit.auth.owner, body.talkSessionId);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(stop).not.toHaveBeenCalled();
  });

  it("someone else's call -> 404 TALK_NOT_FOUND and the call keeps going", async () => {
    const { id, body } = await startFor('owner');
    const res = await kit.stopTalk(kit.auth.other, body.talkSessionId);
    expect([res.status, res.body.code]).toEqual([404, 'TALK_NOT_FOUND']);
    expect((await talkRow(id)).Status).toBe(TALK_STATUS.ACTIVE);
  });

  it('still works after streaming:talk is revoked (LoginOnly)', async () => {
    const { body } = await startFor('owner');
    await kit.revokeTalk('OPERATOR');
    const fresh = await kit.relogin('owner');
    const res = await kit.stopTalk(fresh, body.talkSessionId);
    expect([res.status, res.body.status]).toEqual([200, TALK_STATUS.ENDED]);
  });

  it('a non-numeric id -> 400', async () => {
    expect((await kit.stopTalk(kit.auth.owner, 'abc')).status).toBe(400);
  });
});

describe('consumeTicket (used by the relay)', () => {
  const ticketOf = (wsUrl: string) => new URL(`http://x${wsUrl}`).searchParams.get('ticket') as string;

  it('is one-shot: first consume returns the row, the second returns null', async () => {
    const { body, id } = await startFor('owner');
    const ticket = ticketOf(body.wsUrl);
    expect((await talk.consumeTicket(ticket))?.Id).toBe(id);
    expect(await talk.consumeTicket(ticket)).toBeNull();
  });

  it('an expired ticket -> null', async () => {
    const { body, id } = await startFor('owner');
    await sql()`update "TalkSessions" set "TicketExpiresAt" = now() - interval '1 second' where "Id" = ${id}`;
    expect(await talk.consumeTicket(ticketOf(body.wsUrl))).toBeNull();
  });

  it('a row that is no longer ACTIVE -> null', async () => {
    const { body, id } = await startFor('owner');
    await sql()`update "TalkSessions" set "Status" = 3 where "Id" = ${id}`;
    expect(await talk.consumeTicket(ticketOf(body.wsUrl))).toBeNull();
  });
});

describe('revalidate (relay, no request context)', () => {
  it('still allowed -> ok and moves LastAccessAt', async () => {
    const { id } = await startFor('owner');
    await sql()`update "TalkSessions" set "LastAccessAt" = now() - interval '40 seconds' where "Id" = ${id}`;
    expect(await talk.revalidate(id)).toEqual({ ok: true });
    expect(Date.now() - ((await talkRow(id)).LastAccessAt as Date).getTime()).toBeLessThan(5_000);
  });

  it('role loses streaming:talk -> 4006 POLICY_DISABLED + STOP_TALK audit by the owner', async () => {
    const { id } = await startFor('owner');
    await kit.revokeTalk('OPERATOR');

    expect(await talk.revalidate(id)).toEqual({ ok: false, closeCode: TALK_CLOSE_CODE.POLICY });
    expect(await talkRow(id)).toMatchObject({
      Status: TALK_STATUS.ENDED,
      EndReason: TALK_END_REASON.POLICY_DISABLED,
      TicketHash: null,
    });
    const [log] = await stopAudits(id);
    expect(log.ActorUsername).toBe(`${PREFIX}owner`);
    expect(log.Changes).toMatchObject({
      endReason: TALK_END_REASON.POLICY_DISABLED,
      closeCode: TALK_CLOSE_CODE.POLICY,
      closedBy: 'system',
    });
  });

  it('streaming.enabled turned off mid-call -> 4006 POLICY_DISABLED', async () => {
    const { id } = await startFor('owner');
    await setting('streaming.enabled', 'false');
    try {
      expect(await talk.revalidate(id)).toEqual({ ok: false, closeCode: TALK_CLOSE_CODE.POLICY });
      expect(await talkRow(id)).toMatchObject({ Status: TALK_STATUS.ENDED, EndReason: TALK_END_REASON.POLICY_DISABLED });
    } finally {
      await setting('streaming.enabled', 'true');
    }
  });

  it('owner moved to TEAM_LEADER mid-call -> 4006', async () => {
    const { id } = await startFor('owner');
    const [operator] = await sql()`select "RoleId" from "Users" where "Id" = ${kit.ids.owner}`;
    await sql()`update "Users" set "RoleId" = (select "Id" from "Roles" where "Code" = 'TEAM_LEADER') where "Id" = ${kit.ids.owner}`;
    try {
      expect(await talk.revalidate(id)).toEqual({ ok: false, closeCode: TALK_CLOSE_CODE.POLICY });
    } finally {
      await sql()`update "Users" set "RoleId" = ${operator.RoleId as bigint} where "Id" = ${kit.ids.owner}`;
    }
  });

  it('suspended user, ended live, device streaming off -> 4006', async () => {
    const a = await startFor('owner');
    await sql()`update "Users" set "Status" = 2 where "Id" = ${kit.ids.owner}`;
    expect(await talk.revalidate(a.id)).toEqual({ ok: false, closeCode: TALK_CLOSE_CODE.POLICY });
    await sql()`update "Users" set "Status" = 1 where "Id" = ${kit.ids.owner}`;

    const b = await startFor('owner');
    await kit.ctx.http.post(`/api/streams/${b.liveToken}/stop`).set('Authorization', kit.auth.owner);
    expect(await talk.revalidate(b.id)).toEqual({ ok: false, closeCode: TALK_CLOSE_CODE.POLICY });

    const c = await startFor('owner');
    await sql()`update "Devices" set "StreamingEnabled" = false where "Id" = ${c.device.id}`;
    expect(await talk.revalidate(c.id)).toEqual({ ok: false, closeCode: TALK_CLOSE_CODE.POLICY });
  });

  it('ends a call when its camera goes missing -> 4006', async () => {
    const { id, device } = await startFor('owner');
    await sql()`update "Devices" set "VendorMissingSince" = now() where "Id" = ${device.id}`;
    expect(await talk.revalidate(id)).toEqual({ ok: false, closeCode: TALK_CLOSE_CODE.POLICY });
    expect(await talkRow(id)).toMatchObject({ Status: TALK_STATUS.ENDED, EndReason: TALK_END_REASON.POLICY_DISABLED });
  });

  it('call already hung up by REST stop -> 4004 and no second audit from revalidate', async () => {
    const { id, body } = await startFor('owner');
    await kit.stopTalk(kit.auth.owner, body.talkSessionId);
    await eventually(async () => ((await stopAudits(id)).length === 1 ? true : null));
    expect(await talk.revalidate(id)).toEqual({ ok: false, closeCode: TALK_CLOSE_CODE.STOPPED });
    expect(await stopAudits(id)).toHaveLength(1);
  });
});

describe('hangUp (relay)', () => {
  it('ends the row once, audits, stops the vendor; a second call is a no-op', async () => {
    const { id } = await startFor('owner');
    const row = await talkRow(id);
    const stop = vi.spyOn(provider, 'stop');

    await talk.hangUp(row as never, TALK_END_REASON.DISCONNECTED, { closeCode: 1006, closedBy: 'browser' });
    await talk.hangUp(row as never, TALK_END_REASON.DISCONNECTED, { closeCode: 1006, closedBy: 'browser' });

    expect(await talkRow(id)).toMatchObject({ Status: TALK_STATUS.ENDED, EndReason: TALK_END_REASON.DISCONNECTED });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(await stopAudits(id)).toHaveLength(1);
  });

  it('keeps the call ended and stops the vendor when writing the audit fails', async () => {
    const { id } = await startFor('owner');
    const row = await talkRow(id);
    const stop = vi.spyOn(provider, 'stop');
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(kit.ctx.app.get(AuditWriterService), 'insert').mockRejectedValueOnce(new Error('audit unavailable'));

    await talk.hangUp(row as never, TALK_END_REASON.DISCONNECTED, { closeCode: null, closedBy: 'system' });

    expect(await talkRow(id)).toMatchObject({ Status: TALK_STATUS.ENDED, EndReason: TALK_END_REASON.DISCONNECTED });
    expect(stop).toHaveBeenCalledWith(row.VendorTalkId);
    expect(await stopAudits(id)).toHaveLength(0);
    expect(log).toHaveBeenCalledWith(`STOP_TALK audit of call ${id} failed: audit unavailable`);
  });

  it('leaves cleanup to the idle sweep when ending the call fails', async () => {
    const { id } = await startFor('owner');
    const row = await talkRow(id);
    const stop = vi.spyOn(provider, 'stop');
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(talk, 'end').mockRejectedValueOnce(new Error('update unavailable'));

    await expect(talk.hangUp(row as never, TALK_END_REASON.DISCONNECTED, {
      closeCode: null, closedBy: 'system',
    })).resolves.toBeUndefined();

    expect(await talkRow(id)).toMatchObject({ Status: TALK_STATUS.ACTIVE });
    expect(stop).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(`hang up of call ${id} failed: update unavailable. TalkIdle will close it later`);
  });

  it('keeps the call ended and the audit written if closing the vendor session fails', async () => {
    const { id } = await startFor('owner');
    const row = await talkRow(id);
    const stop = vi.spyOn(provider, 'stop').mockRejectedValueOnce(new Error('vendor unavailable'));

    await expect(talk.hangUp(row as never, TALK_END_REASON.DISCONNECTED, { closeCode: null, closedBy: 'system' })).resolves.toBeUndefined();
    expect(stop).toHaveBeenCalledWith(row.VendorTalkId);
    expect(await talkRow(id)).toMatchObject({ Status: TALK_STATUS.ENDED, EndReason: TALK_END_REASON.DISCONNECTED });
    expect(await stopAudits(id)).toHaveLength(1);
  });
});
