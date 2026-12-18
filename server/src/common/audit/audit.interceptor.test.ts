import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of, throwError } from 'rxjs';
import { expect, it, vi } from 'vitest';
import { Audit } from './audit.decorator';
import { AuditInterceptor } from './audit.interceptor';
import type { AuditWriterService } from './audit-writer.service';

function fixture(request: object, handler: () => void, type = 'http') {
  const write = vi.fn<AuditWriterService['write']>();
  const interceptor = new AuditInterceptor(new Reflector(), { write } as unknown as AuditWriterService);
  const context = {
    getType: () => type,
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { interceptor, context, write };
}

it('passes through audited handlers on non-HTTP transports', async () => {
  const handler = () => undefined;
  Audit('CREATE_FIXTURE')(handler);
  const { interceptor, context, write } = fixture({}, handler, 'rpc');

  await expect(lastValueFrom(interceptor.intercept(context, { handle: () => of(91) }))).resolves.toBe(91);
  expect(write).not.toHaveBeenCalled();
});

it('records an anonymous failure without an entity and still propagates the handler error', async () => {
  const handler = () => undefined;
  Audit('LOGIN_FIXTURE')(handler);
  const request = { method: 'POST', url: '/login-fixture', params: {}, body: { password: 'fixture-value' } };
  const { interceptor, context, write } = fixture(request, handler);
  const failure = new Error('authentication failed');

  await expect(lastValueFrom(interceptor.intercept(context, { handle: () => throwError(() => failure) }))).rejects.toBe(failure);
  expect(write).toHaveBeenCalledWith(expect.objectContaining({
    action: 'LOGIN_FIXTURE', resourceId: null, resourceType: null,
    userId: null, actorUsername: null, actorRole: null, requestPath: '/login-fixture', result: 2,
  }));
  expect(JSON.stringify(write.mock.calls)).not.toContain('fixture-value');
});

it('takes the resource id of a failed request from the path parameter the route names', async () => {
  const handler = () => undefined;
  Audit('REVOKE_FIXTURE', 'UserDevices', 'deviceId')(handler);
  const request = { method: 'DELETE', url: '/users/21/devices/7', params: { id: '21', deviceId: '7' }, body: {} };
  const { interceptor, context, write } = fixture(request, handler);
  const failure = new Error('not found');

  await expect(lastValueFrom(interceptor.intercept(context, { handle: () => throwError(() => failure) }))).rejects.toBe(failure);
  expect(write).toHaveBeenCalledWith(expect.objectContaining({ action: 'REVOKE_FIXTURE', resourceType: 'UserDevices', resourceId: 7n, result: 2 }));
});

it('records the current device for biometric settings without logging authentication proofs', async () => {
  const handler = () => undefined;
  Audit('ENABLE_BIOMETRIC', 'UserDevices')(handler);
  const request = {
    method: 'POST', url: '/api/auth/biometric/enable', params: {},
    user: { id: 21n, username: 'leader', roleCode: 'TEAM_LEADER', userDeviceId: 7n },
    body: { deviceId: '7', currentPin: '258147', signature: 'proof', deviceSignature: 'device-proof', challenge: 'challenge-value', publicKey: 'key-value' },
  };
  const { interceptor, context, write } = fixture(request, handler);
  await lastValueFrom(interceptor.intercept(context, { handle: () => of(undefined) }));
  expect(write).toHaveBeenCalledWith(expect.objectContaining({
    action: 'ENABLE_BIOMETRIC', resourceType: 'UserDevices', resourceId: 7n, result: 1,
    changes: { deviceId: '7', currentPin: '[REDACTED]', signature: '[REDACTED]', deviceSignature: '[REDACTED]', challenge: '[REDACTED]', publicKey: '[REDACTED]' },
  }));
});
