import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockPushProvider } from './mock.push.provider';

describe('MockPushProvider', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('reports tokens containing "invalid" as invalid and the rest as sent', async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const result = await new MockPushProvider().send(['a', 'b-invalid', 'c'], { title: 't', body: 'b', data: { type: 'team-job' } });
    expect(result).toEqual({ sent: 2, failed: 1, invalidTokens: ['b-invalid'] });
  });

  it('names a message without a type as a notification', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    await new MockPushProvider().send(['a'], { title: 't', body: 'b', data: {} });
    expect(log).toHaveBeenCalledWith('Mock push to 1 token(s): notification');
  });

  it('logs the dev code outside production only', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const message = { title: 't', body: 'b', data: { type: 'auth-code', requestId: '9', purpose: 'activation' }, devCode: '1234' };
    vi.stubEnv('NODE_ENV', 'test');
    await new MockPushProvider().send(['a'], message);
    expect(log).toHaveBeenCalledWith('Mock auth code 1234 for request 9 (activation)');
    log.mockClear();
    vi.stubEnv('NODE_ENV', 'production');
    await new MockPushProvider().send(['a'], message);
    expect(log).toHaveBeenCalledTimes(1);
  });
});
