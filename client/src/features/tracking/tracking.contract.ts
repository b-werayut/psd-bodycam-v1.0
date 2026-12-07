import { z } from 'zod';

const positionSchema = z.object({
  deviceId: z.string(),
  deviceCode: z.string(),
  name: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  speedKph: z.number().nullable(),
  heading: z.number().nullable(),
  lastFixAt: z.string().nullable(),
  fixValid: z.boolean().nullable(),
  platformState: z.enum(['online', 'offline', 'unknown']),
  platformStatusFetchedAt: z.string().nullable(),
});

export const positionsSchema = z.object({
  data: z.array(positionSchema),
  total: z.number().int().nonnegative(),
  fixActiveSeconds: z.number().int().positive(),
});

export type PositionRow = z.infer<typeof positionSchema>;
export type PositionsResponse = z.infer<typeof positionsSchema>;
