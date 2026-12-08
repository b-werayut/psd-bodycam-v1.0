import { z } from 'zod';

import { pagedSchema } from '../../lib/paged.ts';

const timestamp = z.iso.datetime({ offset: true });
const nullableTimestamp = timestamp.nullable();
const nullableString = z.string().nullable();
const integer = z.number().int();

export const workOrderStatusSchema = z.literal([1, 2, 3, 6]);
export type WorkOrderStatus = z.infer<typeof workOrderStatusSchema>;
export const workOrderCameraStatusSchema = z.enum(['online', 'offline']);
export type WorkOrderCameraStatus = z.infer<typeof workOrderCameraStatusSchema>;

const cameraSchema = z.object({
  deviceRef: z.string(),
  deviceId: nullableString,
  deviceCode: nullableString,
  name: nullableString,
  platformState: z.enum(['online', 'offline', 'unknown']),
  platformStatusFetchedAt: nullableTimestamp,
  fromSession: z.literal(false),
});

const bookingSchema = z.object({
  id: z.string(),
  externalJobNo: nullableString,
  doNo: nullableString,
  shNo: nullableString,
  plannedStartAt: nullableTimestamp,
  plannedEndAt: nullableTimestamp,
});

const bookingSummarySchema = bookingSchema.extend({
  siteName: nullableString,
  detail: z.literal(false),
});

const bookingFullSchema = bookingSchema.extend({
  sourceSystem: z.string(),
  externalJobId: z.string(),
  status: integer,
  rawStatus: nullableString,
  scheduledDate: z.iso.date().nullable(),
  checkInAt: nullableTimestamp,
  checkOutAt: nullableTimestamp,
  deviceRefs: z.array(z.string()),
  site: z.object({
    name: nullableString,
    address: nullableString,
    lat: z.number().nullable(),
    lng: z.number().nullable(),
  }),
  lastSyncedAt: timestamp,
  detail: z.literal(true),
});

const workOrderRowSchema = z.object({
  id: z.string(),
  workOrderNo: z.string(),
  title: z.string(),
  status: integer,
  needsReview: z.boolean(),
  team: z.object({ id: z.string(), code: nullableString, name: nullableString }).nullable(),
  leader: z.object({ id: z.string(), name: z.string() }).nullable(),
  booking: bookingSummarySchema,
  workWindow: z.object({ from: timestamp, to: nullableTimestamp }).nullable(),
  openedAt: nullableTimestamp,
  closedAt: nullableTimestamp,
  lastActivityAt: nullableTimestamp,
  cameras: z.array(cameraSchema),
  rowVersion: integer,
});

export const workOrderDetailSchema = workOrderRowSchema.extend({
  booking: z.discriminatedUnion('detail', [bookingSummarySchema, bookingFullSchema]),
  closeReason: integer.nullable(),
  reviewReasons: z.array(integer),
  note: nullableString,
  availableActions: z.array(z.string()),
});

const eventSchema = z.object({
  id: z.string(),
  eventType: integer,
  fromStatus: integer.nullable(),
  toStatus: integer.nullable(),
  source: integer,
  actorUserId: nullableString,
  trackingSessionId: nullableString,
  reason: nullableString,
  detail: z.unknown().nonoptional(),
  occurredAt: timestamp,
});

export const workOrderListSchema = pagedSchema(workOrderRowSchema);
export const workOrderCamerasSchema = z.object({ data: z.array(cameraSchema) });
export const workOrderEventsSchema = z.object({ data: z.array(eventSchema) });

export type WorkOrderCamera = z.infer<typeof cameraSchema>;
export type BookingSummary = z.infer<typeof bookingSummarySchema>;
export type BookingFull = z.infer<typeof bookingFullSchema>;
export type WorkOrderRow = z.infer<typeof workOrderRowSchema>;
export type WorkOrderDetail = z.infer<typeof workOrderDetailSchema>;
export type WorkOrderEvent = z.infer<typeof eventSchema>;
