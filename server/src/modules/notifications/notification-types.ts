import { isBigIntId } from '../../common/pipes/bigint-id';
import { isRecord } from '../../common/validation/record';

export const NOTIFICATION_TYPE = { TEAM_JOB_CREATED: 1 } as const;

export const PUSH_STATUS = { PENDING: 1, SENT: 2, FAILED: 3, SKIPPED: 4 } as const;

export type NotificationTypeName = 'team-job-created';

export const NOTIFICATION_TYPE_NAME: Record<number, NotificationTypeName> = {
  [NOTIFICATION_TYPE.TEAM_JOB_CREATED]: 'team-job-created',
};

export const NOTIFICATION_NEW = 'notification:new';

export type NotificationNewEvent = { notificationId: string; type: NotificationTypeName; workOrderId: string };

export type RecordedNotification = { id: bigint; userId: bigint; workOrderId: bigint };

export type NotificationData = { workOrderId?: string };

export function parseNotificationData(raw: unknown): NotificationData {
  if (!isRecord(raw)) return {};
  const value = raw.workOrderId;
  const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  return isBigIntId(id) && BigInt(id) > 0n ? { workOrderId: id } : {};
}
