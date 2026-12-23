import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { and, asc, desc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import { RedisLockService } from '../../common/lock/redis-lock.service';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB, DrizzleTx } from '../../db/db.types';
import { Devices, DeviceState, DeviceStatusHistory, TrackingSessions } from '../../db/schema';
import { displayStateOf } from '../device-status/observation';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { TRACKING_ROOM } from '../realtime/realtime-rooms';
import { decide, type DecideInput, type SessionAction, type SessionSettings, type SessionShape } from './decide';
import { isActiveDevice, offlineSpansFrom } from './session-snapshot';
import { firstRow } from '../../common/validation/present';
import type { DeviceId, TrackingSessionId } from '../../db/ids';
import { errorMessage } from '../../common/errors/describe-error';

export type SweepResult = {
  devices: number;
  opened: number;
  closed: number;
  split: number;
  discarded: number;
  failed: number;
  elapsedMs: number;
};

export type DeviceSweepOutcome = { opened: number; closed: number; split: number; discarded: number };

type RoundSettings = { session: SessionSettings; unknownAfterSeconds: number };

type LockedDevice = {
  platformState: number | null;
  stateSince: Date | null;
  lastObservedAt: Date | null;
  lastOnlineObservedAt: Date | null;
  gapFrom: Date | null;
  gapUntil: Date | null;
  status: number;
  isDeleted: boolean;
};

type OpenSegment = { id: TrackingSessionId; startedAt: Date; shape: SessionShape };

type Segment = { id: TrackingSessionId; startedAt: Date };

type SessionEvent =
  | {
      name: 'session:opened';
      payload: { sessionId: string; deviceId: string; teamId: null; workOrderId: null; startedAt: string };
    }
  | {
      name: 'session:closed';
      payload: { sessionId: string; deviceId: string; workOrderId: null; endedAt: string; endReason: number };
    };

const LOCK_KEY = 'session:sweep';
const LOCK_TTL_SECONDS = 120;
const SWEEP_INTERVAL_MS = 30_000;

export function sessionSweepOptions(env: Record<string, string | undefined> = process.env): { enabled: boolean } {
  return { enabled: !/^(false|0|no)$/i.test((env.SESSION_SWEEP_ENABLED ?? '').trim()) };
}

@Injectable()
export class SessionSweepService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(SessionSweepService.name);
  private timer: NodeJS.Timeout | null = null;
  private stopped = true;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly lock: RedisLockService,
    private readonly settings: SettingsService,
    private readonly realtime: RealtimeGateway,
  ) {}

  onApplicationBootstrap(): void {
    if (!sessionSweepOptions().enabled) {
      this.logger.log('SessionSweep is disabled (SESSION_SWEEP_ENABLED=false)');
      return;
    }
    this.logger.log(`SessionSweep started (every ${SWEEP_INTERVAL_MS / 1000} s)`);
    this.start();
  }

  onApplicationShutdown(): void {
    this.stop();
  }

  start(): void {
    this.stopped = false;
    void this.loop();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  tick(): Promise<SweepResult | null> {
    return this.lock.withLock(LOCK_KEY, LOCK_TTL_SECONDS, () => this.sweepOnce());
  }

  async sweepOnce(): Promise<SweepResult> {
    const startedAt = performance.now();
    const settings = await this.roundSettings();
    const devices = await this.db.select({ id: Devices.Id }).from(Devices).orderBy(asc(Devices.Id));

    const result: SweepResult = { devices: 0, opened: 0, closed: 0, split: 0, discarded: 0, failed: 0, elapsedMs: 0 };
    for (const device of devices) {
      try {
        const outcome = await this.sweepDeviceWith(device.id, settings);
        if (outcome === null) continue;
        result.devices++;
        result.opened += outcome.opened;
        result.closed += outcome.closed;
        result.split += outcome.split;
        result.discarded += outcome.discarded;
      } catch (error) {
        result.failed++;
        this.logger.error(`SessionSweep failed for device ${device.id}: ${errorMessage(error)}`);
      }
    }
    result.elapsedMs = Math.round(performance.now() - startedAt);
    this.report(result);
    return result;
  }

  async sweepDevice(deviceId: DeviceId): Promise<DeviceSweepOutcome> {
    const outcome = await this.sweepDeviceWith(deviceId, await this.roundSettings());
    return outcome ?? { opened: 0, closed: 0, split: 0, discarded: 0 };
  }

  private async sweepDeviceWith(deviceId: DeviceId, settings: RoundSettings): Promise<DeviceSweepOutcome | null> {
    const events: SessionEvent[] = [];
    const outcome = await this.db.transaction(async (tx) => {
      const device = await lockDevice(tx, deviceId);
      if (!device) return null;
      const now = await dbNow(tx);
      const open = await openSegmentOf(tx, deviceId);
      const lastEndedAt = await lastEndedAtOf(tx, deviceId);
      const history = open ? await historySince(tx, deviceId, open.startedAt) : [];
      const input = decideInputOf({ device, now, open, history, lastEndedAt, settings });
      const actions = decide(input, settings.session);
      return applyActions(tx, { deviceId, now, open, actions, events });
    });
    if (outcome !== null) this.emitAll(events);
    return outcome;
  }

  private emitAll(events: SessionEvent[]): void {
    const room = this.realtime.bus?.to(TRACKING_ROOM);
    if (!room) return;
    for (const event of events) room.emit(event.name, event.payload);
  }

  private async roundSettings(): Promise<RoundSettings> {
    const [debounceMinutes, mergeGapMinutes, unknownMaxMinutes, maxSegmentHours, unknownAfterSeconds] =
      await Promise.all([
        this.settings.getInt('camera.activation-debounce-minutes'),
        this.settings.getInt('session.merge-gap-minutes'),
        this.settings.getInt('session.unknown-max-minutes'),
        this.settings.getInt('session.max-segment-hours'),
        this.settings.getInt('status.unknown-after-seconds'),
      ]);
    return {
      session: { debounceMinutes, mergeGapMinutes, unknownMaxMinutes, maxSegmentHours },
      unknownAfterSeconds,
    };
  }

  private report(result: SweepResult): void {
    const changed = result.opened + result.closed + result.split + result.discarded + result.failed;
    const line =
      `SessionSweep swept ${result.devices} cameras in ${result.elapsedMs} ms: opened ${result.opened}, closed ${result.closed}, ` +
      `split ${result.split}, discarded ${result.discarded}, failed ${result.failed}`;
    if (changed > 0) this.logger.log(line);
    else this.logger.debug(line);
    if (result.elapsedMs > SWEEP_INTERVAL_MS) {
      this.logger.warn(
        `SessionSweep round took ${Math.round(result.elapsedMs / 1000)} s for ${result.devices} cameras, ` +
          `longer than the ${SWEEP_INTERVAL_MS / 1000} s interval. The next round starts late and no camera is skipped`,
      );
    }
  }

  private async loop(): Promise<void> {
    if (this.stopped) return;
    try {
      await this.tick();
    } catch (error) {
      this.logger.error(`SessionSweep round failed: ${errorMessage(error)}`);
    }
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.loop(), SWEEP_INTERVAL_MS);
    this.timer.unref();
  }
}

async function lockDevice(tx: DrizzleTx, deviceId: DeviceId): Promise<LockedDevice | null> {
  const [row] = await tx
    .select({
      platformState: DeviceState.PlatformState,
      stateSince: DeviceState.StateSince,
      lastObservedAt: DeviceState.LastObservedAt,
      lastOnlineObservedAt: DeviceState.LastOnlineObservedAt,
      gapFrom: DeviceState.ObservationGapFrom,
      gapUntil: DeviceState.ObservationGapUntil,
      status: Devices.Status,
      isDeleted: Devices.IsDeleted,
    })
    .from(DeviceState)
    .innerJoin(Devices, eq(Devices.Id, DeviceState.DeviceId))
    .where(eq(DeviceState.DeviceId, deviceId))
    .for('update', { of: DeviceState });
  return row ?? null;
}

async function dbNow(tx: DrizzleTx): Promise<Date> {
  const row = firstRow(await tx.execute<{ now: string }>(sql`select now() as "now"`));
  return new Date(row.now);
}

async function openSegmentOf(tx: DrizzleTx, deviceId: DeviceId): Promise<OpenSegment | null> {
  const [row] = await tx
    .select({
      id: TrackingSessions.Id,
      startedAt: TrackingSessions.StartedAt,
      matchState: TrackingSessions.MatchState,
    })
    .from(TrackingSessions)
    .where(and(eq(TrackingSessions.DeviceId, deviceId), isNull(TrackingSessions.EndedAt)));
  if (!row) return null;
  return { id: row.id, startedAt: row.startedAt, shape: { matchState: row.matchState } };
}

async function lastEndedAtOf(tx: DrizzleTx, deviceId: DeviceId): Promise<Date | null> {
  const [row] = await tx
    .select({ endedAt: TrackingSessions.EndedAt })
    .from(TrackingSessions)
    .where(and(eq(TrackingSessions.DeviceId, deviceId), isNotNull(TrackingSessions.EndedAt)))
    .orderBy(desc(TrackingSessions.StartedAt))
    .limit(1);
  return row?.endedAt ?? null;
}

function historySince(tx: DrizzleTx, deviceId: DeviceId, since: Date): Promise<{ toState: number; observedAt: Date }[]> {
  return tx
    .select({ toState: DeviceStatusHistory.ToState, observedAt: DeviceStatusHistory.ObservedAt })
    .from(DeviceStatusHistory)
    .where(and(eq(DeviceStatusHistory.DeviceId, deviceId), gt(DeviceStatusHistory.ObservedAt, since)))
    .orderBy(asc(DeviceStatusHistory.ObservedAt));
}

function decideInputOf(facts: {
  device: LockedDevice;
  now: Date;
  open: OpenSegment | null;
  history: { toState: number; observedAt: Date }[];
  lastEndedAt: Date | null;
  settings: RoundSettings;
}): DecideInput {
  const { device, now, open, history, lastEndedAt, settings } = facts;
  return {
    now,
    device: {
      active: isActiveDevice({ status: device.status, isDeleted: device.isDeleted }),
      effective: displayStateOf(
        { platformState: device.platformState, lastObservedAt: device.lastObservedAt },
        now,
        settings.unknownAfterSeconds,
      ),
      stateSince: device.stateSince,
      lastObservedAt: device.lastObservedAt,
      lastOnlineObservedAt: device.lastOnlineObservedAt,
      gap: device.gapFrom !== null && device.gapUntil !== null ? { from: device.gapFrom, until: device.gapUntil } : null,
    },
    open: open ? { startedAt: open.startedAt, shape: open.shape } : null,
    offlineSpans: open ? offlineSpansFrom(history, open.startedAt) : [],
    lastEndedAt,
  };
}

async function applyActions(
  tx: DrizzleTx,
  run: { deviceId: DeviceId; now: Date; open: OpenSegment | null; actions: SessionAction[]; events: SessionEvent[] },
): Promise<DeviceSweepOutcome> {
  const { deviceId, now, actions, events } = run;
  const outcome: DeviceSweepOutcome = { opened: 0, closed: 0, split: 0, discarded: 0 };
  let current: Segment | null = run.open;

  for (const action of actions) {
    switch (action.kind) {
      case 'open': {
        current = await insertSegment(tx, {
          deviceId,
          startedAt: action.startedAt,
          startInferred: action.startInferred,
          shape: action.shape,
          prevSessionId: null,
        });
        events.push(openedEvent(current, deviceId));
        outcome.opened++;
        break;
      }
      case 'split': {
        const ending = requireCurrent(current, action.kind);
        await endSegment(tx, ending, action.at, action.endReason, now);
        events.push(closedEvent(ending, deviceId, action.at, action.endReason));
        current = await insertSegment(tx, {
          deviceId,
          startedAt: action.at,
          startInferred: action.successor.startInferred,
          shape: action.successor.shape,
          prevSessionId: ending.id,
        });
        events.push(openedEvent(current, deviceId));
        outcome.split++;
        break;
      }
      case 'close': {
        const ending = requireCurrent(current, action.kind);
        await endSegment(tx, ending, action.endedAt, action.endReason, now);
        events.push(closedEvent(ending, deviceId, action.endedAt, action.endReason));
        current = null;
        outcome.closed++;
        break;
      }
      case 'discard': {
        const discarded = requireCurrent(current, action.kind);
        await tx.delete(TrackingSessions).where(eq(TrackingSessions.Id, discarded.id));
        events.push(closedEvent(discarded, deviceId, discarded.startedAt, action.endReason));
        current = null;
        outcome.discarded++;
        break;
      }
    }
  }
  return outcome;
}

async function insertSegment(
  tx: DrizzleTx,
  segment: {
    deviceId: DeviceId;
    startedAt: Date;
    startInferred: number;
    shape: SessionShape;
    prevSessionId: TrackingSessionId | null;
  },
): Promise<Segment> {
  const row = firstRow(await tx
    .insert(TrackingSessions)
    .values({
      DeviceId: segment.deviceId,
      StartedAt: segment.startedAt,
      StartInferred: segment.startInferred,
      MatchState: segment.shape.matchState,
      PrevSessionId: segment.prevSessionId,
    })
    .returning({ id: TrackingSessions.Id }));
  return { id: row.id, startedAt: segment.startedAt };
}

async function endSegment(tx: DrizzleTx, segment: Segment, endedAt: Date, endReason: number, now: Date): Promise<void> {
  await tx
    .update(TrackingSessions)
    .set({ EndedAt: endedAt, EndReason: endReason, UpdatedAt: now })
    .where(eq(TrackingSessions.Id, segment.id));
}

function requireCurrent(current: Segment | null, kind: SessionAction['kind']): Segment {
  if (current === null) throw new Error(`decide() returned '${kind}' with no open session to apply it to`);
  return current;
}

function openedEvent(segment: Segment, deviceId: DeviceId): SessionEvent {
  return {
    name: 'session:opened',
    payload: {
      sessionId: String(segment.id),
      deviceId: String(deviceId),
      teamId: null,
      workOrderId: null,
      startedAt: segment.startedAt.toISOString(),
    },
  };
}

function closedEvent(segment: Segment, deviceId: DeviceId, endedAt: Date, endReason: number): SessionEvent {
  return {
    name: 'session:closed',
    payload: {
      sessionId: String(segment.id),
      deviceId: String(deviceId),
      workOrderId: null,
      endedAt: endedAt.toISOString(),
      endReason,
    },
  };
}
