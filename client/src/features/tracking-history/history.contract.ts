import { z } from 'zod';

const coordinates = z.object({ lat: z.number(), lng: z.number() });
const endpoint = coordinates.extend({ at: z.string() }).nullable();

const stopSchema = coordinates.extend({
  kind: z.literal('stop'),
  index: z.number().int(),
  startAt: z.string(),
  endAt: z.string(),
  seconds: z.number(),
  noSignalSeconds: z.number(),
  distanceFromPrevM: z.number(),
  distanceFromPrevApprox: z.boolean(),
});

const gapSchema = z.object({
  kind: z.literal('gap'),
  startAt: z.string(),
  endAt: z.string(),
  seconds: z.number(),
  from: coordinates,
  to: coordinates,
  distanceM: z.number(),
});

const timelineItemSchema = z.discriminatedUnion('kind', [stopSchema, gapSchema]);
export const routeSchema = z.object({
  device: z.object({ id: z.string(), code: z.string(), name: z.string().nullable() }),
  from: z.string(),
  to: z.string(),
  rules: z.object({ stopRadiusM: z.number(), stopMinMinutes: z.number(), gapSeconds: z.number() }),
  pointCount: z.number().int(),
  suspectCount: z.number().int(),
  staleStartCount: z.number().int(),
  spikeCount: z.number().int(),
  smoothedCount: z.number().int(),
  truncated: z.boolean(),
  start: endpoint,
  end: endpoint,
  totalDistanceM: z.number(),
  totalDistanceApprox: z.boolean(),
  segments: z.array(z.array(z.tuple([z.number(), z.number()]))),
  gaps: z.array(gapSchema),
  timeline: z.array(timelineItemSchema),
});

export const lastFixSchema = z.object({ lastFixAt: z.string().nullable() });

export type RouteStop = z.infer<typeof stopSchema>;
export type RouteGap = z.infer<typeof gapSchema>;
export type RouteTimelineItem = z.infer<typeof timelineItemSchema>;
export type RouteHistory = z.infer<typeof routeSchema>;
