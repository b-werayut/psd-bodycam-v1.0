import { and, asc, eq, isNotNull } from 'drizzle-orm';
import type { DrizzleExecutor } from '../../../db/db.types';
import { UserDevices, Users } from '../../../db/schema';
import { streamUrlKey } from '../../streaming/url-seal';
import { BINDING_TICKET_TTL_MS, credentialStamp, sealBindingTicket, type BindingPurpose, type Credentials, type MobilePlatform } from './binding-ticket';
import { present } from '../../../common/validation/present';
import type { UserId } from '../../../db/ids';

export type BoundDeviceView = { id: string; deviceName: string | null; platform: number; boundAt: string };

export type BindingRequired = {
  bindingTicket: string;
  expiresIn: number;
  boundDevices: BoundDeviceView[];
  pinSet: boolean;
};

export type BindingDevice = { installationId: string; platform: MobilePlatform; deviceName?: string | null };

export async function boundDevicesOf(executor: DrizzleExecutor, userId: UserId): Promise<BoundDeviceView[]> {
  const rows = await executor
    .select({ id: UserDevices.Id, deviceName: UserDevices.DeviceName, platform: UserDevices.Platform, boundAt: UserDevices.BoundAt })
    .from(UserDevices)
    .where(and(eq(UserDevices.UserId, userId), eq(UserDevices.IsRevoked, false), isNotNull(UserDevices.BoundAt)))
    .orderBy(asc(UserDevices.BoundAt), asc(UserDevices.Id));
  return rows.map((r) => ({
    id: r.id.toString(),
    deviceName: r.deviceName,
    platform: r.platform,
    boundAt: present(r.boundAt, 'bound time').toISOString(),
  }));
}

async function credentialsOf(executor: DrizzleExecutor, userId: UserId): Promise<Credentials> {
  const [user] = await executor
    .select({ passwordHash: Users.PasswordHash, pinHash: Users.PinHash, azureObjectId: Users.AzureObjectId })
    .from(Users)
    .where(eq(Users.Id, userId));
  return user ?? { passwordHash: null, pinHash: null, azureObjectId: null };
}

export async function credentialStampOf(executor: DrizzleExecutor, userId: UserId): Promise<string> {
  return credentialStamp(await credentialsOf(executor, userId));
}

export async function bindingRequiredFor(
  executor: DrizzleExecutor,
  userId: UserId,
  device: BindingDevice,
  purpose: BindingPurpose,
  now: Date = new Date(),
  ssoVersion: number | null = null,
): Promise<BindingRequired> {
  const credentials = await credentialsOf(executor, userId);
  const bindingTicket = sealBindingTicket(
    {
      userId,
      installationId: device.installationId.toLowerCase(),
      platform: device.platform,
      deviceName: device.deviceName ?? null,
      purpose,
      stamp: credentialStamp(credentials),
      ssoVersion,
    },
    streamUrlKey(),
    now,
  );
  return {
    bindingTicket,
    expiresIn: BINDING_TICKET_TTL_MS / 1000,
    boundDevices: await boundDevicesOf(executor, userId),
    pinSet: credentials.pinHash !== null,
  };
}

export function isBindingRequired(value: object): value is BindingRequired {
  return 'bindingTicket' in value;
}
