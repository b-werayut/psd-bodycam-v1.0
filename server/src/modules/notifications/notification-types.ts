export const NOTIFICATION_TYPE = { TEAM_JOB_CREATED: 1 } as const;

export const PUSH_STATUS = { PENDING: 1, SENT: 2, FAILED: 3, SKIPPED: 4 } as const;

export type NotificationTypeName = 'team-job-created';

export const NOTIFICATION_TYPE_NAME: Record<number, NotificationTypeName> = {
  [NOTIFICATION_TYPE.TEAM_JOB_CREATED]: 'team-job-created',
};

export const NOTIFICATION_NEW = 'notification:new';

export type NotificationNewEvent = { notificationId: string; type: NotificationTypeName; workOrderId: string };

export type RecordedNotification = { id: bigint; userId: bigint; workOrderId: bigint };
