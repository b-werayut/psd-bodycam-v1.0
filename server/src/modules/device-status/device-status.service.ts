import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { DeviceState, DeviceStatusHistory } from '../../db/schema';
import { decideObservation, PLATFORM_STATE, STATE_SOURCE, type PlatformState } from './observation';

export type Observation = { deviceId: bigint; state: PlatformState };

export type StateChange = { deviceId: bigint; from: PlatformState | null; to: PlatformState };

@Injectable()
export class DeviceStatusService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly settings: SettingsService,
  ) {}

  async applyObservations(
    items: readonly Observation[],
    source: number = STATE_SOURCE.DSS_LOCATION,
  ): Promise<{ changed: StateChange[] }> {
    const latest = new Map<bigint, Observation>();
    for (const item of items) latest.set(item.deviceId, item);
    const ordered = [...latest.values()].sort((x, y) => (x.deviceId < y.deviceId ? -1 : x.deviceId > y.deviceId ? 1 : 0));

    const staleAfterSeconds = await this.settings.getInt('status.unknown-after-seconds');
    const gapped = sql`"LastObservedAt" is not null and "LastObservedAt" < now() - make_interval(secs => ${staleAfterSeconds})`;

    const changed: StateChange[] = [];
    for (const item of ordered) {
      const change = await this.db.transaction(async (tx) => {
        const [row] = await tx
          .select({ platformState: DeviceState.PlatformState })
          .from(DeviceState)
          .where(eq(DeviceState.DeviceId, item.deviceId))
          .for('update');
        if (!row) return null;

        const decision = decideObservation({ platformState: row.platformState as PlatformState | null }, item.state);
        await tx
          .update(DeviceState)
          .set({
            ObservationGapFrom: sql`case when ${gapped} then "LastObservedAt" else "ObservationGapFrom" end`,
            ObservationGapUntil: sql`case when ${gapped} then now() else "ObservationGapUntil" end`,
            LastObservedAt: sql`now()`,
            LastSource: source,
            StateSourceObservedAt: sql`now()`,
            ...(item.state === PLATFORM_STATE.ONLINE ? { LastOnlineObservedAt: sql`now()` } : {}),
            ...(decision.changed ? { PlatformState: item.state, StateSince: sql`now()`, StateSource: source } : {}),
            UpdatedAt: sql`now()`,
          })
          .where(eq(DeviceState.DeviceId, item.deviceId));
        if (!decision.changed) return null;

        await tx.insert(DeviceStatusHistory).values({
          DeviceId: item.deviceId,
          FromState: decision.from,
          ToState: decision.to,
          ObservedAt: sql`now()`,
          Source: source,
        });
        return { deviceId: item.deviceId, from: decision.from, to: decision.to };
      });
      if (change) changed.push(change);
    }
    return { changed };
  }
}
