import { NestFactory } from '@nestjs/core';
import { afterEach, expect, it, vi } from 'vitest';
import { DbModule } from './db.module';

afterEach(() => vi.unstubAllEnvs());

it.each([undefined, '', '  '])('refuses to start when DATABASE_URL is %j', async (url) => {
  vi.stubEnv('DATABASE_URL', url);
  await expect(NestFactory.createApplicationContext(DbModule, { logger: false, abortOnError: false })).rejects.toThrow('DATABASE_URL is not set');
});
