import { Logger } from '@nestjs/common';
import { afterEach, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../../db/db.types';
import { TokensService } from './tokens.service';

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
