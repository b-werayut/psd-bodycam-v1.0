import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { Emitter } from '@socket.io/redis-emitter';
import { createClient, type RedisClientType } from 'redis';
import { redactUrl } from '../config/redact-url';
import { closeRedis, connectWithDeadline, redisUrl } from '../redis/redis-connect';
import { REALTIME_NAMESPACE, REALTIME_REDIS_KEY, type BroadcastBus } from './realtime-bus.types';
import { socketIoPublisher } from './socket-io-redis';

@Injectable()
export class RealtimeEmitterService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(RealtimeEmitterService.name);
  private client: RedisClientType | null = null;
  private emitter: BroadcastBus | null = null;

  get bus(): BroadcastBus | null {
    return this.emitter;
  }

  async onModuleInit(): Promise<void> {
    const url = redisUrl();
    if (!url) {
      this.logger.log('REDIS_URL is not set, so this process cannot push realtime events');
      return;
    }

    const client = createClient({ url }) as RedisClientType;
    let warned = false;
    client.on('error', (error: Error) => {
      if (warned) return;
      warned = true;
      this.logger.warn(`Redis connection (realtime emitter) problem: ${error.message}`);
    });
    this.client = client;

    if (await connectWithDeadline(client)) {
      this.use(client);
      return;
    }
    this.logger.error(`Cannot connect to Redis yet (${redactUrl(url)}). Realtime push is off until it connects, data is still written to the DB`);
    client.once('ready', () => {
      warned = false;
      this.use(client);
    });
  }

  async onApplicationShutdown(): Promise<void> {
    if (!this.client) return;
    await closeRedis(this.client);
    this.client = null;
    this.emitter = null;
  }

  private use(client: RedisClientType): void {
    this.emitter = new Emitter(socketIoPublisher(client, this.logger), { key: REALTIME_REDIS_KEY }).of(REALTIME_NAMESPACE);
    this.logger.log(`Realtime push via Redis is ready (namespace ${REALTIME_NAMESPACE})`);
  }
}
