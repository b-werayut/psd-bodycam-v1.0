import { Global, Inject, Injectable, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type IORedis from 'ioredis';
import {
  BOOKING_INBOX,
  EVIDENCE_EXPORT,
  GPS_EXPORT,
  NOTIFICATION_PUSH,
  producerQueue,
  queueConnection,
  type BookingInboxJob,
  type EvidenceExportJob,
  type GpsExportJob,
  type NotificationPushJob,
} from './queue.constants';

export const BOOKING_INBOX_QUEUE = Symbol('BOOKING_INBOX_QUEUE');
export const EVIDENCE_EXPORT_QUEUE = Symbol('EVIDENCE_EXPORT_QUEUE');
export const GPS_EXPORT_QUEUE = Symbol('GPS_EXPORT_QUEUE');
export const NOTIFICATION_PUSH_QUEUE = Symbol('NOTIFICATION_PUSH_QUEUE');
const QUEUE_CONNECTION = Symbol('QUEUE_CONNECTION');

const warnQueueError = (name: string) => (error: Error) =>
  new Logger('Queue').warn(`${name} queue: ${error.message}`);

@Injectable()
class QueueLifecycle implements OnApplicationShutdown {
  constructor(@Inject(QUEUE_CONNECTION) private readonly connection: IORedis | null) {}

  onApplicationShutdown(): void {
    this.connection?.disconnect();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: QUEUE_CONNECTION,
      useFactory: (): IORedis | null => {
        const url = (process.env.REDIS_URL ?? '').trim();
        if (!url) return null;
        const connection = queueConnection(url, 'producer');
        connection.on('error', (err) => new Logger('Queue').warn(`Redis queue connection: ${err.message}`));
        return connection;
      },
    },
    {
      provide: BOOKING_INBOX_QUEUE,
      inject: [QUEUE_CONNECTION],
      useFactory: (connection: IORedis | null): Queue<BookingInboxJob> | null =>
        connection ? producerQueue<BookingInboxJob>(BOOKING_INBOX, connection, warnQueueError(BOOKING_INBOX)) : null,
    },
    {
      provide: EVIDENCE_EXPORT_QUEUE,
      inject: [QUEUE_CONNECTION],
      useFactory: (connection: IORedis | null): Queue<EvidenceExportJob> | null =>
        connection
          ? producerQueue<EvidenceExportJob>(EVIDENCE_EXPORT, connection, warnQueueError(EVIDENCE_EXPORT), {
              defaultJobOptions: { attempts: 1, removeOnComplete: true, removeOnFail: true },
            })
          : null,
    },
    {
      provide: GPS_EXPORT_QUEUE,
      inject: [QUEUE_CONNECTION],
      useFactory: (connection: IORedis | null): Queue<GpsExportJob> | null =>
        connection
          ? producerQueue<GpsExportJob>(GPS_EXPORT, connection, warnQueueError(GPS_EXPORT), {
              defaultJobOptions: { attempts: 1, removeOnComplete: true, removeOnFail: true },
            })
          : null,
    },
    {
      provide: NOTIFICATION_PUSH_QUEUE,
      inject: [QUEUE_CONNECTION],
      useFactory: (connection: IORedis | null): Queue<NotificationPushJob> | null =>
        connection
          ? producerQueue<NotificationPushJob>(NOTIFICATION_PUSH, connection, warnQueueError(NOTIFICATION_PUSH), {
              defaultJobOptions: { attempts: 1, removeOnComplete: true, removeOnFail: true },
            })
          : null,
    },
    QueueLifecycle,
  ],
  exports: [BOOKING_INBOX_QUEUE, EVIDENCE_EXPORT_QUEUE, GPS_EXPORT_QUEUE, NOTIFICATION_PUSH_QUEUE],
})
export class QueueModule {}
