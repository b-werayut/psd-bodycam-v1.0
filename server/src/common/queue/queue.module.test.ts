import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOOKING_INBOX_QUEUE, EVIDENCE_EXPORT_QUEUE, NOTIFICATION_PUSH_QUEUE, QueueModule } from './queue.module';

@Module({ imports: [QueueModule] })
class QueueTestModule {}

type SlowRedis = { url: string; firstCommand: Promise<void>; server: Server };

async function slowRedis(replyDelayMs: number, closeDelayMs: number): Promise<SlowRedis> {
  let onFirstCommand = () => undefined as void;
  const firstCommand = new Promise<void>((resolve) => (onFirstCommand = resolve));
  const sockets = new Set<Socket>();
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('data', (chunk) => {
      onFirstCommand();
      const commands = chunk
        .toString()
        .split('\r\n')
        .filter((line) => /^\*\d+$/.test(line)).length;
      setTimeout(() => {
        if (socket.writable) socket.write('+OK\r\n'.repeat(commands));
      }, replyDelayMs);
    });
    socket.on('end', () => setTimeout(() => socket.destroy(), closeDelayMs));
  });
  server.on('close', () => sockets.forEach((socket) => socket.destroy()));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `redis://127.0.0.1:${port}`, firstCommand, server };
}

describe('QueueModule shutdown', () => {
  const previousRedisUrl = process.env.REDIS_URL;
  let redis: SlowRedis | undefined;

  afterEach(async () => {
    process.env.REDIS_URL = previousRedisUrl;
    await new Promise((resolve) => redis?.server.close(resolve) ?? resolve(undefined));
  });

  it('a shutdown while the shared connection is still in its handshake leaves no unhandled rejection', async () => {
    redis = await slowRedis(150, 150);
    process.env.REDIS_URL = redis.url;
    const unhandled: unknown[] = [];
    const record = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', record);
    try {
      const app = await NestFactory.createApplicationContext(QueueTestModule, { logger: false });
      await redis.firstCommand;
      await app.close();
      await new Promise((resolve) => setTimeout(resolve, 600));
    } finally {
      process.off('unhandledRejection', record);
    }

    expect(unhandled).toEqual([]);
  });
});

it.each([undefined, '   '])('starts with disabled queues when REDIS_URL is %j', async (url) => {
  vi.stubEnv('REDIS_URL', url);
  try {
    const app = await NestFactory.createApplicationContext(QueueTestModule, { logger: false });
    try {
      for (const token of [BOOKING_INBOX_QUEUE, EVIDENCE_EXPORT_QUEUE, NOTIFICATION_PUSH_QUEUE]) {
        expect(app.get(token)).toBeNull();
      }
    } finally {
      await app.close();
    }
  } finally {
    vi.unstubAllEnvs();
  }
});
