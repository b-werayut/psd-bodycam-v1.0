import { isBigIntId } from '../../common/pipes/bigint-id';
import { isRecord } from '../../common/validation/record';
import type { NotificationId, UserId, WorkOrderId } from '../../db/ids';

export const NOTIFICATION_TYPE = { TEAM_JOB_CREATED: 1, SECURITY_NOTICE: 2 } as const;

export const PUSH_STATUS = { PENDING: 1, SENT: 2, FAILED: 3, SKIPPED: 4 } as const;

export type NotificationTypeName = 'team-job-created' | 'security-notice';

const NOTIFICATION_TYPE_NAME: Record<number, NotificationTypeName> = {
  [NOTIFICATION_TYPE.TEAM_JOB_CREATED]: 'team-job-created',
  [NOTIFICATION_TYPE.SECURITY_NOTICE]: 'security-notice',
};

export function notificationTypeName(type: number): NotificationTypeName {
  return NOTIFICATION_TYPE_NAME[type] ?? 'team-job-created';
}

export const SECURITY_EVENTS = ['device-bound', 'pin-changed', 'pin-reset', 'password-reset', 'biometric-enabled'] as const;

export type SecurityEvent = (typeof SECURITY_EVENTS)[number];

export const NOTIFICATION_NEW = 'notification:new';

export type NotificationNewEvent =
  | { notificationId: string; type: 'team-job-created'; workOrderId: string }
  | { notificationId: string; type: 'security-notice'; event: SecurityEvent };

export type RecordedNotification = { id: NotificationId; userId: UserId; workOrderId: WorkOrderId };

export type NotificationData = { workOrderId?: string; event?: SecurityEvent; deviceId?: string };

function positiveId(value: unknown): string | undefined {
  const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  return isBigIntId(id) && BigInt(id) > 0n ? id : undefined;
}

export function parseNotificationData(raw: unknown): NotificationData {
  if (!isRecord(raw)) return {};
  const data: NotificationData = {};
  const workOrderId = positiveId(raw.workOrderId);
  if (workOrderId) data.workOrderId = workOrderId;
  const deviceId = positiveId(raw.deviceId);
  if (deviceId) data.deviceId = deviceId;
  const event = SECURITY_EVENTS.find((known) => known === raw.event);
  if (event) data.event = event;
  return data;
}
