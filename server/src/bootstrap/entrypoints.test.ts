import { NestFactory } from '@nestjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../app.module';
import { RedisIoAdapter } from '../common/realtime-bus/redis-io.adapter';
import { guardMigrationsOrExit } from '../db/assert-migrations';
import { createInitialAdminFromEnvOrExit } from '../db/initial-admin-boot';
import { WorkerModule } from '../worker.module';
import { configureApp } from './configure-app';

vi.mock('dotenv/config', () => ({}));
vi.mock('../app.module', () => ({ AppModule: class AppModule {} }));
vi.mock('../worker.module', () => ({ WorkerModule: { forRoles: vi.fn() } }));
vi.mock('@nestjs/core', () => ({ NestFactory: { create: vi.fn(), createApplicationContext: vi.fn() } }));
vi.mock('nestjs-pino', () => ({ Logger: class Logger {} }));
vi.mock('./configure-app', () => ({ configureApp: vi.fn() }));
vi.mock('../db/assert-migrations', () => ({ guardMigrationsOrExit: vi.fn() }));
vi.mock('../db/initial-admin-boot', () => ({ createInitialAdminFromEnvOrExit: vi.fn() }));
vi.mock('../common/realtime-bus/redis-io.adapter', () => ({ RedisIoAdapter: vi.fn() }));

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.mocked(guardMigrationsOrExit).mockResolvedValue(undefined);
  vi.mocked(createInitialAdminFromEnvOrExit).mockResolvedValue(undefined);
  vi.mocked(configureApp).mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllEnvs());

describe('API entrypoint', () => {
  it.each([[undefined, 3000], ['5050', '5050']])('prepares the API and listens on the expected port for PORT=%s', async (env, port) => {
    vi.stubEnv('PORT', env);
    const logger = {};
    const app = {
      get: vi.fn().mockReturnValue(logger), useLogger: vi.fn(), useWebSocketAdapter: vi.fn(),
      enableShutdownHooks: vi.fn(), listen: vi.fn().mockResolvedValue(undefined),
    };
    const connect = vi.fn().mockResolvedValue(true);
    vi.mocked(RedisIoAdapter).mockImplementation(function () { return { connect } as unknown as RedisIoAdapter; });
    vi.mocked(NestFactory.create).mockResolvedValue(app as unknown as Awaited<ReturnType<typeof NestFactory.create>>);

    await import('../main.api');
    await vi.waitFor(() => expect(app.listen).toHaveBeenCalledWith(port));

    expect(vi.mocked(guardMigrationsOrExit).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(createInitialAdminFromEnvOrExit).mock.invocationCallOrder[0]);
    expect(vi.mocked(createInitialAdminFromEnvOrExit).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(NestFactory.create).mock.invocationCallOrder[0]);
    expect(NestFactory.create).toHaveBeenCalledWith(AppModule, { rawBody: true, bufferLogs: true });
    expect(app.useLogger).toHaveBeenCalledWith(logger);
    expect(configureApp).toHaveBeenCalledWith(app);
    expect(RedisIoAdapter).toHaveBeenCalledWith(app);
    expect(app.useWebSocketAdapter).toHaveBeenCalledWith({ connect });
    expect(connect.mock.invocationCallOrder[0]).toBeLessThan(app.useWebSocketAdapter.mock.invocationCallOrder[0]);
    expect(app.enableShutdownHooks.mock.invocationCallOrder[0]).toBeLessThan(app.listen.mock.invocationCallOrder[0]);
  });
});

describe('worker entrypoint', () => {
  it('checks migrations before creating the context for the configured roles', async () => {
    vi.stubEnv('WORKER_ROLES', 'tracking,media');
    const module = { module: class TestWorkerModule {} };
    const app = { enableShutdownHooks: vi.fn() };
    vi.mocked(WorkerModule.forRoles).mockReturnValue(module);
    vi.mocked(NestFactory.createApplicationContext).mockResolvedValue(
      app as unknown as Awaited<ReturnType<typeof NestFactory.createApplicationContext>>,
    );

    await import('../main.worker');
    await vi.waitFor(() => expect(app.enableShutdownHooks).toHaveBeenCalledOnce());

    expect(WorkerModule.forRoles).toHaveBeenCalledWith(['tracking', 'media']);
    expect(vi.mocked(guardMigrationsOrExit).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(NestFactory.createApplicationContext).mock.invocationCallOrder[0]);
    expect(NestFactory.createApplicationContext).toHaveBeenCalledWith(module);
  });
});
