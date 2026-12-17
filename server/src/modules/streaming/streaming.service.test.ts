import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Devices, StreamingSessions, Users } from '../../db/schema';
import { StreamingService } from './streaming.service';
import { sealUrl, streamUrlKey } from './url-seal';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('StreamingService maintenance', () => {
  it('logs an idle cleanup failure, retries on its interval, and stops when the module closes', async () => {
    vi.useFakeTimers();
    vi.stubEnv('STREAM_URL_SECRET', 'stream-lifecycle-test-only');
    const token = 'a'.repeat(43);
    const at = new Date();
    const session = { Id: 7n, UserId: 8n, UserDeviceId: null, DeviceId: 9n, SessionType: 1, SessionToken: token, LastAccessAt: at };
    const queryRows = (table: unknown) => {
      if (table === StreamingSessions) return [session];
      if (table === Devices) return [{ enabled: true, deleted: false, status: 1, missingSince: null }];
      if (table === Users) return [{ roleId: 5n, roleCode: 'TEAM_LEADER' }];
      throw new Error('unexpected query');
    };
    const expire = vi.fn().mockRejectedValueOnce(new Error('database temporarily unavailable')).mockResolvedValue([]);
    const db = {
      select: () => ({ from: (table: unknown) => ({
        where: async () => queryRows(table),
        innerJoin: () => ({ where: async () => queryRows(table) }),
      }) }),
      update: () => ({ set: (set: { Status?: number }) => ({
        where: () => ({ returning: set.Status === 3 ? expire : async () => [{ id: 7n }] }),
      }) }),
    };
    const settings = { getBool: async () => true, getInt: async () => 120 };
    const permissions = { roleGrants: async () => ['streaming:view-live'] };
    const url = 'https://camera.test/clip.ts';
    const provider = { assertAllowed: vi.fn(), fetchMedia: async () => ({ url, body: Buffer.from([1]), contentType: 'video/mp2t' }) };
    const canViewDevice = vi.fn().mockResolvedValue(true);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const dependencies = [db, settings, permissions, provider, {}, {}, { canViewDevice }] as unknown as
      ConstructorParameters<typeof StreamingService>;
    const service = new StreamingService(...dependencies);
    const ticket = sealUrl(url, streamUrlKey(), token);

    service.onModuleInit();
    try {
      await service.media(token, ticket);
      await service.media(token, ticket);
      expect(canViewDevice).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(warn).toHaveBeenCalledWith('failed to expire idle stream sessions: database temporarily unavailable');
      await service.media(token, ticket);
      expect(canViewDevice).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(expire).toHaveBeenCalledTimes(2);
    } finally {
      service.onModuleDestroy();
    }
    await vi.advanceTimersByTimeAsync(30_000);
    expect(expire).toHaveBeenCalledTimes(2);
  });
});
