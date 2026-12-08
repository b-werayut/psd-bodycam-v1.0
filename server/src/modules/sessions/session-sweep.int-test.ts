import { createClient, type RedisClientType } from 'redis';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RedisLockService } from '../../common/lock/redis-lock.service';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { bootHttpContext, recordingGateway, resetDevices, type HttpContext } from '../../test/int-helpers';
import { DeviceStatusService } from '../device-status/device-status.service';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import { decide, type SessionAction } from './decide';
import { END_REASON, MATCH_STATE, START_INFERRED } from './session-enums';
import { SessionSweepService } from './session-sweep.service';

vi.mock('./decide', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./decide')>();
  return { ...actual, decide: vi.fn(actual.decide) };
});

let ctx: HttpContext;

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const CAP_MS = 12 * HOUR * 1000;
const NO_CHANGE = { opened: 0, closed: 0, split: 0, discarded: 0 };

type StateSpec = {
  platformState: number | null;
  stateSinceAgo: number | null;
  lastObservedAgo: number | null;
  lastOnlineAgo: number | null;
  gapFromAgo?: number | null;
  gapUntilAgo?: number | null;
  fixAgo?: number | null;
  fixValid?: boolean | null;
  atDepot?: boolean | null;
};

const online = (sinceSeconds: number): StateSpec => ({
  platformState: 1,
  stateSinceAgo: sinceSeconds,
  lastObservedAgo: 5,
  lastOnlineAgo: 5,
});

const offline = (sinceSeconds: number): StateSpec => ({
  platformState: 2,
  stateSinceAgo: sinceSeconds,
  lastObservedAgo: 5,
  lastOnlineAgo: sinceSeconds + 1,
});

const ago = (seconds: number | null | undefined) =>
  seconds === null || seconds === undefined
    ? ctx.sql`null`
    : ctx.sql`date_trunc('milliseconds', now() - make_interval(secs => ${seconds}::float8))`;

const addDevice = async (code: string, withState = true) => {
  const [row] = await ctx.sql`
    insert into "Devices" ("DeviceCode", "VendorDeviceId", "Kind") values (${code}, ${code}, 1) returning "Id"`;
  if (withState) await ctx.sql`insert into "DeviceState" ("DeviceId") values (${row.Id})`;
  return row.Id as bigint;
};

const setState = (deviceId: bigint, spec: StateSpec) => ctx.sql`
  update "DeviceState" set
    "PlatformState" = ${spec.platformState},
    "StateSince" = ${ago(spec.stateSinceAgo)},
    "LastObservedAt" = ${ago(spec.lastObservedAgo)},
    "LastOnlineObservedAt" = ${ago(spec.lastOnlineAgo)},
    "ObservationGapFrom" = ${ago(spec.gapFromAgo)},
    "ObservationGapUntil" = ${ago(spec.gapUntilAgo)},
    "LastFixAt" = ${ago(spec.fixAgo)},
    "LastFixValid" = ${spec.fixValid ?? null},
    "IsAtDepot" = ${spec.atDepot ?? null}
  where "DeviceId" = ${deviceId}`;

const insertOpenSession = async (deviceId: bigint, startedAgo: number) => {
  const [row] = await ctx.sql`
    insert into "TrackingSessions" ("DeviceId", "StartedAt", "StartInferred", "MatchState")
    values (${deviceId}, ${ago(startedAgo)}, 1, 2)
    returning "Id", "StartedAt"`;
  return { id: row.Id as bigint, startedAt: row.StartedAt as Date };
};

const insertClosedSession = (deviceId: bigint, startedAgo: number, endedAgo: number) => ctx.sql`
  insert into "TrackingSessions" ("DeviceId", "StartedAt", "EndedAt", "StartInferred", "MatchState", "EndReason")
  values (${deviceId}, ${ago(startedAgo)}, ${ago(endedAgo)}, 1, 2, 1)`;

const insertHistory = (deviceId: bigint, toState: number, observedAgo: number) => ctx.sql`
  insert into "DeviceStatusHistory" ("DeviceId", "ToState", "ObservedAt", "Source")
  values (${deviceId}, ${toState}, ${ago(observedAgo)}, 2)
  returning "ObservedAt"`;

const shiftDeviceBack = async (deviceId: bigint, seconds: number) => {
  await ctx.sql`
    update "DeviceState" set
      "StateSince" = "StateSince" - make_interval(secs => ${seconds}::float8),
      "LastObservedAt" = "LastObservedAt" - make_interval(secs => ${seconds}::float8),
      "LastOnlineObservedAt" = "LastOnlineObservedAt" - make_interval(secs => ${seconds}::float8),
      "ObservationGapFrom" = "ObservationGapFrom" - make_interval(secs => ${seconds}::float8),
      "ObservationGapUntil" = "ObservationGapUntil" - make_interval(secs => ${seconds}::float8)
    where "DeviceId" = ${deviceId}`;
  const segments = await ctx.sql`select "Id" from "TrackingSessions" where "DeviceId" = ${deviceId} order by "StartedAt"`;
  for (const segment of segments) {
    await ctx.sql`
      update "TrackingSessions" set
        "StartedAt" = "StartedAt" - make_interval(secs => ${seconds}::float8),
        "EndedAt" = "EndedAt" - make_interval(secs => ${seconds}::float8)
      where "Id" = ${segment.Id}`;
  }
};

const stateOf = async (deviceId: bigint) =>
  (await ctx.sql`select * from "DeviceState" where "DeviceId" = ${deviceId}`)[0];

const sessionsOf = (deviceId: bigint) =>
  ctx.sql`select * from "TrackingSessions" where "DeviceId" = ${deviceId} order by "StartedAt", "Id"`;

const dbNow = async () => (await ctx.sql`select now() as "now"`)[0].now as Date;

const sessionsDigest = async () =>
  (
    await ctx.sql`
      select count(*)::int as "count", md5(coalesce(string_agg(t::text, '|' order by t."Id"), '')) as "hash"
      from "TrackingSessions" t`
  )[0];

const workOrdersDigest = async () =>
  (
    await ctx.sql`
      select count(*)::int as "count", md5(coalesce(string_agg(w::text, '|' order by w."Id"), '')) as "hash"
      from "WorkOrders" w`
  )[0];

const appDb = () => ctx.app.get<DrizzleDB>(DRIZZLE);

const build = (options: { lock?: RedisLockService; db?: DrizzleDB } = {}) => {
  const db = options.db ?? appDb();
  const recorder = recordingGateway();
  const service = new SessionSweepService(
    db,
    options.lock ?? ctx.app.get(RedisLockService),
    new SettingsService(appDb()),
    recorder.gateway as unknown as RealtimeGateway,
  );
  return { service, emits: recorder.emits };
};

const buildWithCommitProbe = () => {
  const emitsAtCommit: number[] = [];
  let built: ReturnType<typeof build> | null = null;
  const db = appDb();
  const probed = new Proxy(db, {
    get(target, property, receiver) {
      if (property !== 'transaction') return Reflect.get(target, property, receiver);
      return async (...args: Parameters<DrizzleDB['transaction']>) => {
        const result = await target.transaction(...args);
        emitsAtCommit.push(built?.emits.length ?? -1);
        return result;
      };
    },
  });
  built = build({ db: probed });
  return { ...built, emitsAtCommit };
};

const opened = (sessionId: bigint, deviceId: bigint, startedAt: Date) => [
  'tracking',
  'session:opened',
  { sessionId: String(sessionId), deviceId: String(deviceId), teamId: null, workOrderId: null, startedAt: startedAt.toISOString() },
];

const closed = (sessionId: bigint, deviceId: bigint, endedAt: Date, endReason: number) => [
  'tracking',
  'session:closed',
  { sessionId: String(sessionId), deviceId: String(deviceId), workOrderId: null, endedAt: endedAt.toISOString(), endReason },
];

beforeAll(async () => {
  ctx = await bootHttpContext();
});

beforeEach(async () => {
  await resetDevices(ctx.sql);
});

afterAll(async () => {
  await resetDevices(ctx.sql);
  await ctx.close();
});

describe('SessionSweepService against the database', () => {
  it('opens a session for a camera online longer than debounce, StartedAt = StateSince, emits session:opened after commit', async () => {
    const cam = await addDevice('SW-OPEN');
    await setState(cam, online(20 * MINUTE));
    const { service, emits, emitsAtCommit } = buildWithCommitProbe();

    expect(await service.sweepDevice(cam)).toEqual({ ...NO_CHANGE, opened: 1 });

    const state = await stateOf(cam);
    const rows = await sessionsOf(cam);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      StartedAt: state.StateSince,
      EndedAt: null,
      StartInferred: 1,
      EndReason: null,
      MatchState: 2,
      Classification: null,
      ClassifiedAt: null,
      WorkOrderId: null,
      TeamId: null,
      PrevSessionId: null,
    });
    expect(emits).toEqual([opened(rows[0].Id, cam, state.StateSince)]);
    expect(emitsAtCommit).toEqual([0]);
  });

  it('closes at the offline StateSince after merge gap and emits session:closed', async () => {
    const cam = await addDevice('SW-CLOSE');
    const open = await insertOpenSession(cam, 60 * MINUTE);
    await setState(cam, offline(20 * MINUTE));
    const { service, emits } = build();

    expect(await service.sweepDevice(cam)).toEqual({ ...NO_CHANGE, closed: 1 });

    const state = await stateOf(cam);
    const rows = await sessionsOf(cam);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ Id: open.id, StartedAt: open.startedAt, EndedAt: state.StateSince, EndReason: 1 });
    expect(emits).toEqual([closed(open.id, cam, state.StateSince, 1)]);
  });

  it('splits at the cap with PrevSessionId set and emits closed then opened', async () => {
    const cam = await addDevice('SW-CAP');
    const open = await insertOpenSession(cam, 12 * HOUR + 5 * MINUTE);
    await setState(cam, online(12 * HOUR + 5 * MINUTE));
    const { service, emits } = build();

    expect(await service.sweepDevice(cam)).toEqual({ ...NO_CHANGE, split: 1 });

    const boundary = new Date(open.startedAt.getTime() + CAP_MS);
    const rows = await sessionsOf(cam);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ Id: open.id, EndedAt: boundary, EndReason: 5 });
    expect(rows[1]).toMatchObject({
      StartedAt: boundary,
      EndedAt: null,
      StartInferred: 2,
      MatchState: 2,
      Classification: null,
      ClassifiedAt: null,
      PrevSessionId: open.id,
    });
    expect(emits).toEqual([closed(open.id, cam, boundary, 5), opened(rows[1].Id, cam, boundary)]);
  });

  it('at base: opens Classified IdleOrCharging with ClassifiedAt = the round DB now, and a cap split successor gets its own round now', async () => {
    const cam = await addDevice('SW-BASE');
    await setState(cam, { ...online(12 * HOUR + 5 * MINUTE), fixAgo: 60, fixValid: true, atDepot: true });
    const { service } = build();

    const beforeOpen = await dbNow();
    expect(await service.sweepDevice(cam)).toEqual({ ...NO_CHANGE, opened: 1 });
    const afterOpen = await dbNow();
    const [first] = await sessionsOf(cam);
    expect(first).toMatchObject({ MatchState: 4, Classification: 1, WorkOrderId: null });
    expect(first.ClassifiedAt.getTime()).toBeGreaterThanOrEqual(beforeOpen.getTime());
    expect(first.ClassifiedAt.getTime()).toBeLessThanOrEqual(afterOpen.getTime());

    const beforeSplit = await dbNow();
    expect(await service.sweepDevice(cam)).toEqual({ ...NO_CHANGE, split: 1 });
    const afterSplit = await dbNow();
    const rows = await sessionsOf(cam);
    expect(rows).toHaveLength(2);
    expect(rows[0].ClassifiedAt).toEqual(first.ClassifiedAt);
    expect(rows[1]).toMatchObject({ MatchState: 4, Classification: 1, StartInferred: 2, PrevSessionId: first.Id });
    expect(rows[1].ClassifiedAt.getTime()).toBeGreaterThanOrEqual(beforeSplit.getTime());
    expect(rows[1].ClassifiedAt.getTime()).toBeLessThanOrEqual(afterSplit.getTime());
  });

  it('rule 9 end to end: entering base splits at the round now and the successor has ClassifiedAt = StartedAt', async () => {
    const cam = await addDevice('SW-R9');
    const open = await insertOpenSession(cam, 60 * MINUTE);
    await setState(cam, { ...online(60 * MINUTE), fixAgo: 60, fixValid: true, atDepot: true });
    const { service, emits } = build();

    const before = await dbNow();
    expect(await service.sweepDevice(cam)).toEqual({ ...NO_CHANGE, split: 1 });
    const after = await dbNow();

    const rows = await sessionsOf(cam);
    expect(rows).toHaveLength(2);
    const at = rows[1].StartedAt as Date;
    expect(at.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(at.getTime()).toBeLessThanOrEqual(after.getTime());
    expect(rows[0]).toMatchObject({ Id: open.id, EndedAt: at, EndReason: 9, MatchState: 2, ClassifiedAt: null });
    expect(rows[1]).toMatchObject({ MatchState: 4, Classification: 1, ClassifiedAt: at, StartInferred: 2, PrevSessionId: open.id });
    expect(emits).toEqual([closed(open.id, cam, at, 9), opened(rows[1].Id, cam, at)]);
  });

  it('rule 4a end to end: history shows offline 20 min then online; one sweep closes at the offline time', async () => {
    const cam = await addDevice('SW-4A');
    const open = await insertOpenSession(cam, 90 * MINUTE);
    const [wentOffline] = await insertHistory(cam, 2, 40 * MINUTE);
    await insertHistory(cam, 1, 20 * MINUTE);
    await setState(cam, online(20 * MINUTE));
    const { service, emits } = build();

    expect(await service.sweepDevice(cam)).toEqual({ ...NO_CHANGE, closed: 1 });
    const rows = await sessionsOf(cam);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ Id: open.id, EndedAt: wentOffline.ObservedAt, EndReason: 1 });
    expect(emits).toEqual([closed(open.id, cam, wentOffline.ObservedAt, 1)]);

    expect(await service.sweepDevice(cam)).toEqual({ ...NO_CHANGE, opened: 1 });
    const state = await stateOf(cam);
    const after = await sessionsOf(cam);
    expect(after).toHaveLength(2);
    expect(after[1]).toMatchObject({ StartedAt: state.StateSince, EndedAt: null, StartInferred: 1 });
  });

  it('rule 5a end to end: gap columns ≥ unknown max close at gap.from regardless of GpsPoll-before-sweep or sweep-before-GpsPoll', async () => {
    const pollFirst = await addDevice('SW-5A-POLL');
    const sweepFirst = await addDevice('SW-5A-SWEEP');
    const lastSeen = new Map<bigint, Date>();
    for (const cam of [pollFirst, sweepFirst]) {
      await insertOpenSession(cam, 120 * MINUTE);
      await setState(cam, { platformState: 1, stateSinceAgo: 120 * MINUTE, lastObservedAgo: 45 * MINUTE, lastOnlineAgo: 45 * MINUTE });
      lastSeen.set(cam, (await stateOf(cam)).LastObservedAt);
    }
    const db = appDb();
    const poll = new DeviceStatusService(db, new SettingsService(db));
    const { service } = build();

    await poll.applyObservations([{ deviceId: pollFirst, state: 1 }]);
    expect(await service.sweepDevice(pollFirst)).toEqual({ ...NO_CHANGE, closed: 1 });

    expect(await service.sweepDevice(sweepFirst)).toEqual({ ...NO_CHANGE, closed: 1 });
    await poll.applyObservations([{ deviceId: sweepFirst, state: 1 }]);

    expect(await service.sweepDevice(pollFirst)).toEqual(NO_CHANGE);
    expect(await service.sweepDevice(sweepFirst)).toEqual(NO_CHANGE);

    for (const cam of [pollFirst, sweepFirst]) {
      const state = await stateOf(cam);
      expect(state.ObservationGapFrom).toEqual(lastSeen.get(cam));
      const rows = await sessionsOf(cam);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ EndedAt: lastSeen.get(cam), EndReason: 2 });
    }
  });

  it('I2: a cap successor that starts inside an outage ≥ unknown max is discarded the same way whether GpsPoll or the sweep runs first', async () => {
    const pollFirst = await addDevice('SW-I2-POLL');
    const sweepFirst = await addDevice('SW-I2-SWEEP');
    const chains = new Map<bigint, { predecessor: Record<string, unknown>; successor: Record<string, unknown> }>();
    for (const cam of [pollFirst, sweepFirst]) {
      const [predecessor] = await ctx.sql`
        insert into "TrackingSessions" ("DeviceId", "StartedAt", "EndedAt", "StartInferred", "MatchState", "EndReason")
        values (${cam}, ${ago(12 * HOUR + 39 * MINUTE)}, ${ago(39 * MINUTE)}, 1, 2, 5)
        returning *`;
      const [successor] = await ctx.sql`
        insert into "TrackingSessions" ("DeviceId", "StartedAt", "StartInferred", "MatchState", "PrevSessionId")
        values (${cam}, ${predecessor.EndedAt}, 2, 2, ${predecessor.Id})
        returning *`;
      await setState(cam, { platformState: 1, stateSinceAgo: 13 * HOUR, lastObservedAgo: 40 * MINUTE, lastOnlineAgo: 40 * MINUTE });
      chains.set(cam, { predecessor, successor });
    }
    const db = appDb();
    const poll = new DeviceStatusService(db, new SettingsService(db));
    const { service, emits } = build();

    await poll.applyObservations([{ deviceId: pollFirst, state: 1 }]);
    expect(await service.sweepDevice(pollFirst)).toEqual({ ...NO_CHANGE, discarded: 1 });

    expect(await service.sweepDevice(sweepFirst)).toEqual({ ...NO_CHANGE, discarded: 1 });
    await poll.applyObservations([{ deviceId: sweepFirst, state: 1 }]);

    expect(await service.sweepDevice(pollFirst)).toEqual(NO_CHANGE);
    expect(await service.sweepDevice(sweepFirst)).toEqual(NO_CHANGE);

    for (const cam of [pollFirst, sweepFirst]) {
      const { predecessor, successor } = chains.get(cam)!;
      expect(await sessionsOf(cam)).toEqual([predecessor]);
      expect(emits).toContainEqual(closed(successor.Id as bigint, cam, successor.StartedAt as Date, 2));
    }
    expect(emits).toHaveLength(2);
  });

  it('I1: after a StatusUnknown close, a short outage that replaces the long gap moves the reopen to its end (gaps written by DeviceStatusService)', async () => {
    const cam = await addDevice('SW-I1');
    await insertOpenSession(cam, 120 * MINUTE);
    await setState(cam, { platformState: 1, stateSinceAgo: 120 * MINUTE, lastObservedAgo: 45 * MINUTE, lastOnlineAgo: 45 * MINUTE });
    const db = appDb();
    const poll = new DeviceStatusService(db, new SettingsService(db));
    const { service } = build();

    await poll.applyObservations([{ deviceId: cam, state: 1 }]);
    expect(await service.sweepDevice(cam)).toEqual({ ...NO_CHANGE, closed: 1 });

    await shiftDeviceBack(cam, 7 * MINUTE);
    await poll.applyObservations([{ deviceId: cam, state: 1 }]);
    const [unknownClose] = await sessionsOf(cam);
    const afterShortOutage = await stateOf(cam);
    expect(unknownClose).toMatchObject({ EndReason: 2 });
    expect(afterShortOutage.ObservationGapFrom.getTime()).toBeGreaterThan(unknownClose.EndedAt.getTime());
    expect(afterShortOutage.ObservationGapUntil.getTime() - afterShortOutage.ObservationGapFrom.getTime()).toBeLessThan(
      30 * MINUTE * 1000,
    );

    expect(await service.sweepDevice(cam)).toEqual(NO_CHANGE);

    await shiftDeviceBack(cam, 16 * MINUTE);
    await ctx.sql`update "DeviceState" set "LastObservedAt" = now(), "LastOnlineObservedAt" = now() where "DeviceId" = ${cam}`;
    expect(await service.sweepDevice(cam)).toEqual({ ...NO_CHANGE, opened: 1 });

    const state = await stateOf(cam);
    const rows = await sessionsOf(cam);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ StartedAt: state.ObservationGapUntil, EndedAt: null, StartInferred: 1 });
    expect(rows[1].StartedAt.getTime()).toBeGreaterThan(rows[0].EndedAt.getTime() + 30 * MINUTE * 1000);
  });

  it('discard: a close time at or before the open segment start deletes that segment and emits session:closed with endedAt = its StartedAt', async () => {
    const cam = await addDevice('SW-DISCARD');
    const [previous] = await ctx.sql`
      insert into "TrackingSessions" ("DeviceId", "StartedAt", "EndedAt", "StartInferred", "MatchState", "EndReason")
      values (${cam}, ${ago(13 * HOUR)}, ${ago(60 * MINUTE)}, 1, 2, 5)
      returning *`;
    const [successor] = await ctx.sql`
      insert into "TrackingSessions" ("DeviceId", "StartedAt", "StartInferred", "MatchState", "PrevSessionId")
      values (${cam}, ${previous.EndedAt}, 2, 2, ${previous.Id})
      returning *`;
    await setState(cam, offline(70 * MINUTE));
    const { service, emits } = build();

    expect(await service.sweepDevice(cam)).toEqual({ ...NO_CHANGE, discarded: 1 });

    const rows = await sessionsOf(cam);
    expect(rows).toEqual([previous]);
    expect(emits).toEqual([closed(successor.Id, cam, successor.StartedAt, 1)]);
  });

  it('a split, close or discard decided for a camera without an open session fails that camera and writes nothing', async () => {
    const cam = await addDevice('SW-NO-OPEN');
    await setState(cam, online(20 * MINUTE));
    const { service, emits } = build();
    const at = await dbNow();
    const actions: SessionAction[] = [
      { kind: 'close', endedAt: at, endReason: END_REASON.DEVICE_OFFLINE },
      { kind: 'discard', endReason: END_REASON.STATUS_UNKNOWN },
      {
        kind: 'split',
        at,
        endReason: END_REASON.MAX_SEGMENT,
        successor: { startInferred: START_INFERRED.SPLIT_BOUNDARY, shape: { matchState: MATCH_STATE.AWAITING_MATCH, classification: null } },
      },
    ];

    for (const action of actions) {
      vi.mocked(decide).mockReturnValueOnce([action]);
      await expect(service.sweepDevice(cam)).rejects.toThrow(
        `decide() returned '${action.kind}' with no open session to apply it to`,
      );
    }

    expect(await sessionsOf(cam)).toHaveLength(0);
    expect(emits).toEqual([]);
  });

  it('Review Focus 3: soft-deleted / retired camera with an open session is closed DeviceDeactivated', async () => {
    const deleted = await addDevice('SW-DELETED');
    const retired = await addDevice('SW-RETIRED');
    await ctx.sql`update "Devices" set "IsDeleted" = true, "DeletedAt" = now() where "Id" = ${deleted}`;
    await ctx.sql`update "Devices" set "Status" = 4 where "Id" = ${retired}`;
    const sessions = new Map<bigint, bigint>();
    for (const cam of [deleted, retired]) {
      sessions.set(cam, (await insertOpenSession(cam, 60 * MINUTE)).id);
      await setState(cam, online(60 * MINUTE));
    }
    const { service, emits } = build();

    const before = await dbNow();
    expect(await service.sweepOnce()).toMatchObject({ devices: 2, opened: 0, closed: 2, split: 0, discarded: 0, failed: 0 });
    const after = await dbNow();

    for (const cam of [deleted, retired]) {
      const rows = await sessionsOf(cam);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ Id: sessions.get(cam), EndReason: 10 });
      expect(rows[0].EndedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
      expect(rows[0].EndedAt.getTime()).toBeLessThanOrEqual(after.getTime());
      expect(emits).toContainEqual(closed(rows[0].Id, cam, rows[0].EndedAt, 10));
    }
    expect(emits).toHaveLength(2);
  });

  it('Review Focus 2: never-observed camera is held', async () => {
    const bare = await addDevice('SW-NEVER');
    const bareWithSession = await addDevice('SW-NEVER-OPEN');
    const open = await insertOpenSession(bareWithSession, 60 * MINUTE);
    const { service, emits } = build();
    const before = await sessionsDigest();

    expect(await service.sweepDevice(bare)).toEqual(NO_CHANGE);
    expect(await service.sweepDevice(bareWithSession)).toEqual(NO_CHANGE);
    expect(await service.sweepOnce()).toMatchObject({ devices: 2, ...NO_CHANGE, failed: 0 });

    expect(await sessionsOf(bare)).toHaveLength(0);
    expect(await sessionsOf(bareWithSession)).toMatchObject([{ Id: open.id, EndedAt: null }]);
    expect(await sessionsDigest()).toEqual(before);
    expect(emits).toEqual([]);
  });

  it('Review Focus 5: a Devices row without DeviceState is skipped and failed stays 0', async () => {
    const orphan = await addDevice('SW-ORPHAN', false);
    const cam = await addDevice('SW-WITH-STATE');
    await setState(cam, online(20 * MINUTE));
    const { service } = build();

    expect(await service.sweepOnce()).toMatchObject({ devices: 1, opened: 1, failed: 0 });
    expect(await service.sweepDevice(orphan)).toEqual(NO_CHANGE);
    expect(await sessionsOf(orphan)).toHaveLength(0);
    expect(await sessionsOf(cam)).toHaveLength(1);
  });

  it('never writes WorkOrders (count unchanged across rounds)', async () => {
    const opening = await addDevice('SW-WO-OPEN');
    const capped = await addDevice('SW-WO-CAP');
    const closing = await addDevice('SW-WO-CLOSE');
    await setState(opening, online(20 * MINUTE));
    await insertOpenSession(capped, 12 * HOUR + 5 * MINUTE);
    await setState(capped, online(12 * HOUR + 5 * MINUTE));
    await insertOpenSession(closing, 60 * MINUTE);
    await setState(closing, offline(20 * MINUTE));
    const { service } = build();
    const before = await workOrdersDigest();

    expect(await service.sweepOnce()).toMatchObject({ devices: 3, opened: 1, split: 1, closed: 1, failed: 0 });
    await setState(opening, offline(16 * MINUTE));
    await setState(closing, online(20 * MINUTE));
    expect(await service.sweepOnce()).toMatchObject({ devices: 3, opened: 1, closed: 1, failed: 0 });
    expect(await service.sweepOnce()).toMatchObject({ devices: 3, ...NO_CHANGE, failed: 0 });

    expect(await workOrdersDigest()).toEqual(before);
    const attached = await ctx.sql`
      select count(*)::int as "n" from "TrackingSessions" where "WorkOrderId" is not null or "TeamId" is not null`;
    expect(attached[0].n).toBe(0);
  });

  it('restart: a fresh service instance on unchanged state changes no rows', async () => {
    const opening = await addDevice('SW-RS-OPEN');
    const holding = await addDevice('SW-RS-HOLD');
    const warming = await addDevice('SW-RS-WARM');
    const resting = await addDevice('SW-RS-REST');
    await setState(opening, online(20 * MINUTE));
    await insertOpenSession(holding, 60 * MINUTE);
    await setState(holding, offline(5 * MINUTE));
    await setState(warming, online(5 * MINUTE));
    await insertClosedSession(resting, 120 * MINUTE, 60 * MINUTE);
    await setState(resting, offline(60 * MINUTE));

    const first = build();
    expect(await first.service.sweepOnce()).toMatchObject({ devices: 4, opened: 1, failed: 0 });
    const snapshot = await sessionsDigest();

    const second = build();
    expect(await second.service.sweepOnce()).toMatchObject({ devices: 4, ...NO_CHANGE, failed: 0 });
    expect(await sessionsDigest()).toEqual(snapshot);
    expect(second.emits).toEqual([]);
  });

  it(
    'two sweeps in parallel for 1,000 rounds over 3 cameras with states flipping between rounds: no constraint error, no overlap, at most one open session per camera',
    async () => {
      const cameras = [await addDevice('SW-PAR-1'), await addDevice('SW-PAR-2'), await addDevice('SW-PAR-3')];
      const a = build();
      const b = build();
      const random = seededRandom(20261130);
      const totals = { ...NO_CHANGE };

      for (let round = 0; round < 1000; round++) {
        if (round > 0 && round % 25 === 0) await advanceVirtualClockOneDay();
        for (const cam of cameras) await arrangeRandomState(cam, random);
        const outcomes = await Promise.all(cameras.flatMap((cam) => [a.service.sweepDevice(cam), b.service.sweepDevice(cam)]));
        for (const outcome of outcomes) {
          totals.opened += outcome.opened;
          totals.closed += outcome.closed;
          totals.split += outcome.split;
          totals.discarded += outcome.discarded;
        }
      }

      const [overlaps] = await ctx.sql`
        select count(*)::int as "n" from "TrackingSessions" x
        join "TrackingSessions" y on y."DeviceId" = x."DeviceId" and y."Id" > x."Id"
          and tstzrange(x."StartedAt", x."EndedAt", '[)') && tstzrange(y."StartedAt", y."EndedAt", '[)')`;
      expect(overlaps.n).toBe(0);
      const [multiOpen] = await ctx.sql`
        select count(*)::int as "n" from (
          select "DeviceId" from "TrackingSessions" where "EndedAt" is null group by "DeviceId" having count(*) > 1
        ) m`;
      expect(multiOpen.n).toBe(0);
      const [brokenChain] = await ctx.sql`
        select count(*)::int as "n" from "TrackingSessions" s
        join "TrackingSessions" p on p."Id" = s."PrevSessionId"
        where p."EndedAt" is distinct from s."StartedAt" or p."DeviceId" <> s."DeviceId"`;
      expect(brokenChain.n).toBe(0);
      expect(totals.opened).toBeGreaterThan(0);
      expect(totals.closed).toBeGreaterThan(0);
      expect(totals.split).toBeGreaterThan(0);
      expect(totals.discarded).toBeGreaterThan(0);
    },
    300_000,
  );

  it('tick() returns null and changes nothing when Redis is not ready', async () => {
    const cam = await addDevice('SW-NO-REDIS');
    await setState(cam, online(20 * MINUTE));
    const client = createClient({ url: process.env.REDIS_URL }) as RedisClientType;
    expect(client.isReady).toBe(false);
    const down = build({ lock: new RedisLockService(client) });

    expect(await down.service.tick()).toBeNull();
    expect(await sessionsOf(cam)).toHaveLength(0);
    expect(down.emits).toEqual([]);

    const up = build();
    expect(await up.service.tick()).toMatchObject({ devices: 1, opened: 1, failed: 0 });
    expect(await sessionsOf(cam)).toHaveLength(1);
  });
});

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(random: () => number, choices: readonly T[]): T {
  return choices[Math.floor(random() * choices.length)];
}

const SINCE_MINUTES = [1, 5, 14, 16, 20, 40, 90, 6 * 60, 13 * 60, 26 * 60] as const;

async function arrangeRandomState(cam: bigint, random: () => number): Promise<void> {
  const sinceSeconds = pick(random, SINCE_MINUTES) * MINUTE;
  const fix = { fixAgo: pick(random, [1, 10, 45]) * MINUTE, fixValid: random() < 0.6, atDepot: random() < 0.5 };
  await ctx.sql`update "Devices" set "Status" = ${random() < 0.03 ? 4 : 1} where "Id" = ${cam}`;
  await ctx.sql`delete from "DeviceStatusHistory" where "DeviceId" = ${cam}`;

  switch (pick(random, ['online', 'online', 'offline', 'offline', 'unknown', 'gap', 'history'] as const)) {
    case 'online':
      await setState(cam, { ...online(sinceSeconds), ...fix });
      return;
    case 'offline':
      await setState(cam, { ...offline(sinceSeconds), ...fix });
      return;
    case 'unknown': {
      const staleSeconds = pick(random, [3, 20, 31, 45, 120]) * MINUTE;
      await setState(cam, {
        platformState: pick(random, [1, 2]),
        stateSinceAgo: staleSeconds + sinceSeconds,
        lastObservedAgo: staleSeconds,
        lastOnlineAgo: staleSeconds,
        ...fix,
      });
      return;
    }
    case 'gap': {
      const fromSeconds = pick(random, [10, 40, 90, 200]) * MINUTE;
      const untilSeconds = Math.max(0, fromSeconds - pick(random, [2, 31, 60]) * MINUTE);
      await setState(cam, { ...online(sinceSeconds), gapFromAgo: fromSeconds, gapUntilAgo: untilSeconds, ...fix });
      return;
    }
    case 'history': {
      const offlineSeconds = pick(random, [30, 60, 200]) * MINUTE;
      const backSeconds = Math.max(MINUTE, offlineSeconds - pick(random, [2, 16, 25]) * MINUTE);
      await insertHistory(cam, 2, offlineSeconds);
      await insertHistory(cam, 1, backSeconds);
      await setState(cam, { ...online(backSeconds), ...fix });
      return;
    }
  }
}

async function advanceVirtualClockOneDay(): Promise<void> {
  await ctx.sql`
    do $$
    declare segment record;
    begin
      for segment in select "Id" from "TrackingSessions" order by "StartedAt" loop
        update "TrackingSessions"
        set "StartedAt" = "StartedAt" - interval '24 hours', "EndedAt" = "EndedAt" - interval '24 hours'
        where "Id" = segment."Id";
      end loop;
    end $$`;
}
