import { z } from 'zod';

const MAX_DEVICE_ID = '9223372036854775807';

export const deviceIdSchema = z.string()
  .regex(/^\d{1,19}$/)
  .refine((id) => id.length < MAX_DEVICE_ID.length || id <= MAX_DEVICE_ID)
  .brand<'DeviceId'>();

export const deviceCodeSchema = z.string().min(1).max(100).brand<'DeviceCode'>();

export type DeviceId = z.infer<typeof deviceIdSchema>;
export type DeviceCode = z.infer<typeof deviceCodeSchema>;

export const cameraSchema = z.object({
  id: deviceIdSchema,
  deviceCode: deviceCodeSchema,
  name: z.string().nullable(),
});
