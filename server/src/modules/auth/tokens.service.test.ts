import { Logger } from '@nestjs/common';
import { afterEach, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../../db/db.types';
import { TokensService } from './tokens.service';

const queryResult = (rows: unknown[]): unknown => {
  const chain: unknown = new Proxy({}, {
    get: (_target, key) => key === 'then' ? (resolve: (value: unknown[]) => unknown) => resolve(rows) : () => chain,
  });
  return chain;
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('warns at startup about a refresh token lifetime it cannot use', () => {
  vi.stubEnv('REFRESH_TOKEN_TTL_HOURS', 'forever');
  vi.stubEnv('REFRESH_TOKEN_TTL_HOURS_DEVICE', '');
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

  expect(new TokensService({} as DrizzleDB)).toBeInstanceOf(TokensService);

  expect(warn).toHaveBeenCalledOnce();
  expect(warn).toHaveBeenCalledWith(expect.stringContaining("REFRESH_TOKEN_TTL_HOURS='forever' is invalid"));
});

it('does not issue an SSO refresh token if SSO was disabled before the account lock', async () => {
  const insert = vi.fn();
  const tx = { select: () => queryResult([{ enabled: false, version: 2 }]), insert };
  const db = { transaction: (run: (executor: unknown) => Promise<unknown>) => run(tx) };

  await expect(new TokensService(db as unknown as DrizzleDB).issueRefreshToken(31n, undefined, null, 1)).rejects.toMatchObject({
    response: { code: 'REFRESH_INVALID' },
  });

  expect(insert).not.toHaveBeenCalled();
});

it('rejects a refresh token deleted between lookup and locking without issuing a replacement', async () => {
  const insert = vi.fn();
  const select = vi.fn()
    .mockReturnValueOnce(queryResult([{ Id: 7n, UserId: 31n, SsoVersion: null }]))
    .mockReturnValueOnce(queryResult([{ id: 31n }]))
    .mockReturnValueOnce(queryResult([]));
  const tx = { select, insert };
  const db = { transaction: (run: (executor: unknown) => Promise<unknown>) => run(tx) };

  await expect(new TokensService(db as unknown as DrizzleDB).rotate('deleted-refresh-token')).rejects.toMatchObject({
    response: { code: 'REFRESH_INVALID' },
  });

  expect(insert).not.toHaveBeenCalled();
});
