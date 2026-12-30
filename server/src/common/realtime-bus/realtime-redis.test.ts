import { EventEmitter } from 'node:events';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createClient, ErrorReply } from 'redis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RealtimeEmitterService } from './realtime-emitter.service';
import { RedisIoAdapter } from './redis-io.adapter';

vi.mock('redis', async (importOriginal) => ({ ...(await importOriginal<typeof import('redis')>()), createClient: vi.fn() }));

@Module({})
class EmptyModule {}

const REDIS_URL = 'redis://:redis-secret@127.0.0.1:6380';

function clientAttempt() {
  const client = Object.assign(new EventEmitter(), {
    isOpen: true,
    isReady: false,
    connect: vi.fn(() => new Promise(() => undefined)),
    publish: vi.fn<(channel: string, payload: Uint8Array) => Promise<number>>().mockResolvedValue(0),
    subscribe: vi.fn().mockResolvedValue(undefined),
    pSubscribe: vi.fn().mockResolvedValue(undefined),
    unsubscribe: vi.fn().mockResolvedValue(undefined),
    pUnsubscribe: vi.fn().mockResolvedValue(undefined),
    quit: vi.fn(async () => { client.isOpen = false; }),
    destroy: vi.fn(() => { client.isOpen = false; }),
  });
  return client;
}

beforeEach(() => {
  vi.stubEnv('REDIS_URL', REDIS_URL);
  vi.stubEnv('REDIS_CONNECT_TIMEOUT_MS', '500');
  vi.mocked(createClient).mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('RedisIoAdapter', () => {
  const withServer = async (check: (adapterName: string) => Promise<void> | void, connecting: () => void = () => undefined) => {
    const app = await NestFactory.create(EmptyModule, { logger: false });
    const adapter = new RedisIoAdapter(app);
    const connect = adapter.connect();
    connecting();
    await expect(connect).resolves.toBe(false);
    const server = adapter.createIOServer(0) as Parameters<RedisIoAdapter['close']>[0];
    try {
      await check(server.of('/').adapter.constructor.name);
    } finally {
      await adapter.close(server);
      await app.close();
    }
  };

  it('keeps Socket.IO on the in-memory adapter when Redis is not configured', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.stubEnv('REDIS_URL', undefined);
    await withServer((adapterName) => expect(adapterName).toBe('Adapter'));
    expect(createClient).not.toHaveBeenCalled();
  });

  it('subscribes only once Redis is connected, warns once without the password, and closes both connections', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const subscriber = clientAttempt();
    const publisher = Object.assign(clientAttempt(), { duplicate: () => subscriber });
    vi.mocked(createClient).mockReturnValue(publisher as unknown as ReturnType<typeof createClient>);
    const { pSubscribe, subscribe } = subscriber;

    await withServer(
      async (adapterName) => {
        expect(adapterName).toBe('RedisAdapter');
        expect(pSubscribe).not.toHaveBeenCalled();
        subscriber.isReady = true;
        subscriber.emit('ready');
        await vi.waitFor(() => expect(subscribe).toHaveBeenCalled());
        expect(pSubscribe).toHaveBeenCalled();
        expect(log).toHaveBeenCalledWith('Redis connected, so Socket.IO receives worker events');
        subscriber.isReady = false;
      },
      () => {
        publisher.emit('error', new Error('connection refused'));
        publisher.emit('error', new Error('repeated error'));
      },
    );

    expect(publisher.destroy).toHaveBeenCalledOnce();
    expect(subscriber.destroy).toHaveBeenCalledOnce();
    expect(warn.mock.calls.filter(([message]) => String(message).includes('connection (Socket.IO) problem'))).toHaveLength(1);
    expect(JSON.stringify(warn.mock.calls)).toContain('redis://:***@127.0.0.1:6380');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('redis-secret');
  });

  it('reports a subscription that Redis refuses and does not ask again', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const subscriber = clientAttempt();
    const publisher = Object.assign(clientAttempt(), { duplicate: () => subscriber });
    vi.mocked(createClient).mockReturnValue(publisher as unknown as ReturnType<typeof createClient>);
    const { pSubscribe } = subscriber;
    pSubscribe.mockRejectedValue(new ErrorReply('NOPERM this user has no permissions'));

    await withServer(async () => {
      subscriber.isReady = true;
      subscriber.emit('ready');
      await vi.waitFor(() => expect(error).toHaveBeenCalledWith('Redis refused a Socket.IO command: NOPERM this user has no permissions'));
      expect(pSubscribe).toHaveBeenCalledOnce();
      subscriber.isReady = false;
    });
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
    const { publish } = client;
    vi.mocked(createClient).mockReturnValue(client as unknown as ReturnType<typeof createClient>);
    const emitter = new RealtimeEmitterService();
    const init = emitter.onModuleInit();
    client.emit('error', new Error('connection refused'));
    client.emit('error', new Error('connection refused'));
    await init;

    expect(error).toHaveBeenCalledWith(expect.stringContaining('Realtime push is off until it connects'));
    expect(JSON.stringify(error.mock.calls)).not.toContain('redis-secret');
    expect(warn).toHaveBeenCalledOnce();
    expect(emitter.bus).toBeNull();

    client.isReady = true;
    client.emit('ready');
    emitter.bus?.to('user:31').emit('camera-status-changed');
    expect(publish).toHaveBeenCalledOnce();
    expect(publish.mock.calls[0][0]).toMatch(/socket\.io#\/realtime#user:31#/);
    client.emit('error', new Error('later disconnect'));
    expect(warn).toHaveBeenCalledTimes(2);
    await emitter.onApplicationShutdown();
    expect(client.quit).toHaveBeenCalledOnce();
    expect(emitter.bus).toBeNull();
  });
});
