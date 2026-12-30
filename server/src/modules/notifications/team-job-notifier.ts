import { Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, lte, sql } from 'drizzle-orm';
import { teamLeadersHold } from '../../common/auth/team-leader-grants';
import type { DrizzleTx } from '../../db/db.types';
import { BookingJobs, Notifications, Roles, TeamMembers, Users, WorkOrders } from '../../db/schema';
import type { WorkOrderChange } from '../work-orders/work-order-writer.service';
import { NOTIFICATION_TYPE, PUSH_STATUS, type RecordedNotification } from './notification-types';
import { teamJobMessage } from './team-job-message';
import type { UserId } from '../../db/ids';

const ANNOUNCED_STATUSES = new Set<number>([1, 6]);
const LEADER = 1;
const ACTIVE = 1;

@Injectable()
export class TeamJobNotifier {
  async record(tx: DrizzleTx, change: WorkOrderChange): Promise<RecordedNotification[]> {
    if (change.change !== 'created' || !ANNOUNCED_STATUSES.has(change.status)) return [];
    if (!(await teamLeadersHold(tx, 'notifications:read'))) return [];

    const recipients = await this.recipients(tx, change);
    if (!recipients.length) return [];

    const [job] = await tx
      .select({ workOrderNo: WorkOrders.WorkOrderNo, title: WorkOrders.Title, plannedStartAt: BookingJobs.PlannedStartAt })
      .from(WorkOrders)
      .innerJoin(BookingJobs, eq(BookingJobs.Id, WorkOrders.BookingJobId))
      .where(eq(WorkOrders.Id, change.workOrderId));
    if (!job) return [];

    const message = teamJobMessage(job);
    const rows = await tx
      .insert(Notifications)
      .values(
        recipients.map((userId) => ({
          UserId: userId,
          NotificationType: NOTIFICATION_TYPE.TEAM_JOB_CREATED,
          Title: message.title,
          Body: message.body,
          Data: { workOrderId: String(change.workOrderId) },
          PushStatus: PUSH_STATUS.PENDING,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: Notifications.Id, userId: Notifications.UserId });
    return rows.map((r) => ({ id: r.id, userId: r.userId, workOrderId: change.workOrderId }));
  }

  private async recipients(tx: DrizzleTx, change: WorkOrderChange): Promise<UserId[]> {
    const candidates = new Set<UserId>();
    if (change.leaderUserId !== null) candidates.add(change.leaderUserId);
    if (change.teamId !== null) {
      const leaders = await tx
        .select({ userId: TeamMembers.UserId })
        .from(TeamMembers)
        .where(
          and(
            eq(TeamMembers.TeamId, change.teamId),
            eq(TeamMembers.Role, LEADER),
            isNull(TeamMembers.ValidTo),
            lte(TeamMembers.ValidFrom, sql`now()`),
          ),
        );
      for (const l of leaders) candidates.add(l.userId);
    }
    if (!candidates.size) return [];

    const users = await tx
      .select({ id: Users.Id })
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(
        and(
          inArray(Users.Id, [...candidates]),
          eq(Roles.Code, 'TEAM_LEADER'),
          eq(Users.Status, ACTIVE),
          eq(Users.IsDeleted, false),
        ),
      )
      .orderBy(Users.Id);
    return users.map((u) => u.id);
  }
}
