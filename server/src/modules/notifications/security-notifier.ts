import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { Queue } from 'bullmq';
import {
  ENQUEUE_LIMIT_MS,
  NOTIFICATION_PUSH,
  notificationPushJobId,
  type NotificationPushJob,
} from '../../common/queue/queue.constants';
import { NOTIFICATION_PUSH_QUEUE } from '../../common/queue/queue.module';
import { withinTime } from '../../common/time-limit';
import type { DrizzleTx } from '../../db/db.types';
import { Notifications } from '../../db/schema';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { userRoom } from '../realtime/realtime-rooms';
import { emitUsersChanged } from '../users/user-events';
import {
  NOTIFICATION_NEW,
  NOTIFICATION_TYPE,
  PUSH_STATUS,
  type NotificationNewEvent,
  type SecurityEvent,
} from './notification-types';
import { errorMessage } from '../../common/errors/describe-error';
import { firstRow } from '../../common/validation/present';
import type { NotificationId, UserDeviceId, UserId } from '../../db/ids';

export type SecurityNotice = { id: NotificationId; userId: UserId; event: SecurityEvent };

const WHAT_HAPPENED: Record<SecurityEvent, string> = {
  'device-bound': 'มีการผูกเครื่องใหม่กับบัญชีของคุณ',
  'pin-changed': 'มีการเปลี่ยน PIN',
  'pin-reset': 'มีการตั้ง PIN ใหม่',
  'password-reset': 'มีการตั้งรหัสผ่านใหม่',
  'biometric-enabled': 'มีการเปิดใช้หรือเปลี่ยน key สำหรับเข้าแอปด้วย biometric',
};

export function securityNoticeMessage(event: SecurityEvent): { title: string; body: string } {
  return { title: 'ความปลอดภัยของบัญชี', body: `${WHAT_HAPPENED[event]} ถ้าไม่ใช่คุณ กดยกเลิกเครื่องนั้นทันที` };
}

@Injectable()
export class SecurityNotifier {
  private readonly logger = new Logger(SecurityNotifier.name);

  constructor(
    @Optional() @Inject(NOTIFICATION_PUSH_QUEUE) private readonly pushQueue: Queue<NotificationPushJob> | null,
    @Optional() @Inject(RealtimeGateway) private readonly realtime: RealtimeGateway | null,
  ) {}

  async record(tx: DrizzleTx, userId: UserId, event: SecurityEvent, actingDeviceId: UserDeviceId | null): Promise<SecurityNotice> {
    const message = securityNoticeMessage(event);
    const row = firstRow(await tx
      .insert(Notifications)
      .values({
        UserId: userId,
        NotificationType: NOTIFICATION_TYPE.SECURITY_NOTICE,
        Title: message.title,
        Body: message.body,
        Data: actingDeviceId === null ? { event } : { event, deviceId: String(actingDeviceId) },
        PushStatus: PUSH_STATUS.PENDING,
      })
      .returning({ id: Notifications.Id }));
    return { id: row.id, userId, event };
  }

  async publish(notices: SecurityNotice[]): Promise<void> {
    if (notices.length > 0) emitUsersChanged(this.realtime);
    for (const notice of notices) {
      const notificationId = String(notice.id);
      const options = { jobId: notificationPushJobId(notice.id) };
      try {
        if (this.pushQueue) await withinTime(ENQUEUE_LIMIT_MS, this.pushQueue.add(NOTIFICATION_PUSH, { notificationId }, options));
      } catch (err) {
        this.logger.warn(`Failed to queue push for notification ${notificationId}, the sweep will send it: ${errorMessage(err)}`);
      }
      try {
        const payload: NotificationNewEvent = { notificationId, type: 'security-notice', event: notice.event };
        this.realtime?.bus?.to(userRoom(notice.userId)).emit(NOTIFICATION_NEW, payload);
      } catch (err) {
        this.logger.warn(`Failed to push ${NOTIFICATION_NEW} for notification ${notificationId}: ${errorMessage(err)}`);
      }
    }
  }
}
