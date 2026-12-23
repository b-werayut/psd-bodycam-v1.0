import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, sql, type GetColumnData, type SQL } from 'drizzle-orm';
import { AppException } from '../../common/errors/app-exception';
import { paged } from '../../common/http/paged';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { Notifications } from '../../db/schema';
import type {
  NotificationDto,
  NotificationPageDto,
  ReadAllNotificationsDto,
  ReadNotificationDto,
  UnreadCountDto,
} from './dto/notification.dto';
import type { QueryNotificationsDto } from './dto/query-notifications.dto';
import { notificationTypeName, parseNotificationData } from './notification-types';
import { firstRow } from '../../common/validation/present';
import type { UserId } from '../../db/ids';

const notFound = () => new AppException(404, 'NOTIFICATION_NOT_FOUND', 'ไม่พบการแจ้งเตือน');

const columns = {
  id: Notifications.Id,
  type: Notifications.NotificationType,
  title: Notifications.Title,
  body: Notifications.Body,
  data: Notifications.Data,
  readAt: Notifications.ReadAt,
  createdAt: Notifications.CreatedAt,
};

type NotificationRecord = { [Key in keyof typeof columns]: GetColumnData<(typeof columns)[Key]> };

const toView = (r: NotificationRecord): NotificationDto => ({
  id: String(r.id),
  type: notificationTypeName(r.type),
  title: r.title,
  body: r.body,
  data: parseNotificationData(r.data),
  readAt: r.readAt?.toISOString() ?? null,
  createdAt: r.createdAt.toISOString(),
});

@Injectable()
export class NotificationsService {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  async list(userId: UserId, query: QueryNotificationsDto): Promise<NotificationPageDto> {
    const conditions: SQL[] = [eq(Notifications.UserId, userId)];
    if (query.unreadOnly) conditions.push(isNull(Notifications.ReadAt));
    const where = and(...conditions);

    const { total } = firstRow(await this.db.select({ total: sql<number>`count(*)::int` }).from(Notifications).where(where));
    const rows = await this.db
      .select(columns)
      .from(Notifications)
      .where(where)
      .orderBy(desc(Notifications.CreatedAt), desc(Notifications.Id))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);
    return paged(rows.map(toView), total, query.page, query.pageSize);
  }

  async unreadCount(userId: UserId): Promise<UnreadCountDto> {
    const { count } = firstRow(await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(Notifications)
      .where(and(eq(Notifications.UserId, userId), isNull(Notifications.ReadAt))));
    return { count };
  }

  async markRead(userId: UserId, id: string): Promise<ReadNotificationDto> {
    if (!/^\d{1,18}$/.test(id)) throw notFound();
    const [row] = await this.db
      .update(Notifications)
      .set({ ReadAt: sql`coalesce(${Notifications.ReadAt}, now())` })
      .where(and(eq(Notifications.Id, BigInt(id)), eq(Notifications.UserId, userId)))
      .returning({ id: Notifications.Id, readAt: Notifications.ReadAt });
    if (!row?.readAt) throw notFound();
    return { id: String(row.id), readAt: row.readAt.toISOString() };
  }

  async markAllRead(userId: UserId): Promise<ReadAllNotificationsDto> {
    const rows = await this.db
      .update(Notifications)
      .set({ ReadAt: sql`now()` })
      .where(and(eq(Notifications.UserId, userId), isNull(Notifications.ReadAt)))
      .returning({ id: Notifications.Id });
    return { updated: rows.length };
  }
}
