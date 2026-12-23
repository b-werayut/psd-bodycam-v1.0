import { Inject, Injectable, Logger } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import type { RedisClientType } from 'redis';
import { DSS_CLIENT, type DssClient, type VendorInventory } from '../../common/dss/dss-client';
import { deviceStatusCacheKey } from '../../common/redis/cache-key';
import { REDIS_CLIENT } from '../../common/redis/redis.module';
import { SettingsService } from '../../common/settings/settings.service';
import { isRecord } from '../../common/validation/record';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { DeviceState } from '../../db/schema';
import { displayStateOf, type DisplayState } from '../device-status/observation';
import type { DeviceId } from '../../db/ids';
import { errorMessage } from '../../common/errors/describe-error';
import { parseJson } from '../../common/validation/json';

export type DisplayStatus = {
  platformState: DisplayState;
  platformStatusFetchedAt: string | null;
};

type CachedValue = { s: DisplayState; at: string | null };

function parseCachedStatus(raw: string): DisplayStatus | null {
  const value = parseJson(raw);
  if (!isRecord(value)) return null;
  const { s, at } = value;
  if (s !== 'online' && s !== 'offline' && s !== 'unknown') return null;
  if (at !== null && (typeof at !== 'string' || !Number.isFinite(Date.parse(at)))) return null;
  return { platformState: s, platformStatusFetchedAt: at };
}

class DssRecentlyFailed extends Error {}

@Injectable()
export class DeviceStatusDisplayService {
  private readonly logger = new Logger(DeviceStatusDisplayService.name);
  private inflight: Promise<VendorInventory> | null = null;
  private failedUntil = 0;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClientType | null,
    @Inject(DSS_CLIENT) private readonly dss: DssClient,
    private readonly settings: SettingsService,
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
  ) {}

  async statuses(devices: readonly { id: DeviceId; vendorDeviceId: string }[]): Promise<Map<string, DisplayStatus>> {
    const out = new Map<string, DisplayStatus>();
    if (devices.length === 0) return out;
    const ttl = await this.settings.getInt('status.display-cache-seconds');

    const cached = ttl > 0 ? await this.readCache(devices) : new Map<string, DisplayStatus>();
    for (const [id, status] of cached) out.set(id, status);
    const missing = devices.filter((d) => !out.has(String(d.id)));
    if (missing.length === 0) return out;

    try {
      const inventory = await this.listOnce(ttl);
      const online = new Map(inventory.devices.map((d) => [d.vendorDeviceId, d.online]));
      const at = inventory.fetchedAt.toISOString();
      const fresh = new Map<string, DisplayStatus>();
      const notListed: { id: DeviceId }[] = [];
      for (const device of devices) {
        if (!online.has(device.vendorDeviceId) && !inventory.complete) {
          notListed.push(device);
          continue;
        }
        const value = online.get(device.vendorDeviceId);
        const state: DisplayState = value === true ? 'online' : value === false ? 'offline' : 'unknown';
        fresh.set(String(device.id), { platformState: state, platformStatusFetchedAt: at });
      }
      const fallback = notListed.length ? await this.fromDeviceState(notListed) : new Map<string, DisplayStatus>();
      for (const [id, status] of fresh) if (!out.has(id)) out.set(id, status);
      for (const [id, status] of fallback) if (!out.has(id)) out.set(id, status);
      if (ttl > 0) await this.writeCache(fresh, ttl);
    } catch (error) {
      if (!(error instanceof DssRecentlyFailed)) {
        this.logger.warn(
          `Could not get camera status from DSS, using the latest status in the system instead: ${errorMessage(error)}`,
        );
      }
      for (const [id, status] of await this.fromDeviceState(missing)) out.set(id, status);
    }
    return out;
  }

  private listOnce(ttlSeconds: number): Promise<VendorInventory> {
    if (Date.now() < this.failedUntil) return Promise.reject(new DssRecentlyFailed('DSS failed recently'));
    if (!this.inflight) {
      this.inflight = this.dss
        .listDevices()
        .catch((error: unknown) => {
          if (ttlSeconds > 0) this.failedUntil = Date.now() + ttlSeconds * 1000;
          throw error;
        })
        .finally(() => {
          this.inflight = null;
        });
    }
    return this.inflight;
  }

  private async readCache(devices: readonly { id: DeviceId }[]): Promise<Map<string, DisplayStatus>> {
    const out = new Map<string, DisplayStatus>();
    if (!this.redis?.isReady) return out;
    try {
      const values = await this.redis.mGet(devices.map((d) => deviceStatusCacheKey(d.id)));
      devices.forEach((device, i) => {
        const raw = values[i];
        if (!raw) return;
        const status = parseCachedStatus(raw);
        if (status) out.set(String(device.id), status);
      });
    } catch (error) {
      this.logger.warn(`Could not read the camera status cache, asking DSS directly: ${errorMessage(error)}`);
      out.clear();
    }
    return out;
  }

  private async writeCache(statuses: Map<string, DisplayStatus>, ttl: number): Promise<void> {
    const redis = this.redis;
    if (!redis?.isReady) return;
    try {
      await Promise.all(
        [...statuses].map(([id, status]) =>
          redis.set(
            deviceStatusCacheKey(id),
            JSON.stringify({ s: status.platformState, at: status.platformStatusFetchedAt } satisfies CachedValue),
            { EX: ttl },
          ),
        ),
      );
    } catch (error) {
      this.logger.warn(`Could not write the camera status cache: ${errorMessage(error)}`);
    }
  }

  private async fromDeviceState(devices: readonly { id: DeviceId }[]): Promise<Map<string, DisplayStatus>> {
    const unknownAfter = await this.settings.getInt('status.unknown-after-seconds');
    const rows = await this.db
      .select({ id: DeviceState.DeviceId, platformState: DeviceState.PlatformState, lastObservedAt: DeviceState.LastObservedAt })
      .from(DeviceState)
      .where(
        inArray(
          DeviceState.DeviceId,
          devices.map((d) => d.id),
        ),
      );
    const byId = new Map(rows.map((r) => [String(r.id), r]));
    const now = new Date();
    const out = new Map<string, DisplayStatus>();
    for (const device of devices) {
      const row = byId.get(String(device.id));
      out.set(String(device.id), {
        platformState: row ? displayStateOf(row, now, unknownAfter) : 'unknown',
        platformStatusFetchedAt: null,
      });
    }
    return out;
  }
}
