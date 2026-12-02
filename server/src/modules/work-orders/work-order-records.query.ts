import { eq } from 'drizzle-orm';
import type { DrizzleDB } from '../../db/db.types';
import { BookingJobs, Teams, Users, WorkOrders } from '../../db/schema';

const recordColumns = {
  id: WorkOrders.Id,
  workOrderNo: WorkOrders.WorkOrderNo,
  title: WorkOrders.Title,
  status: WorkOrders.Status,
  closeReason: WorkOrders.CloseReason,
  needsReview: WorkOrders.NeedsReview,
  reviewReasons: WorkOrders.ReviewReasons,
  note: WorkOrders.Note,
  openedAt: WorkOrders.OpenedAt,
  closedAt: WorkOrders.ClosedAt,
  rowVersion: WorkOrders.RowVersion,
  teamId: Teams.Id,
  teamCode: Teams.Code,
  teamName: Teams.Name,
  leaderId: Users.Id,
  leaderFirstName: Users.FirstName,
  leaderLastName: Users.LastName,
  jobId: BookingJobs.Id,
  sourceSystem: BookingJobs.SourceSystem,
  externalJobId: BookingJobs.ExternalJobId,
  externalJobNo: BookingJobs.ExternalJobNo,
  doNo: BookingJobs.DoNo,
  shNo: BookingJobs.ShNo,
  jobStatus: BookingJobs.Status,
  rawStatus: BookingJobs.RawStatus,
  plannedStartAt: BookingJobs.PlannedStartAt,
  plannedEndAt: BookingJobs.PlannedEndAt,
  scheduledDate: BookingJobs.ScheduledDate,
  checkInAt: BookingJobs.BookingCheckInAt,
  checkOutAt: BookingJobs.BookingCheckOutAt,
  deviceRefs: BookingJobs.DeviceRefs,
  siteName: BookingJobs.SiteName,
  siteAddress: BookingJobs.SiteAddress,
  siteLat: BookingJobs.SiteLat,
  siteLng: BookingJobs.SiteLng,
  lastSyncedAt: BookingJobs.LastSyncedAt,
} as const;

export function selectWorkOrderRecords(db: DrizzleDB) {
  return db
    .select(recordColumns)
    .from(WorkOrders)
    .innerJoin(BookingJobs, eq(BookingJobs.Id, WorkOrders.BookingJobId))
    .leftJoin(Teams, eq(Teams.Id, WorkOrders.TeamId))
    .leftJoin(Users, eq(Users.Id, WorkOrders.LeaderUserId));
}
