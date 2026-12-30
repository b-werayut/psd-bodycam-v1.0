import { Queue, type QueueOptions } from 'bullmq';
import IORedis from 'ioredis';
import { databaseName } from '../redis/cache-key';
import type { AuthCodeRequestId, NotificationId } from '../../db/ids';

export const ENQUEUE_LIMIT_MS = 1_000;

export const BOOKING_INBOX = 'booking-inbox';

export type BookingInboxJob = { inboxId: string };

export const EVIDENCE_EXPORT = 'evidence-export';

export type EvidenceExportJob = { exportId: string };

export const GPS_EXPORT = 'gps-export';

export type GpsExportJob = { exportId: string };

export function gpsExportJobId(id: bigint | string): string {
  return `${GPS_EXPORT}-${id}`;
}

export const NOTIFICATION_PUSH = 'notification-push';

export type NotificationPushJob = { notificationId: string } | { authCodeRequestId: string };

export function notificationPushJobId(notificationId: NotificationId | string): string {
  return `${NOTIFICATION_PUSH}-${notificationId}`;
}

export function authCodePushJobId(requestId: AuthCodeRequestId | string): string {
  return `auth-code-push-${requestId}`;
}

export function queuePrefix(env: Record<string, string | undefined> = process.env): string {
  return `bq-${databaseName(env) ?? 'default'}`;
}

export function queueConnection(url: string, role: 'producer' | 'worker'): IORedis {
  return new IORedis(url, {
    maxRetriesPerRequest: null,
    ...(role === 'producer' ? { enableOfflineQueue: false } : {}),
  });
}

export function producerQueue<T>(
  name: string,
  connection: IORedis,
  onError: (error: Error) => void,
  options: Omit<QueueOptions, 'connection' | 'prefix'> = {},
): Queue<T> {
  const queue = new Queue<T>(name, { ...options, connection, prefix: queuePrefix() });
  queue.on('error', onError);
  return queue;
}
