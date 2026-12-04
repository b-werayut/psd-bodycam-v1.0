import { EventEmitter } from 'node:events';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createClient } from 'redis';
import type { Server } from 'socket.io';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RealtimeEmitterService } from './realtime-emitter.service';
import { RedisIoAdapter } from './redis-io.adapter';

vi.mock('redis', () => ({ createClient: vi.fn() }));

@Module({})
class EmptyModule {}

const REDIS_URL = 'redis://127.0.0.1:6380';

function clientAttempt() {
  const client = Object.assign(new EventEmitter(), {
    isOpen: true,
    isReady: false,
    connect: vi.fn().mockRejectedValue(new Error('connection unavailable')),
    publish: vi.fn<(channel: string, payload: Uint8Array) => Promise<number>>().mockResolvedValue(0),
    quit: vi.fn(async () => { client.isOpen = false; }),
    destroy: vi.fn(() => { client.isOpen = false; }),
  });
  return client;
}

beforeEach(() => {
  vi.stubEnv('REDIS_URL', REDIS_URL);
  vi.mocked(createClient).mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('RedisIoAdapter fallback', () => {
  it.each([false, true])('keeps Socket.IO on the in-memory adapter when Redis cannot be used (configured: %s)', async (configured) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const subscriber = clientAttempt();
    const publisher = Object.assign(clientAttempt(), { duplicate: () => subscriber });
    vi.mocked(createClient).mockReturnValue(publisher as unknown as ReturnType<typeof createClient>);
    if (!configured) vi.stubEnv('REDIS_URL', undefined);

    const app = await NestFactory.create(EmptyModule, { logger: false });
    try {
      const adapter = new RedisIoAdapter(app);
      const connect = adapter.connect();
      if (configured) {
        publisher.emit('error', new Error('connection refused'));
        publisher.emit('error', new Error('repeated error'));
      }
      await expect(connect).resolves.toBe(false);
      const server = adapter.createIOServer(0) as Server;
      try {
        expect(server.of('/').adapter.constructor.name).toBe('Adapter');
      } finally {
        await adapter.close(server);
      }

      if (configured) {
        expect(publisher.destroy).toHaveBeenCalledOnce();
        expect(subscriber.destroy).toHaveBeenCalledOnce();
        expect(warn.mock.calls.filter(([message]) => String(message).includes('connection (Socket.IO) problem'))).toHaveLength(1);
      } else {
        expect(createClient).not.toHaveBeenCalled();
      }
    } finally {
      await app.close();
    }
  });
});

describe('RealtimeEmitterService recovery', () => {
  it('leaves realtime push disabled when Redis is unconfigured', async () => {
    vi.stubEnv('REDIS_URL', undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const emitter = new RealtimeEmitterService();
    await emitter.onModuleInit();
    expect(emitter.bus).toBeNull();
    expect(createClient).not.toHaveBeenCalled();
    await emitter.onApplicationShutdown();
  });

  it('starts broadcasting on Redis recovery, suppresses repeated errors, and clears the bus at shutdown', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const client = clientAttempt();
    vi.mocked(createClient).mockReturnValue(client as unknown as ReturnType<typeof createClient>);
    const emitter = new RealtimeEmitterService();
    const init = emitter.onModuleInit();
    client.emit('error', new Error('connection refused'));
    client.emit('error', new Error('connection refused'));
    await init;

    expect(error).toHaveBeenCalledWith(expect.stringContaining('realtime push is unavailable until it connects'));
    expect(warn).toHaveBeenCalledOnce();
    expect(emitter.bus).toBeNull();

    client.isReady = true;
    client.emit('ready');
    emitter.bus?.to('user:31').emit('camera-status-changed');
    expect(client.publish).toHaveBeenCalledOnce();
    expect(client.publish.mock.calls[0][0]).toMatch(/socket\.io#\/realtime#user:31#/);
    client.emit('error', new Error('later disconnect'));
    expect(warn).toHaveBeenCalledTimes(2);
    await emitter.onApplicationShutdown();
    expect(client.quit).toHaveBeenCalledOnce();
    expect(emitter.bus).toBeNull();
  });
});
