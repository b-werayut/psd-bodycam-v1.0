import { Logger, type INestApplication } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient, type RedisClientType } from 'redis';
import type { ServerOptions } from 'socket.io';
import { redactUrl } from '../config/redact-url';
import { closeRedis, connectWithDeadline, redisUrl } from '../redis/redis-connect';
import { REALTIME_REDIS_KEY } from './realtime-bus.types';
import { socketIoPublisher, socketIoSubscriber } from './socket-io-redis';

export class RedisIoAdapter extends IoAdapter {
  private static readonly logger = new Logger(RedisIoAdapter.name);
  private adapterConstructor: ReturnType<typeof createAdapter> | null = null;
  private clients: RedisClientType[] = [];

  constructor(app: INestApplication) {
    super(app);
  }

  async connect(): Promise<boolean> {
    const url = redisUrl();
    if (!url) {
      RedisIoAdapter.logger.warn('REDIS_URL is not set, so Socket.IO uses the in-memory adapter and events from the worker will not reach users');
      return false;
    }

    const pubClient = createClient({ url }) as RedisClientType;
    const subClient = pubClient.duplicate() as RedisClientType;
    const warned = new Set<RedisClientType>();
    for (const client of [pubClient, subClient]) {
      client.on('error', (error: Error) => {
        if (warned.has(client)) return;
        warned.add(client);
        RedisIoAdapter.logger.warn(`Redis connection (Socket.IO) problem: ${error.message}`);
      });
    }
    this.clients = [pubClient, subClient];
    this.adapterConstructor = createAdapter(
      socketIoPublisher(pubClient, RedisIoAdapter.logger),
      socketIoSubscriber(subClient, RedisIoAdapter.logger),
      { key: REALTIME_REDIS_KEY },
    );

    const connected = await Promise.all([connectWithDeadline(pubClient), connectWithDeadline(subClient)]);
    if (connected.every(Boolean)) {
      RedisIoAdapter.logger.log('Socket.IO is connected to Redis, so it receives worker events and can scale out');
      return true;
    }

    RedisIoAdapter.logger.warn(
      `Cannot connect to Redis yet (${redactUrl(url)}). Events from the worker will reach users once it connects`,
    );
    subClient.once('ready', () => RedisIoAdapter.logger.log('Redis connected, so Socket.IO receives worker events'));
    return false;
  }

  createIOServer(port: number, options?: ServerOptions): unknown {
    return super.createIOServer(port, this.adapterConstructor ? { ...options, adapter: this.adapterConstructor } : options);
  }

  async close(server: Parameters<IoAdapter['close']>[0]): Promise<void> {
    await super.close(server);
    await Promise.all(this.clients.map((client) => closeRedis(client)));
    this.clients = [];
  }
}
