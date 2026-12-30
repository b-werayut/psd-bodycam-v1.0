import type { Logger } from '@nestjs/common';
import { ErrorReply, type RedisClientType } from 'redis';
import { errorMessage } from '../errors/describe-error';

type RedisCall<A extends unknown[], R> = (...args: A) => Promise<R>;

export function socketIoPublisher(client: RedisClientType, logger: Logger): RedisClientType {
  return Object.assign(client, { publish: unawaited(client.publish.bind(client), logger) });
}

export function socketIoSubscriber(client: RedisClientType, logger: Logger): RedisClientType {
  return Object.assign(client, {
    subscribe: unawaited(subscribeWhenReady(client, client.subscribe.bind(client)), logger),
    pSubscribe: unawaited(subscribeWhenReady(client, client.pSubscribe.bind(client)), logger),
    unsubscribe: unawaited(client.unsubscribe.bind(client), logger),
    pUnsubscribe: unawaited(client.pUnsubscribe.bind(client), logger),
  });
}

function unawaited<A extends unknown[], R>(call: RedisCall<A, R>, logger: Logger): RedisCall<A, R | undefined> {
  return async (...args) => {
    try {
      return await call(...args);
    } catch (error) {
      if (error instanceof ErrorReply) logger.error(`Redis refused a Socket.IO command: ${error.message}`);
      else logger.debug(`A Socket.IO command was lost with the Redis connection: ${errorMessage(error)}`);
      return undefined;
    }
  };
}

function subscribeWhenReady<A extends unknown[]>(client: RedisClientType, subscribe: RedisCall<A, void>): RedisCall<A, void> {
  return async (...args) => {
    while (client.isOpen) {
      await untilReady(client);
      try {
        return await subscribe(...args);
      } catch (error) {
        if (error instanceof ErrorReply) throw error;
      }
    }
  };
}

async function untilReady(client: RedisClientType): Promise<void> {
  if (!client.isReady) await new Promise<void>((resolve) => void client.once('ready', resolve));
}
