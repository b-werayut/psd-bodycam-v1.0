import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthCodeRequestsService } from './auth-code-requests.service';

describe('AuthCodeRequestsService.enqueueAfterCommit', () => {
  afterEach(() => vi.restoreAllMocks());

  it('queues the push under the request job id', async () => {
    const add = vi.fn().mockResolvedValue(undefined);
    await new AuthCodeRequestsService({ add } as never).enqueueAfterCommit(9n);
    expect(add).toHaveBeenCalledWith('notification-push', { authCodeRequestId: '9' }, { jobId: expect.any(String) });
  });

  it('does nothing without a queue', async () => {
    await expect(new AuthCodeRequestsService(null).enqueueAfterCommit(9n)).resolves.toBeUndefined();
  });

  it('logs a queue failure and leaves the code to the sweep', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const add = vi.fn().mockRejectedValue(new Error('redis down'));
    await new AuthCodeRequestsService({ add } as never).enqueueAfterCommit(9n);
    expect(warn).toHaveBeenCalledWith('Failed to queue push for code request 9, the sweep will send it: redis down');
  });
});
