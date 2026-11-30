import IORedis from 'ioredis';
import { databaseName } from '../redis/cache-key';

export const BOOKING_INBOX = 'booking-inbox';

export type BookingInboxJob = { inboxId: string };

export const EVIDENCE_EXPORT = 'evidence-export';

export type EvidenceExportJob = { exportId: string };

export function queuePrefix(env: Record<string, string | undefined> = process.env): string {
  return `bq-${databaseName(env) ?? 'default'}`;
}

export function queueConnection(url: string, role: 'producer' | 'worker'): IORedis {
  return new IORedis(url, {
    maxRetriesPerRequest: null,
    ...(role === 'producer' ? { enableOfflineQueue: false } : {}),
  });
}
