import { Logger } from '@nestjs/common';
import { expect, it, vi } from 'vitest';
import { TalkService } from './talk.service';

it('reports a failed idle sweep and schedules the next round until shutdown', async () => {
  vi.useFakeTimers();
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  const args = [undefined, undefined, undefined, undefined, undefined] as unknown as
    ConstructorParameters<typeof TalkService>;
  const talk = new TalkService(...args);
  const expire = vi.spyOn(talk, 'expireStaleTalks')
    .mockRejectedValueOnce('connection lost')
    .mockRejectedValueOnce(new Error('still offline'))
    .mockResolvedValue(0);

  try {
    talk.onModuleInit();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(warn.mock.calls.flat()).toEqual(['TalkIdle failed: connection lost', 'TalkIdle failed: still offline']);
    expect(expire).toHaveBeenCalledTimes(3);
    talk.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(expire).toHaveBeenCalledTimes(3);
  } finally {
    talk.onModuleDestroy();
    warn.mockRestore();
    vi.useRealTimers();
  }
});
