import { z } from 'zod';

const gpsPointSchema = z.object({
  deviceId: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  speedKph: z.number().nullable(),
  heading: z.number().nullable(),
  recordedAt: z.iso.datetime({ offset: true }),
  isValidFix: z.boolean(),
});

export type GpsPoint = z.infer<typeof gpsPointSchema>;

// The invalidation events only signal that the HTTP snapshot needs refreshing.
const invalidation = z.unknown().transform(() => undefined);
const eventSchemas = {
  'gps:batch': z.object({ points: z.array(gpsPointSchema) }),
  'alert:new': z.object({ title: z.string().catch(''), message: z.string().catch('') }),
  'alert:changed': invalidation,
  'stream:status': z.object({
    sessionToken: z.string(),
    deviceId: z.string(),
    status: z.literal([1, 2, 3, 4]),
    endReason: z.number().int().nullable().optional(),
  }),
  'workorder:changed': z.object({ workOrderId: z.string() }),
  'workorder:camera-status-changed': invalidation,
  'tracking:camera-status-changed': invalidation,
  'session:opened': invalidation,
  'session:closed': invalidation,
  'users:changed': invalidation,
  'users:setup-code-requested': z.object({
    userId: z.string().catch(''),
    username: z.string().catch(''),
    displayName: z.string().catch(''),
  }),
  'users:activation-requested': z.object({
    kind: z.enum(['request', 'resend']).catch('request'),
    displayName: z.string().catch(''),
    employeeCode: z.string().nullable().catch(null),
    deviceName: z.string().nullable().catch(null),
  }),
};

export type RealtimeEvent = keyof typeof eventSchemas;
type RealtimePayload = { [Event in RealtimeEvent]: z.infer<(typeof eventSchemas)[Event]> };
type Listener<Event extends RealtimeEvent> = (payload: RealtimePayload[Event]) => void;
export type RealtimeSubscribe = <Event extends RealtimeEvent>(event: Event, listener: Listener<Event>) => () => void;
export type WireEvents = Record<RealtimeEvent | 'session:revoked', (payload: unknown) => void>;

const schemas: { [Event in RealtimeEvent]: z.ZodType<RealtimePayload[Event]> } = eventSchemas;

type EventSource = {
  on: (event: RealtimeEvent, listener: (payload: unknown) => void) => unknown;
  off: (event: RealtimeEvent, listener: (payload: unknown) => void) => unknown;
};
export function createRealtimeSubscribe(source: EventSource): RealtimeSubscribe {
  function channel<Event extends RealtimeEvent>(event: Event) {
    const listeners = new Set<Listener<Event>>();
    const dispatch = (payload: unknown) => {
      const result = schemas[event].safeParse(payload);
      if (result.success) {
        for (const callback of listeners) callback(result.data);
      }
    };
    return (listener: Listener<Event>) => {
      const callback: Listener<Event> = (payload) => listener(payload);
      listeners.add(callback);
      if (listeners.size === 1) source.on(event, dispatch);
      return () => {
        if (listeners.delete(callback) && listeners.size === 0) source.off(event, dispatch);
      };
    };
  }

  const channels: { [Event in RealtimeEvent]: (listener: Listener<Event>) => () => void } = {
    'gps:batch': channel('gps:batch'),
    'alert:new': channel('alert:new'),
    'alert:changed': channel('alert:changed'),
    'stream:status': channel('stream:status'),
    'workorder:changed': channel('workorder:changed'),
    'workorder:camera-status-changed': channel('workorder:camera-status-changed'),
    'tracking:camera-status-changed': channel('tracking:camera-status-changed'),
    'session:opened': channel('session:opened'),
    'session:closed': channel('session:closed'),
    'users:changed': channel('users:changed'),
    'users:setup-code-requested': channel('users:setup-code-requested'),
    'users:activation-requested': channel('users:activation-requested'),
  };
  return (event, listener) => channels[event](listener);
}
