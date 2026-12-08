import { HttpException, type CallHandler, type ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { requestContext } from '../../../common/context/request-context';
import { InboundCallLogInterceptor } from './inbound-call-log.interceptor';
import type { InboundCallLogService } from './inbound-call-log.service';

function setup(statusCode = 202) {
  const record = vi.fn<InboundCallLogService['record']>().mockResolvedValue(undefined);
  const interceptor = new InboundCallLogInterceptor({ record } as unknown as InboundCallLogService);
  const context = {
    switchToHttp: () => ({
      getRequest: () => ({ rawBody: Buffer.from('{"job":{}}') }),
      getResponse: () => ({ statusCode }),
    }),
  } as unknown as ExecutionContext;
  const run = (handler: CallHandler<unknown>) => lastValueFrom(interceptor.intercept(context, handler));
  return { record, run };
}

const answer = (value: unknown): CallHandler<unknown> => ({ handle: () => of(value) });
const failure = (error: unknown): CallHandler<unknown> => ({ handle: () => throwError(() => error) });

describe('InboundCallLogInterceptor', () => {
  it('logs the response status with the request correlation id, or null outside a request', async () => {
    const { record, run } = setup(200);

    await expect(run(answer({ status: 'duplicate' }))).resolves.toEqual({ status: 'duplicate' });
    await expect(requestContext.run({ correlationId: 'corr-log-1' }, () => run(answer('ok')))).resolves.toBe('ok');

    expect(record.mock.calls.map(([entry]) => [entry.httpStatus, entry.correlationId, entry.errorMessage])).toEqual([
      [200, null, undefined],
      [200, 'corr-log-1', undefined],
    ]);
    expect(record.mock.calls[0]![0].requestExcerpt).toBe('{"job":{}}');
  });

  it('logs an HttpException with its status and any other error as 500, then rethrows the same error', async () => {
    const { record, run } = setup();
    const rejected = new HttpException('ข้อมูลที่ส่งมาไม่ถูกต้อง', 400);
    const crashed = new Error('database unavailable');

    await expect(run(failure(rejected))).rejects.toBe(rejected);
    await expect(run(failure(crashed))).rejects.toBe(crashed);

    expect(record.mock.calls.map(([entry]) => [entry.httpStatus, entry.errorMessage])).toEqual([
      [400, 'HttpException: ข้อมูลที่ส่งมาไม่ถูกต้อง'],
      [500, 'Error: database unavailable'],
    ]);
  });
});
