import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PushMessage, PushProvider, PushResult } from '../../common/push/push-provider.interface';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../test/int-helpers';
import { streamUrlKey } from '../streaming/url-seal';
import { sealAuthCode } from '../auth/device-binding/auth-code';
import { AuthCodePushService } from './auth-code-push.service';
import { NotificationPushService } from './notification-push.service';
import { PushSweepJob } from './push-sweep.job';
import { SecurityNotifier } from './security-notifier';

const USER_PREFIX = 't3a_';
const leader = `${USER_PREFIX}lead`;

class FakePushProvider implements PushProvider {
  calls: { tokens: string[]; message: PushMessage }[] = [];
  respond: (tokens: string[]) => Promise<PushResult> = (tokens) =>
    Promise.resolve({ sent: tokens.length, failed: 0, invalidTokens: [] });

  send(tokens: string[], message: PushMessage): Promise<PushResult> {
    this.calls.push({ tokens: [...tokens], message });
    return this.respond(tokens);
  }
}

let ctx: HttpContext;
let db: DrizzleDB;
let userId: bigint;
let provider: FakePushProvider;
let codes: AuthCodePushService;
let notices: NotificationPushService;

type DeviceOptions = { bound: boolean; pushEnabled?: boolean; liveRefresh?: boolean };

const addDevice = async (opts: DeviceOptions): Promise<{ deviceId: bigint; token: string }> => {
  const key = opts.bound ? 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' : null;
  const [device] = await ctx.sql<{ Id: string }[]>`
    insert into "UserDevices" ("UserId", "InstallationId", "Platform", "DeviceName", "PushEnabled", "PublicKey", "RecoveryPublicKey", "BoundAt")
    values (${userId}, ${randomUUID()}, 1, 'Pixel', ${opts.pushEnabled ?? true}, ${key}, ${key}, ${opts.bound ? new Date() : null})
    returning "Id"`;
  const deviceId = BigInt(device.Id);
  if (opts.liveRefresh) {
    await ctx.sql`insert into "RefreshTokens" ("UserId", "TokenHash", "ExpiresAt", "UserDeviceId")
                  values (${userId}, ${randomUUID().replace(/-/g, '').padEnd(64, '0')}, now() + interval '1 day', ${deviceId})`;
  }
  const token = `t3a-fcm-${randomUUID()}`;
  await ctx.sql`insert into "PushTokens" ("UserId", "UserDeviceId", "Token", "Platform") values (${userId}, ${deviceId}, ${token}, 1)`;
  return { deviceId, token };
};

const addCodeRequest = async (opts: {
  purpose: 1 | 2;
  code: string;
  pushToken?: string | null;
  expiresInMs?: number;
  status?: number;
}): Promise<bigint> => {
  const [row] = await ctx.sql<{ Id: string }[]>`
    insert into "AuthCodeRequests" ("UserId", "Purpose", "Status", "InstallationId", "Platform", "PushToken", "CodeHash", "CodeSealed", "CodeExpiresAt")
    values (${userId}, ${opts.purpose}, ${opts.status ?? 2}, ${randomUUID()}, 1, ${opts.pushToken ?? null}, 'hash',
            ${sealAuthCode(opts.code, streamUrlKey())}, ${new Date(Date.now() + (opts.expiresInMs ?? 300_000))})
    returning "Id"`;
  return BigInt(row.Id);
};

const codeRow = async (id: bigint) => {
  const [row] = await ctx.sql`select "PushStatus", "PushAttempts", "CodeSealed" from "AuthCodeRequests" where "Id" = ${id}`;
  return row;
};

const addTeamJobNotice = async (): Promise<bigint> => {
  const [row] = await ctx.sql<{ Id: string }[]>`
    insert into "Notifications" ("UserId", "NotificationType", "Title", "Body", "Data")
    values (${userId}, 1, 'ใบงานใหม่ของทีม', 'WO-1', ${ctx.sql.json({ workOrderId: String(Math.floor(Math.random() * 1e12)) })})
    returning "Id"`;
  return BigInt(row.Id);
};

beforeAll(async () => {
  ctx = await bootHttpContext();
  db = ctx.app.get<DrizzleDB>(DRIZZLE);
  const ids = await createTestUsers(ctx.sql, [{ username: leader, role: 'TEAM_LEADER' }], 'x');
  userId = ids.get(leader)!;
});

beforeEach(async () => {
  await ctx.sql`delete from "AuthCodeRequests" where "UserId" = ${userId}`;
  await ctx.sql`delete from "Notifications" where "UserId" = ${userId}`;
  await ctx.sql`delete from "PushTokens" where "UserId" = ${userId}`;
  await ctx.sql`delete from "RefreshTokens" where "UserId" = ${userId}`;
  await ctx.sql`delete from "UserDevices" where "UserId" = ${userId}`;
  provider = new FakePushProvider();
  codes = new AuthCodePushService(db, provider);
  notices = new NotificationPushService(db, provider);
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await dropTestUsers(ctx.sql, [`${USER_PREFIX}%`]);
  await ctx.close();
});

describe('AuthCodePushService', () => {
  it('delivers an activation code to the request token', async () => {
    const id = await addCodeRequest({ purpose: 1, code: '0427', pushToken: 'request-token', expiresInMs: 1_800_000 });

    expect(await codes.deliver(id)).toBe('sent');

    expect(provider.calls).toHaveLength(1);
    expect(provider.calls[0].tokens).toEqual(['request-token']);
    expect(provider.calls[0].message.title).toBe('รหัสยืนยัน');
    expect(provider.calls[0].message.body).toBe('รหัสยืนยัน 0427 ใช้ได้ 30 นาที อย่าบอกรหัสนี้กับผู้อื่น');
    expect(provider.calls[0].message.data).toEqual({ type: 'auth-code', purpose: 'activation', requestId: String(id) });
    expect(await codeRow(id)).toMatchObject({ PushStatus: 2, PushAttempts: 1, CodeSealed: null });
  });

  it('delivers a reset code to every bound device ignoring PushEnabled and expired refresh', async () => {
    const a = await addDevice({ bound: true, pushEnabled: false });
    const b = await addDevice({ bound: true, liveRefresh: true });
    await addDevice({ bound: false, liveRefresh: true });
    const id = await addCodeRequest({ purpose: 2, code: '9031' });

    expect(await codes.deliver(id)).toBe('sent');

    expect(provider.calls[0].tokens.sort()).toEqual([a.token, b.token].sort());
    expect(provider.calls[0].message.body).toBe('รหัสยืนยัน 9031 ใช้ได้ 5 นาที อย่าบอกรหัสนี้กับผู้อื่น');
    expect(provider.calls[0].message.data.purpose).toBe('password-reset');
  });

  it('marks an expired code Failed without sending and clears the sealed code', async () => {
    await addDevice({ bound: true });
    const id = await addCodeRequest({ purpose: 2, code: '1111', expiresInMs: -1000 });

    expect(await codes.deliver(id)).toBe('failed');

    expect(provider.calls).toHaveLength(0);
    expect(await codeRow(id)).toMatchObject({ PushStatus: 3, CodeSealed: null });
  });

  it('leaves a request still waiting for approval alone', async () => {
    const id = await addCodeRequest({ purpose: 1, code: '2222', pushToken: 'request-token', status: 1 });

    expect(await codes.deliver(id)).toBe('gone');

    expect(provider.calls).toHaveLength(0);
    expect((await codeRow(id)).PushStatus).toBe(1);
  });

  it('is Skipped when a reset has no bound device to reach', async () => {
    await addDevice({ bound: false, liveRefresh: true });
    const id = await addCodeRequest({ purpose: 2, code: '3333' });

    expect(await codes.deliver(id)).toBe('skipped');

    expect(await codeRow(id)).toMatchObject({ PushStatus: 4, CodeSealed: null });
  });

  it('is Skipped when an activation request has no push token', async () => {
    const id = await addCodeRequest({ purpose: 1, code: '6666', pushToken: null });

    expect(await codes.deliver(id)).toBe('skipped');

    expect(provider.calls).toHaveLength(0);
    expect(await codeRow(id)).toMatchObject({ PushStatus: 4, CodeSealed: null });
  });

  it('keeps the code for a retry when the provider throws, then fails it on the last attempt', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await addDevice({ bound: true });
    provider.respond = () => Promise.reject(new Error('fcm unavailable'));
    const id = await addCodeRequest({ purpose: 2, code: '7777' });

    expect(await codes.deliver(id)).toBe('retry');
    expect(await codeRow(id)).toMatchObject({ PushStatus: 1, PushAttempts: 1 });
    expect(warn).toHaveBeenCalledWith('Push provider failed for 1 token(s): fcm unavailable');

    provider.respond = () => Promise.reject('not an error');
    await ctx.sql`update "AuthCodeRequests" set "PushAttempts" = 4 where "Id" = ${id}`;
    expect(await codes.deliver(id)).toBe('failed');
    expect(await codeRow(id)).toMatchObject({ PushStatus: 3, PushAttempts: 5, CodeSealed: null });
    expect(warn).toHaveBeenLastCalledWith('Push provider failed for 1 token(s): not an error');
  });

  it('revokes invalid tokens and fails when no token is left', async () => {
    const a = await addDevice({ bound: true });
    const b = await addDevice({ bound: true });
    provider.respond = (tokens) => Promise.resolve({ sent: 0, failed: tokens.length, invalidTokens: tokens });
    const id = await addCodeRequest({ purpose: 2, code: '8888' });

    expect(await codes.deliver(id)).toBe('failed');

    const revoked = await ctx.sql`select "Token" from "PushTokens" where "UserId" = ${userId} and "IsRevoked" order by "Token"`;
    expect(revoked.map((r) => r.Token)).toEqual([a.token, b.token].sort());
    expect(await codeRow(id)).toMatchObject({ PushStatus: 3, PushAttempts: 1 });
  });

  it('revokes an invalid token and still counts the code sent to the rest', async () => {
    const bad = await addDevice({ bound: true });
    const good = await addDevice({ bound: true });
    provider.respond = (tokens) => Promise.resolve({ sent: tokens.length - 1, failed: 1, invalidTokens: [bad.token] });
    const id = await addCodeRequest({ purpose: 2, code: '9999' });

    expect(await codes.deliver(id)).toBe('sent');

    const tokens = await ctx.sql`select "Token", "IsRevoked", "LastUsedAt" is not null as "used" from "PushTokens" where "UserId" = ${userId}`;
    expect(tokens.find((t) => t.Token === bad.token)).toMatchObject({ IsRevoked: true, used: false });
    expect(tokens.find((t) => t.Token === good.token)).toMatchObject({ IsRevoked: false, used: true });
  });

  it('sweep delivers a pending code and skips an expired one', async () => {
    const pending = await addCodeRequest({ purpose: 1, code: '4444', pushToken: 'request-token' });
    await addDevice({ bound: true });
    const expired = await addCodeRequest({ purpose: 2, code: '5555', expiresInMs: -1000 });
    const sweep = new PushSweepJob(db, notices, codes);

    await sweep.runOnce(new Date());

    expect(provider.calls.map((c) => c.tokens)).toEqual([['request-token']]);
    expect((await codeRow(pending)).PushStatus).toBe(2);
    expect((await codeRow(expired)).PushStatus).toBe(1);
  });
});

describe('security notices and team job targets', () => {
  it.each(['pin-changed', 'biometric-enabled'] as const)('%s security notice skips the acting device', async (event) => {
    const acting = await addDevice({ bound: true, liveRefresh: true });
    const other = await addDevice({ bound: true, pushEnabled: false });
    await addDevice({ bound: false, liveRefresh: true });
    const notifier = new SecurityNotifier(null, null);

    const notice = await db.transaction((tx) => notifier.record(tx, userId, event, acting.deviceId));
    expect(await notices.deliver(notice.id)).toBe('sent');

    expect(provider.calls[0].tokens).toEqual([other.token]);
    expect(provider.calls[0].message.data).toMatchObject({
      type: 'security-notice',
      event,
      deviceId: String(acting.deviceId),
      link: 'bodycam://security',
    });
  });

  it('a notice without an acting device reaches every bound device', async () => {
    const a = await addDevice({ bound: true });
    const b = await addDevice({ bound: true, pushEnabled: false });
    const notifier = new SecurityNotifier(null, null);

    const notice = await db.transaction((tx) => notifier.record(tx, userId, 'password-reset', null));
    expect(await notices.deliver(notice.id)).toBe('sent');

    expect(provider.calls[0].tokens.sort()).toEqual([a.token, b.token].sort());
    expect(provider.calls[0].message.data).toMatchObject({ event: 'password-reset', deviceId: '' });
  });

  it('a notice with no event data still sends with empty fields', async () => {
    const bound = await addDevice({ bound: true });
    const [row] = await ctx.sql<{ Id: string }[]>`
      insert into "Notifications" ("UserId", "NotificationType", "Title", "Body", "Data")
      values (${userId}, 2, 'ความปลอดภัยของบัญชี', 'x', ${ctx.sql.json({})})
      returning "Id"`;

    expect(await notices.deliver(BigInt(row.Id))).toBe('sent');

    expect(provider.calls[0].tokens).toEqual([bound.token]);
    expect(provider.calls[0].message.data).toMatchObject({ type: 'security-notice', event: '', deviceId: '' });
  });

  it('team job push reaches a bound device without a live refresh token', async () => {
    const bound = await addDevice({ bound: true });
    const id = await addTeamJobNotice();

    expect(await notices.deliver(id)).toBe('sent');

    expect(provider.calls[0].tokens).toEqual([bound.token]);
  });

  it('team job push still skips an unbound device without a live refresh token', async () => {
    await addDevice({ bound: false });
    const id = await addTeamJobNotice();

    expect(await notices.deliver(id)).toBe('skipped');
  });

  it('team job push still skips a bound device with push turned off', async () => {
    await addDevice({ bound: true, pushEnabled: false });
    const id = await addTeamJobNotice();

    expect(await notices.deliver(id)).toBe('skipped');
  });
});
