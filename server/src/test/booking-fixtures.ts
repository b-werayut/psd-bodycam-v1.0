import { randomUUID } from 'node:crypto';
import type { Queue } from 'bullmq';
import type { NotificationPushJob } from '../common/queue/queue.constants';
import type { DrizzleDB } from '../db/db.types';
import type { InboundJobV1 } from '../modules/booking-integration/inbound/inbound-body';
import { BookingInboxProcessor } from '../modules/booking-integration/processing/booking-inbox.processor';
import { BookingProjectionService } from '../modules/booking-integration/projection/booking-projection.service';
import { TeamJobNotifier } from '../modules/notifications/team-job-notifier';
import type { RealtimeGateway } from '../modules/realtime/realtime.gateway';
import { WorkOrderWriter } from '../modules/work-orders/work-order-writer.service';
import { recordingGateway, type TestSql } from './int-helpers';

let seq = 0;

export function bookingProcessor(
  db: DrizzleDB,
  gateway?: RealtimeGateway,
  pushQueue: Queue<NotificationPushJob> | null = null,
  writer: WorkOrderWriter = new WorkOrderWriter(),
): BookingInboxProcessor {
  return new BookingInboxProcessor(
    db,
    new BookingProjectionService(),
    writer,
    gateway ?? (recordingGateway().gateway as unknown as RealtimeGateway),
    new TeamJobNotifier(),
    pushQueue,
  );
}

export async function ingestJob(
  sql: TestSql,
  db: DrizzleDB,
  prefix: string,
  job: Partial<InboundJobV1> & { jobId: string },
  now: Date,
  gateway?: RealtimeGateway,
): Promise<string> {
  const [row] = await sql`
    insert into "IntegrationInbox" ("Source", "ExternalEventId", "EventType", "Channel", "Payload", "Status", "Attempts")
    values ('BOOKING', ${`${prefix}evt-${++seq}-${randomUUID()}`}, 'job.updated', 1,
            ${JSON.stringify({ eventType: 'job.updated', job: { status: 'NEW', version: 1, ...job } })}::jsonb, 1, 0)
    returning "Id"`;
  const outcome = await bookingProcessor(db, gateway).process(row.Id as bigint, now);
  if (outcome !== 'processed') throw new Error(`ingestJob ${job.jobId}: ${outcome}`);
  const [wo] = await sql`
    select w."Id" from "WorkOrders" w join "BookingJobs" b on b."Id" = w."BookingJobId" where b."ExternalJobId" = ${job.jobId}`;
  return String(wo.Id);
}

export async function cleanupBooking(sql: TestSql, prefix: string): Promise<void> {
  const like = `${prefix}%`;
  const workOrders = sql`
    select w."Id" from "WorkOrders" w join "BookingJobs" b on b."Id" = w."BookingJobId" where b."ExternalJobId" like ${like}`;
  await sql`delete from "Notifications" where "Data"->>'workOrderId' in (select "Id"::text from (${workOrders}) x)`;
  await sql`delete from "WorkOrderEvents" where "WorkOrderId" in (${workOrders})`;
  await sql`update "TrackingSessions" set "WorkOrderId" = null, "MatchState" = 2 where "WorkOrderId" in (${workOrders})`;
  await sql`delete from "WorkOrders" where "BookingJobId" in (select "Id" from "BookingJobs" where "ExternalJobId" like ${like})`;
  await sql`delete from "BookingJobs" where "ExternalJobId" like ${like}`;
  await sql`delete from "IntegrationInbox" where "ExternalEventId" like ${like}`;
  await sql`delete from "TeamMembers" where "TeamId" in (select "Id" from "Teams" where "Code" like ${like})`;
  await sql`delete from "Teams" where "Code" like ${like}`;
}
