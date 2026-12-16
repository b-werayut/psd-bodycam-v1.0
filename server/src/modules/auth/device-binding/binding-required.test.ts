import { describe, expect, it } from 'vitest';
import type { DrizzleExecutor } from '../../../db/db.types';
import { credentialStamp } from './binding-ticket';
import { credentialStampOf } from './binding-required';

const executorReturning = (rows: unknown[]) =>
  ({ select: () => ({ from: () => ({ where: () => Promise.resolve(rows) }) }) }) as unknown as DrizzleExecutor;

describe('credentialStampOf', () => {
  it('stamps the stored credentials', async () => {
    const credentials = { passwordHash: 'pw', pinHash: 'pin', azureObjectId: 'oid' };
    expect(await credentialStampOf(executorReturning([credentials]), 1n)).toBe(credentialStamp(credentials));
  });

  it('stamps empty credentials for an account that no longer exists', async () => {
    expect(await credentialStampOf(executorReturning([]), 1n)).toBe(
      credentialStamp({ passwordHash: null, pinHash: null, azureObjectId: null }),
    );
  });
});
