import 'reflect-metadata';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureApp } from './configure-app';

@Module({})
class EmptyModule {}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('configureApp', () => {
  it('logs a refused TRUST_PROXY and keeps trusting only the loopback proxy', async () => {
    vi.stubEnv('TRUST_PROXY', '*');
    vi.stubEnv('SWAGGER_ENABLED', 'false');
    const error = vi.spyOn(Logger, 'error').mockImplementation(() => undefined);
    const app = await NestFactory.create<NestExpressApplication>(EmptyModule, { logger: false });
    try {
      await configureApp(app);

      expect(error).toHaveBeenCalledWith(expect.stringContaining("TRUST_PROXY='*' is not allowed"), 'Bootstrap');
      expect(app.getHttpAdapter().getInstance().get('trust proxy')).toBe('loopback');
    } finally {
      await app.close();
    }
  });
});
