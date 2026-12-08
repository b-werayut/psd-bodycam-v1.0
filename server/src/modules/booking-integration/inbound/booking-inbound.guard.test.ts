import type { ExecutionContext } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestContext } from '../../../common/context/request-context';
import type { RawBodyRequest } from '../../../common/http/route-raw-body';
import type { BookingInboundConfig } from './booking-inbound.config';
import { BookingInboundAuthGuard, MAX_INBOUND_BYTES } from './booking-inbound.guard';
import type { InboundCallLogService } from './inbound-call-log.service';

const KEY = 'inbound-key-1';
const CONFIG: BookingInboundConfig = { auth: 'api-key', secrets: [KEY], allowedCidrs: [], mapper: 'v1' };

type FakeRequest = Partial<Omit<RawBodyRequest, 'headers'>> & { headers: Record<string, string | string[] | undefined> };

function setup() {
  const record = vi.fn<InboundCallLogService['record']>().mockResolvedValue(undefined);
  const guard = new BookingInboundAuthGuard(CONFIG, { record } as unknown as InboundCallLogService);
  const check = (req: FakeRequest) =>
    guard.canActivate({ switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext);
  const inContext = (req: FakeRequest) => requestContext.run({ correlationId: 'corr-guard-1' }, () => check(req));
  return { record, check, inContext };
}

const json = (headers: FakeRequest['headers'] = {}): FakeRequest['headers'] => ({
  'content-type': 'application/json; charset=utf-8',
  ...headers,
});

describe('BookingInboundAuthGuard', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('a request without content-type ⇒ 415, call-logged without a correlation id outside a request', async () => {
    const { record, check } = setup();
    await expect(check({ headers: {} })).rejects.toMatchObject({ status: 415, code: 'UNSUPPORTED_MEDIA_TYPE' });
    expect(record).toHaveBeenCalledWith(expect.objectContaining({
      httpStatus: 415,
      correlationId: null,
      errorMessage: 'UNSUPPORTED_MEDIA_TYPE: content-type',
      requestExcerpt: undefined,
    }));
  });

  it('text/plain inside a request ⇒ 415 logged with that request correlation id', async () => {
    const { record, inContext } = setup();
    await expect(inContext({ headers: { 'content-type': 'text/plain' }, rawBody: Buffer.from('hello') }))
      .rejects.toMatchObject({ status: 415 });
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ correlationId: 'corr-guard-1', requestExcerpt: 'hello' }));
  });

  it('a body the raw parser cut off ⇒ 413 over limit', async () => {
    const { record, check } = setup();
    await expect(check({ headers: json(), bodyTooLarge: true })).rejects.toMatchObject({ status: 413, code: 'PAYLOAD_TOO_LARGE' });
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ errorMessage: 'PAYLOAD_TOO_LARGE: over limit' }));
  });

  it('a raw body longer than the limit without the parser flag ⇒ 413 with its byte count', async () => {
    const { record, check } = setup();
    const rawBody = Buffer.alloc(MAX_INBOUND_BYTES + 1, 0x20);
    await expect(check({ headers: json(), rawBody })).rejects.toMatchObject({ status: 413 });
    expect(record).toHaveBeenCalledWith(expect.objectContaining({
      errorMessage: `PAYLOAD_TOO_LARGE: ${MAX_INBOUND_BYTES + 1} bytes`,
    }));
  });

  it('a repeated api-key header is checked by its first value and a request without an IP still gets a verdict', async () => {
    const { record, check } = setup();
    await expect(check({ headers: json({ 'x-api-key': ['wrong-key', KEY] }), rawBody: Buffer.from('{}') }))
      .rejects.toMatchObject({ status: 401, code: 'INBOUND_AUTH_FAILED' });
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ errorMessage: 'INBOUND_AUTH_FAILED: auth:api-key' }));

    const req: FakeRequest = { headers: json({ 'x-api-key': [KEY, 'wrong-key'] }), rawBody: Buffer.from('{"job":{"jobId":"J"}}') };
    await expect(check(req)).resolves.toBe(true);
    expect(req.body).toEqual({ job: { jobId: 'J' } });
  });

  it('an authenticated body that is not JSON ⇒ 400 VALIDATION_FAILED, call-logged with or without a correlation id', async () => {
    const { record, check, inContext } = setup();
    const notJson = () => ({ headers: json({ 'x-api-key': KEY }), rawBody: Buffer.from('{"job": '), ip: '10.0.0.7' });

    await expect(check(notJson())).rejects.toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
    await expect(inContext(notJson())).rejects.toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });

    expect(record.mock.calls.map(([entry]) => [entry.httpStatus, entry.correlationId, entry.errorMessage])).toEqual([
      [400, null, 'VALIDATION_FAILED: invalid JSON'],
      [400, 'corr-guard-1', 'VALIDATION_FAILED: invalid JSON'],
    ]);
  });
});
