import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withinTime } from './time-limit';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('withinTime', () => {
  it('passes the result or the failure on and leaves no timer running', async () => {
    await expect(withinTime(1_000, Promise.resolve('added'))).resolves.toBe('added');
    await expect(withinTime(1_000, Promise.reject(new Error('refused')))).rejects.toThrow('refused');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up at the limit, and a later failure of the work stays handled', async () => {
    let failLate = () => undefined as void;
    const work = new Promise<never>((_, reject) => (failLate = () => reject(new Error('too late'))));
    const outcome = withinTime(1_000, work).catch((error: Error) => error.message);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await outcome).toBe('no answer in 1000 ms');
    failLate();
    await vi.advanceTimersByTimeAsync(0);
  });
});
