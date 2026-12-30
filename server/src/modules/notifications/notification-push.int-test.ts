import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import type { PushMessage, PushProvider, PushResult } from '../../common/push/push-provider.interface';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../test/int-helpers';
import { mobileSignIn, testDevice } from '../../test/mobile-session';
import { TokensService } from '../auth/tokens.service';
import { AuthCodePushService } from './auth-code-push.service';
import { NotificationPushService } from './notification-push.service';
import { PushSweepJob } from './push-sweep.job';

const USER_PREFIX = 't5p_';
const PASSWORD = 'Test@12345';
const leader = `${USER_PREFIX}lead`;

class FakePushProvider implements PushProvider {
  calls: { tokens: string[]; message: PushMessage }[] = [];
  outcome: (tokens: string[]) => PushResult = (tokens) => ({ sent: tokens.length, failed: 0, invalidTokens: [] });

  send(tokens: string[], message: PushMessage): Promise<PushResult> {
    this.calls.push({ tokens: [...tokens], message });
    return Promise.resolve(this.outcome(tokens));
  }
}

let ctx: HttpContext;
let db: DrizzleDB;
let userId: bigint;
let provider: FakePushProvider;
let service: NotificationPushService;

const mobileLogin = async (): Promise<bigint> => {
  const r = await mobileSignIn(ctx.http, leader, PASSWORD, testDevice({ deviceName: 'Pixel' }));
  if (r.status !== 200) throw new Error(`mobile login failed: ${r.status}`);
  return BigInt(r.body.device.id as string);
};

const addPushToken = async (deviceId: bigint): Promise<string> => {
  const token = `t5p-fcm-${randomUUID()}-${randomUUID()}`;
  await ctx.sql`insert into "PushTokens" ("UserId", "UserDeviceId", "Token", "Platform") values (${userId}, ${deviceId}, ${token}, 1)`;
  return token;
};

const addNotification = async (createdAt = new Date()): Promise<{ id: bigint; workOrderId: string }> => {
  const workOrderId = String(Math.floor(Math.random() * 1e12));
  const [row] = await ctx.sql<{ Id: string }[]>`
    insert into "Notifications" ("UserId", "NotificationType", "Title", "Body", "Data", "CreatedAt")
    values (${userId}, 1, 'ใบงานใหม่ของทีม', ${`WO-209707-00001 · งาน ${workOrderId}`}, ${ctx.sql.json({ workOrderId })}, ${createdAt})
    returning "Id"`;
  return { id: BigInt(row.Id), workOrderId };
};

const notification = async (id: bigint) => {
  const [row] = await ctx.sql`select "PushStatus", "PushAttempts", "SentAt" from "Notifications" where "Id" = ${id}`;
  return row;
};

const pushToken = async (token: string) => {
  const [row] = await ctx.sql`select "IsRevoked", "LastUsedAt", "FailureCount" from "PushTokens" where "Token" = ${token}`;
  return row;
};

beforeAll(async () => {
  ctx = await bootHttpContext();
  db = ctx.app.get<DrizzleDB>(DRIZZLE);
  const ids = await createTestUsers(ctx.sql, [{ username: leader, role: 'TEAM_LEADER' }], await hashPassword(PASSWORD));
  userId = ids.get(leader)!;
});

beforeEach(async () => {
  await ctx.sql`delete from "Notifications" where "UserId" = ${userId}`;
  await ctx.sql`delete from "PushTokens" where "UserId" = ${userId}`;
  await ctx.sql`update "RefreshTokens" set "RevokedAt" = now() where "UserId" = ${userId} and "RevokedAt" is null`;
  await ctx.sql`update "UserDevices" set "IsRevoked" = true where "UserId" = ${userId}`;
  provider = new FakePushProvider();
  service = new NotificationPushService(db, provider);
});

afterAll(async () => {
  await dropTestUsers(ctx.sql, [`${USER_PREFIX}%`]);
  await ctx.close();
});

describe('NotificationPushService.deliver', () => {
  it("sends to the leader's active device and marks Sent", async () => {
    const deviceId = await mobileLogin();
    const token = await addPushToken(deviceId);
    const revoked = await addPushToken(deviceId);
    await ctx.sql`update "PushTokens" set "IsRevoked" = true where "Token" = ${revoked}`;
    const { id, workOrderId } = await addNotification();

    expect(await service.deliver(id)).toBe('sent');

    expect(provider.calls).toEqual([
      {
        tokens: [token],
        message: {
          title: 'ใบงานใหม่ของทีม',
          body: `WO-209707-00001 · งาน ${workOrderId}`,
          data: { type: 'team-job-created', notificationId: String(id), workOrderId, link: `bodycam://jobs/${workOrderId}` },
        },
      },
    ]);
    const row = await notification(id);
    expect(row.PushStatus).toBe(2);
    expect(row.SentAt).not.toBeNull();
    const used = await pushToken(token);
    expect(used.LastUsedAt).not.toBeNull();
    expect(used.FailureCount).toBe(0);
  });

  it('push disabled device gets nothing and row is Skipped', async () => {
    const deviceId = await mobileLogin();
    await addPushToken(deviceId);
    await ctx.sql`update "UserDevices" set "PushEnabled" = false where "Id" = ${deviceId}`;
    const { id } = await addNotification();

    expect(await service.deliver(id)).toBe('skipped');
    expect(provider.calls).toEqual([]);
    expect((await notification(id)).PushStatus).toBe(4);
  });

  it('device that is not bound and has no live refresh token gets no push', async () => {
    const deviceId = await mobileLogin();
    await addPushToken(deviceId);
    await ctx.sql`update "UserDevices" set "BoundAt" = null, "PublicKey" = null, "RecoveryPublicKey" = null where "Id" = ${deviceId}`;
    await db.transaction((tx) => ctx.app.get(TokensService).revokeAllForUser(userId, tx));
    const { id } = await addNotification();

    expect(await service.deliver(id)).toBe('skipped');
    expect(provider.calls).toEqual([]);
    expect((await notification(id)).PushStatus).toBe(4);
  });

  it('invalid token is revoked', async () => {
    const good = await addPushToken(await mobileLogin());
    const bad = await addPushToken(await mobileLogin());
    provider.outcome = () => ({ sent: 1, failed: 1, invalidTokens: [bad] });
    const { id } = await addNotification();

    expect(await service.deliver(id)).toBe('sent');

    expect(provider.calls[0].tokens.sort()).toEqual([good, bad].sort());
    expect(await pushToken(bad)).toMatchObject({ IsRevoked: true, LastUsedAt: null });
    expect(await pushToken(good)).toMatchObject({ IsRevoked: false, FailureCount: 0 });
    expect((await pushToken(good)).LastUsedAt).not.toBeNull();
  });

  it('every token invalid leaves nothing to retry and the row is Failed', async () => {
    const token = await addPushToken(await mobileLogin());
    provider.outcome = (tokens) => ({ sent: 0, failed: tokens.length, invalidTokens: tokens });
    const { id } = await addNotification();

    expect(await service.deliver(id)).toBe('failed');
    expect((await pushToken(token)).IsRevoked).toBe(true);
    expect((await notification(id)).PushStatus).toBe(3);
  });

  it('temporary failure retries then fails after 5 attempts', async () => {
    const token = await addPushToken(await mobileLogin());
    provider.outcome = (tokens) => ({ sent: 0, failed: tokens.length, invalidTokens: [] });
    const { id } = await addNotification();

    for (let attempt = 1; attempt <= 4; attempt++) {
      expect(await service.deliver(id)).toBe('retry');
      expect(await notification(id)).toMatchObject({ PushStatus: 1, PushAttempts: attempt });
    }
    expect(await service.deliver(id)).toBe('failed');
    expect(await notification(id)).toMatchObject({ PushStatus: 3, PushAttempts: 5 });
    expect(provider.calls).toHaveLength(5);
    expect(await pushToken(token)).toMatchObject({ IsRevoked: false, FailureCount: 5 });
  });

  it('older than 24 hours is Failed without sending', async () => {
    await addPushToken(await mobileLogin());
    const { id } = await addNotification(new Date(Date.now() - 25 * 3_600_000));

    expect(await service.deliver(id)).toBe('failed');
    expect(provider.calls).toEqual([]);
    expect((await notification(id)).PushStatus).toBe(3);
  });

  it('already handled row is gone', async () => {
    await addPushToken(await mobileLogin());
    const { id } = await addNotification();

    expect(await service.deliver(id)).toBe('sent');
    expect(await service.deliver(id)).toBe('gone');
    expect(await service.deliver(id + 1_000_000_000n)).toBe('gone');
    expect(provider.calls).toHaveLength(1);
  });
});

describe('PushSweepJob', () => {
  it('sweep picks pending rows older than a minute', async () => {
    const token = await addPushToken(await mobileLogin());
    const old = await addNotification(new Date(Date.now() - 2 * 60_000));
    const fresh = await addNotification();

    await new PushSweepJob(db, service, new AuthCodePushService(db, provider)).runOnce(new Date());

    expect((await notification(old.id)).PushStatus).toBe(2);
    expect((await notification(fresh.id)).PushStatus).toBe(1);
    const ours = provider.calls.filter((c) => c.tokens.includes(token));
    expect(ours.map((c) => c.message.data.notificationId)).toEqual([String(old.id)]);
  });
});

it.each([new Error('provider temporarily unavailable'), 'provider temporarily unavailable'])('keeps a failed provider request pending for retry without revoking the token (%s)', async (failure) => {
  const token = await addPushToken(await mobileLogin());
  provider.outcome = () => { throw failure; };
  const { id } = await addNotification();

  await expect(service.deliver(id)).resolves.toBe('retry');
  expect(await notification(id)).toMatchObject({ PushStatus: 1, PushAttempts: 1, SentAt: null });
  expect(await pushToken(token)).toMatchObject({ IsRevoked: false, FailureCount: 1 });
});
