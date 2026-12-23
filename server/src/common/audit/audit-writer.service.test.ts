import { Logger } from '@nestjs/common';
import { expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../../db/db.types';
import { requestContext } from '../context/request-context';
import { AuditWriterService } from './audit-writer.service';

it('uses the request actor and clips metadata to the audit schema limits', async () => {
  const values = vi.fn().mockResolvedValue(undefined);
  const writer = new AuditWriterService({ insert: () => ({ values }) } as unknown as DrizzleDB);
  const user = { id: 13n, username: 'u'.repeat(51), roleId: 4n, roleCode: 'VIEWER' as const };
  const context = {
    user,
    userId: 13n,
    ip: 'x'.repeat(46),
    userAgent: 'browser'.repeat(44),
    correlationId: 'audit-fixture',
  };
  await requestContext.run(context, () => writer.insert({ action: 'VIEW', result: 1, requestPath: '/' + 'x'.repeat(300) }));

  expect(values).toHaveBeenCalledWith(expect.objectContaining({
    UserId: 13n, ActorUsername: 'u'.repeat(50), ActorRole: 'VIEWER',
    Ip: 'x'.repeat(45), UserAgent: context.userAgent.slice(0, 300),
    RequestPath: '/' + 'x'.repeat(299), CorrelationId: 'audit-fixture',
  }));
});

it('logs a non-Error persistence failure without disrupting the caller', async () => {
  const values = vi.fn().mockRejectedValue('connection lost');
  const writer = new AuditWriterService({ insert: () => ({ values }) } as unknown as DrizzleDB);
  const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  try {
    await expect(writer.insert({ action: 'VIEW', result: 1 })).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith('Failed to write AuditLogs (VIEW): connection lost');
  } finally {
    log.mockRestore();
  }
});
