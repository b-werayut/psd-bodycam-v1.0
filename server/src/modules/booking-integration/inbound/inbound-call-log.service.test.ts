import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InboundCallLogService, capUtf8, excerptOf, safeErrorSummary } from './inbound-call-log.service';

describe('excerptOf / capUtf8', () => {
  it('caps by UTF-8 bytes and never splits a Thai character', () => {
    const thai = 'ใบงาน'.repeat(3000);
    for (const input of [thai, Buffer.from(thai)]) {
      const out = excerptOf(input)!;
      expect(Buffer.byteLength(out)).toBeLessThanOrEqual(4096);
      expect(Buffer.byteLength(out)).toBeGreaterThan(4090 - 3);
      expect(out).not.toContain('�');
      expect(thai.startsWith(out)).toBe(true);
    }
  });

  it('keeps short text as is', () => {
    expect(capUtf8('abc')).toBe('abc');
  });
});

describe('safeErrorSummary', () => {
  it('a DrizzleQueryError-like error is summarised without its params', () => {
    const err = Object.assign(new Error('Failed query: insert into "IntegrationInbox" ...\nparams: {"job":"SECRET-BODY"}'), {
      name: 'DrizzleQueryError',
      cause: new Error('connection refused'),
    });
    const s = safeErrorSummary(err);
    expect(s).toBe('DrizzleQueryError: connection refused');
    expect(s).not.toContain('SECRET-BODY');
    expect(s).not.toContain('params');
  });

  it('without a cause the message is cut to 300 chars', () => {
    expect(safeErrorSummary(new Error('x'.repeat(1000))).length).toBe(300);
  });
});

describe('call log write failures', () => {
  afterEach(() => vi.restoreAllMocks());

  it('continues processing when the database rejects a log write', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const values = vi.fn().mockRejectedValue('logs unavailable');
    const db = { insert: () => ({ values }) } as unknown as ConstructorParameters<typeof InboundCallLogService>[0];

    await expect(new InboundCallLogService(db).record({ httpStatus: 200, correlationId: null, latencyMs: -1 })).resolves.toBeUndefined();

    expect(values).toHaveBeenCalledWith(expect.objectContaining({ CorrelationId: null, LatencyMs: 0, Outcome: 1 }));
    expect(warn).toHaveBeenCalledWith('Failed to record call log: Error: logs unavailable');
  });
});

it.each([
  ['socket closed', 'Error: socket closed'],
  [{ message: 'plain object' }, 'Error: plain object'],
  [Object.assign(new TypeError('outer'), { cause: { message: 42 } }), 'TypeError: outer'],
  [null, 'Error: null'],
])('summarises %s', (error, summary) => {
  expect(safeErrorSummary(error)).toBe(summary);
});
