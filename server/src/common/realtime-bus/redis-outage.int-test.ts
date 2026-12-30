import type { AddressInfo } from 'node:net';
import { Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Server } from 'socket.io';
import { io, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { redisGate, type RedisGate } from '../../test/redis-gate';
import { REALTIME_NAMESPACE } from './realtime-bus.types';
import { RealtimeEmitterService } from './realtime-emitter.service';
import { RedisIoAdapter } from './redis-io.adapter';

const ROOM = 'tracking';
const EVENT = 'gps:batch';

@Module({})
class EmptyModule {}

let gate: RedisGate;
let closers: (() => Promise<unknown> | void)[];
let unhandled: unknown[];
const recordUnhandled = (reason: unknown) => unhandled.push(reason);

const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

async function startApi(redisUrl: string, beforeServing: () => void = () => undefined) {
  vi.stubEnv('REDIS_URL', redisUrl);
  const app: INestApplication = await NestFactory.create(EmptyModule, { logger: false });
  const adapter = new RedisIoAdapter(app);
  const connected = await adapter.connect();
  beforeServing();
  const server = adapter.createIOServer(0) as Server;
  const joined = new Promise<void>((resolve) => {
    server.of(REALTIME_NAMESPACE).on('connection', (socket) => {
      void socket.join(ROOM);
      resolve();
    });
  });
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  const stop = async () => {
    await adapter.close(server as unknown as Parameters<RedisIoAdapter['close']>[0]);
    await app.close();
  };
  closers.push(stop);
  return { connected, server, port, joined, stop };
}

async function startWorker(redisUrl: string): Promise<RealtimeEmitterService> {
  vi.stubEnv('REDIS_URL', redisUrl);
  const worker = new RealtimeEmitterService();
  await worker.onModuleInit();
  closers.push(() => worker.onApplicationShutdown());
  return worker;
}

async function watch(api: Awaited<ReturnType<typeof startApi>>): Promise<unknown[]> {
  const client: Socket = io(`http://127.0.0.1:${api.port}${REALTIME_NAMESPACE}`, { transports: ['websocket'], forceNew: true });
  closers.push(() => void client.disconnect());
  const received: unknown[] = [];
  client.on(EVENT, (payload) => received.push(payload));
  await api.joined;
  return received;
}

const sendUntilReceived = async (worker: RealtimeEmitterService, received: unknown[]) =>
  expect
    .poll(
      () => {
        worker.bus?.to(ROOM).emit(EVENT, { points: [] });
        return received.length;
      },
      { timeout: 6_000, interval: 100 },
    )
    .toBeGreaterThan(0);

beforeEach(async () => {
  vi.stubEnv('REDIS_CONNECT_TIMEOUT_MS', '500');
  gate = await redisGate();
  closers = [];
  unhandled = [];
  process.on('unhandledRejection', recordUnhandled);
});

afterEach(async () => {
  for (const close of closers.reverse()) await close();
  await gate.close();
  await settle();
  process.off('unhandledRejection', recordUnhandled);
  vi.unstubAllEnvs();
});

describe('Socket.IO and the worker bus across Redis outages', () => {
  it('a client that connected before Redis was up gets worker events once Redis is up', async () => {
    const redis = process.env.REDIS_URL as string;
    const api = await startApi(gate.url);
    expect(api.connected).toBe(false);
    const received = await watch(api);

    api.server.of(REALTIME_NAMESPACE).to(ROOM).emit(EVENT, { from: 'this api' });
    await expect.poll(() => received).toEqual([{ from: 'this api' }]);

    await gate.open();
    received.length = 0;
    await sendUntilReceived(await startWorker(redis), received);
  });

  it('subscribes again when Redis drops the connection before it confirms the subscription', async () => {
    const redis = process.env.REDIS_URL as string;
    await gate.open();
    const api = await startApi(gate.url, () => gate.dropNextRequest());
    expect(api.connected).toBe(true);
    const received = await watch(api);

    await sendUntilReceived(await startWorker(redis), received);
    expect(unhandled).toEqual([]);
  });

  it('losing Redis while events are on their way does not end the process', async () => {
    await gate.open();
    const api = await startApi(gate.url);
    const worker = await startWorker(gate.url);
    await settle();

    gate.stopAnswering();
    worker.bus?.to(ROOM).emit(EVENT, { points: [] });
    worker.bus?.to(ROOM).disconnectSockets?.(true);
    api.server.of(REALTIME_NAMESPACE).to(ROOM).emit(EVENT, { points: [] });
    await settle();
    await gate.close();
    await settle();

    expect(unhandled).toEqual([]);
  });

  it('shuts down cleanly while Redis is away', async () => {
    await gate.open();
    const api = await startApi(gate.url);
    await settle();
    await gate.close();
    await settle();

    await api.stop();
    closers = [];
    await settle();

    expect(unhandled).toEqual([]);
  });
});
