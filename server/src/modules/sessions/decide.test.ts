import { describe, expect, it } from 'vitest';
import { decide, type DecideInput, type SessionAction, type SessionSettings, type SessionShape } from './decide';
import { CLASSIFICATION, END_REASON, MATCH_STATE, START_INFERRED } from './session-enums';

const NOW = new Date('2026-11-30T12:00:00Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const SETTINGS: SessionSettings = {
  debounceMinutes: 15,
  mergeGapMinutes: 15,
  unknownMaxMinutes: 30,
  maxSegmentHours: 12,
};

const AWAY: SessionShape = { matchState: MATCH_STATE.AWAITING_MATCH, classification: null };
const AT_BASE: SessionShape = { matchState: MATCH_STATE.CLASSIFIED, classification: CLASSIFICATION.IDLE_OR_CHARGING };

type DeviceFacts = DecideInput['device'];
type OpenSession = NonNullable<DecideInput['open']>;
type OfflineSpan = DecideInput['offlineSpans'][number];

function ago(ms: number): Date {
  return new Date(NOW.getTime() - ms);
}

function later(ms: number): Date {
  return new Date(NOW.getTime() + ms);
}

function onlineDevice(overrides: Partial<DeviceFacts> = {}): DeviceFacts {
  return {
    active: true,
    effective: 'online',
    stateSince: ago(2 * HOUR),
    lastObservedAt: ago(10 * SECOND),
    lastOnlineObservedAt: ago(10 * SECOND),
    atBase: null,
    gap: null,
    ...overrides,
  };
}

function offlineDevice(since: Date, overrides: Partial<DeviceFacts> = {}): DeviceFacts {
  return onlineDevice({
    effective: 'offline',
    stateSince: since,
    lastOnlineObservedAt: new Date(since.getTime() - 20 * SECOND),
    ...overrides,
  });
}

function unknownDevice(lastObservedAt: Date, overrides: Partial<DeviceFacts> = {}): DeviceFacts {
  return onlineDevice({
    effective: 'unknown',
    stateSince: ago(5 * HOUR),
    lastObservedAt,
    lastOnlineObservedAt: lastObservedAt,
    ...overrides,
  });
}

const NEVER_OBSERVED: DeviceFacts = {
  active: true,
  effective: 'unknown',
  stateSince: null,
  lastObservedAt: null,
  lastOnlineObservedAt: null,
  atBase: null,
  gap: null,
};

function session(startedAt: Date, shape: SessionShape = AWAY): OpenSession {
  return { startedAt, shape };
}

function input(
  parts: {
    now?: Date;
    device?: DeviceFacts;
    open?: OpenSession | null;
    offlineSpans?: OfflineSpan[];
    lastEndedAt?: Date | null;
  } = {},
): DecideInput {
  return {
    now: parts.now ?? NOW,
    device: parts.device ?? onlineDevice(),
    open: parts.open ?? null,
    offlineSpans: parts.offlineSpans ?? [],
    lastEndedAt: parts.lastEndedAt ?? null,
  };
}

function opened(startedAt: Date, shape: SessionShape = AWAY): SessionAction {
  return { kind: 'open', startedAt, startInferred: START_INFERRED.OBSERVED, shape };
}

function capSplit(at: Date, shape: SessionShape = AWAY): SessionAction {
  return {
    kind: 'split',
    at,
    endReason: END_REASON.MAX_SEGMENT,
    successor: { startInferred: START_INFERRED.SPLIT_BOUNDARY, shape },
  };
}

function baseSplit(at: Date, shape: SessionShape): SessionAction {
  return {
    kind: 'split',
    at,
    endReason: END_REASON.AT_BASE_CHANGED,
    successor: { startInferred: START_INFERRED.SPLIT_BOUNDARY, shape },
  };
}

function closed(endedAt: Date, endReason: number): SessionAction {
  return { kind: 'close', endedAt, endReason };
}

function discarded(endReason: number): SessionAction {
  return { kind: 'discard', endReason };
}

describe('rule 1 — open session on a camera that is no longer active', () => {
  it('deactivated device: closes at now, caps applied first', () => {
    const startedAt = ago(30 * HOUR);
    const result = decide(
      input({ device: onlineDevice({ active: false }), open: session(startedAt) }),
      SETTINGS,
    );
    expect(result).toEqual([
      capSplit(ago(18 * HOUR)),
      capSplit(ago(6 * HOUR)),
      closed(NOW, END_REASON.DEVICE_DEACTIVATED),
    ]);
  });

  it('closes at now without a split when younger than the cap', () => {
    const result = decide(input({ device: onlineDevice({ active: false }), open: session(ago(HOUR)) }), SETTINGS);
    expect(result).toEqual([closed(NOW, END_REASON.DEVICE_DEACTIVATED)]);
  });

  it('closes at now while offline or unknown has not yet reached its threshold', () => {
    const offline = decide(
      input({ device: offlineDevice(ago(5 * MINUTE), { active: false }), open: session(ago(HOUR)) }),
      SETTINGS,
    );
    const unknown = decide(
      input({ device: unknownDevice(ago(5 * MINUTE), { active: false }), open: session(ago(HOUR)) }),
      SETTINGS,
    );
    expect(offline).toEqual([closed(NOW, END_REASON.DEVICE_DEACTIVATED)]);
    expect(unknown).toEqual([closed(NOW, END_REASON.DEVICE_DEACTIVATED)]);
  });

  it('an earlier offline span (rule 4a) wins over deactivation', () => {
    const result = decide(
      input({
        device: onlineDevice({ active: false, stateSince: ago(20 * MINUTE) }),
        open: session(ago(2 * HOUR)),
        offlineSpans: [{ from: ago(50 * MINUTE), until: ago(20 * MINUTE) }],
      }),
      SETTINGS,
    );
    expect(result).toEqual([closed(ago(50 * MINUTE), END_REASON.DEVICE_OFFLINE)]);
  });

  it('a tie with rule 4a at now goes to rule 1', () => {
    const result = decide(
      input({
        device: offlineDevice(NOW, { active: false }),
        open: session(ago(HOUR)),
        offlineSpans: [{ from: NOW, until: null }],
      }),
      { ...SETTINGS, mergeGapMinutes: 0 },
    );
    expect(result).toEqual([closed(NOW, END_REASON.DEVICE_DEACTIVATED)]);
  });

  it('retired exactly one cap after StartedAt does not split at the boundary equal to now', () => {
    const result = decide(
      input({ device: onlineDevice({ active: false }), open: session(ago(12 * HOUR)) }),
      SETTINGS,
    );
    expect(result).toEqual([closed(NOW, END_REASON.DEVICE_DEACTIVATED)]);
  });
});

describe('rule 1b — no open session, camera not active', () => {
  it('does nothing for an inactive camera even when online past debounce', () => {
    const result = decide(input({ device: onlineDevice({ active: false, stateSince: ago(3 * HOUR) }) }), SETTINGS);
    expect(result).toEqual([]);
  });
});

describe('rule 2 — no open session, online past debounce', () => {
  it('opens after debounce at StateSince', () => {
    const result = decide(input({ device: onlineDevice({ stateSince: ago(20 * MINUTE) }) }), SETTINGS);
    expect(result).toEqual([opened(ago(20 * MINUTE))]);
  });

  it('does not open before debounce', () => {
    const result = decide(input({ device: onlineDevice({ stateSince: ago(15 * MINUTE - 1) }) }), SETTINGS);
    expect(result).toEqual([]);
  });

  it('opens when now − onlineFrom equals the debounce exactly', () => {
    const result = decide(input({ device: onlineDevice({ stateSince: ago(15 * MINUTE) }) }), SETTINGS);
    expect(result).toEqual([opened(ago(15 * MINUTE))]);
  });

  it('opens no earlier than lastEndedAt', () => {
    const device = onlineDevice({ stateSince: ago(2 * HOUR) });
    expect(decide(input({ device, lastEndedAt: ago(20 * MINUTE) }), SETTINGS)).toEqual([opened(ago(20 * MINUTE))]);
    expect(decide(input({ device, lastEndedAt: ago(10 * MINUTE) }), SETTINGS)).toEqual([]);
  });

  it('opens Classified IdleOrCharging at base, AwaitingMatch elsewhere, AwaitingMatch when atBase is null', () => {
    const since = ago(20 * MINUTE);
    const atBase = decide(input({ device: onlineDevice({ stateSince: since, atBase: true }) }), SETTINGS);
    const away = decide(input({ device: onlineDevice({ stateSince: since, atBase: false }) }), SETTINGS);
    const unknownFix = decide(input({ device: onlineDevice({ stateSince: since, atBase: null }) }), SETTINGS);
    expect(atBase).toEqual([opened(since, { matchState: 4, classification: 1 })]);
    expect(away).toEqual([opened(since, { matchState: 2, classification: null })]);
    expect(unknownFix).toEqual([opened(since, { matchState: 2, classification: null })]);
  });

  it('opens at gap.until when the gap is at least unknown max', () => {
    const gap = { from: ago(90 * MINUTE), until: ago(40 * MINUTE) };
    const result = decide(input({ device: onlineDevice({ stateSince: ago(3 * HOUR), gap }) }), SETTINGS);
    expect(result).toEqual([opened(ago(40 * MINUTE))]);
  });

  it('opens at StateSince when the gap is shorter than unknown max', () => {
    const gap = { from: ago(60 * MINUTE), until: ago(31 * MINUTE) };
    const result = decide(input({ device: onlineDevice({ stateSince: ago(3 * HOUR), gap }) }), SETTINGS);
    expect(result).toEqual([opened(ago(3 * HOUR))]);
  });

  it('a long gap that ended before lastEndedAt does not move onlineFrom back', () => {
    const gap = { from: ago(3 * HOUR), until: ago(2 * HOUR) };
    const result = decide(
      input({ device: onlineDevice({ stateSince: ago(4 * HOUR), gap }), lastEndedAt: ago(30 * MINUTE) }),
      SETTINGS,
    );
    expect(result).toEqual([opened(ago(30 * MINUTE))]);
  });

  it('a long gap that ended recently waits for debounce after gap.until', () => {
    const gap = { from: ago(2 * HOUR), until: ago(5 * MINUTE) };
    const result = decide(input({ device: onlineDevice({ stateSince: ago(3 * HOUR), gap }) }), SETTINGS);
    expect(result).toEqual([]);
  });

  it('ignores a missing StateSince and opens from the remaining terms', () => {
    const result = decide(
      input({ device: onlineDevice({ stateSince: null }), lastEndedAt: ago(20 * MINUTE) }),
      SETTINGS,
    );
    expect(result).toEqual([opened(ago(20 * MINUTE))]);
  });

  it('does not open when StateSince, a long gap and lastEndedAt are all missing', () => {
    const shortGap = { from: ago(20 * MINUTE), until: ago(19 * MINUTE) };
    expect(decide(input({ device: onlineDevice({ stateSince: null }) }), SETTINGS)).toEqual([]);
    expect(decide(input({ device: onlineDevice({ stateSince: null, gap: shortGap }) }), SETTINGS)).toEqual([]);
  });

  it('I1: a short outage that replaced the long gap after a StatusUnknown close moves the reopen to its end, never back to the close', () => {
    const closedAt = ago(51 * MINUTE);
    const shortGap = { from: ago(6 * MINUTE), until: ago(MINUTE) };
    const device = onlineDevice({ stateSince: ago(111 * MINUTE), gap: shortGap });

    expect(decide(input({ device, lastEndedAt: closedAt }), SETTINGS)).toEqual([]);
    expect(decide(input({ now: later(14 * MINUTE - 1), device, lastEndedAt: closedAt }), SETTINGS)).toEqual([]);
    expect(decide(input({ now: later(14 * MINUTE), device, lastEndedAt: closedAt }), SETTINGS)).toEqual([
      opened(shortGap.until),
    ]);
  });

  it('I1: after a cap successor was discarded, a short outage after the split moves the reopen to its end', () => {
    const splitAt = ago(41 * MINUTE);
    const shortGap = { from: ago(8 * MINUTE), until: ago(3 * MINUTE) };
    const device = onlineDevice({ stateSince: ago(13 * HOUR), gap: shortGap });

    expect(decide(input({ device, lastEndedAt: splitAt }), SETTINGS)).toEqual([]);
    expect(decide(input({ now: later(12 * MINUTE), device, lastEndedAt: splitAt }), SETTINGS)).toEqual([
      opened(shortGap.until),
    ]);
  });

  it('a short gap that ended at or before lastEndedAt leaves the reopen at lastEndedAt', () => {
    const lastEndedAt = ago(30 * MINUTE);
    const device = onlineDevice({ stateSince: ago(3 * HOUR), gap: { from: ago(40 * MINUTE), until: lastEndedAt } });
    expect(decide(input({ device, lastEndedAt }), SETTINGS)).toEqual([opened(lastEndedAt)]);
  });

  it('a short gap does not move onlineFrom when the camera came online after lastEndedAt', () => {
    const stateSince = ago(2 * HOUR);
    const device = onlineDevice({ stateSince, gap: { from: ago(20 * MINUTE), until: ago(15 * MINUTE) } });
    expect(decide(input({ device, lastEndedAt: ago(3 * HOUR) }), SETTINGS)).toEqual([opened(stateSince)]);
    expect(decide(input({ device, lastEndedAt: stateSince }), SETTINGS)).toEqual([opened(stateSince)]);
  });
});

describe('rule 3 — no open session, camera not online', () => {
  it('does not open while offline or unknown', () => {
    expect(decide(input({ device: offlineDevice(ago(3 * HOUR)) }), SETTINGS)).toEqual([]);
    expect(decide(input({ device: unknownDevice(ago(3 * HOUR)) }), SETTINGS)).toEqual([]);
  });
});

describe('rule 4a — offline span recorded in history', () => {
  it('rule 4a: offline span ≥ merge gap already ended (device online again) closes at span.from', () => {
    const result = decide(
      input({
        device: onlineDevice({ stateSince: ago(10 * MINUTE) }),
        open: session(ago(3 * HOUR)),
        offlineSpans: [{ from: ago(40 * MINUTE), until: ago(10 * MINUTE) }],
      }),
      SETTINGS,
    );
    expect(result).toEqual([closed(ago(40 * MINUTE), END_REASON.DEVICE_OFFLINE)]);
  });

  it('ignores a finished span shorter than the merge gap', () => {
    const result = decide(
      input({
        device: onlineDevice({ stateSince: ago(10 * MINUTE) }),
        open: session(ago(3 * HOUR)),
        offlineSpans: [{ from: ago(25 * MINUTE - 1), until: ago(10 * MINUTE) }],
      }),
      SETTINGS,
    );
    expect(result).toEqual([]);
  });

  it('counts a finished span exactly the merge gap long', () => {
    const result = decide(
      input({
        device: onlineDevice({ stateSince: ago(10 * MINUTE) }),
        open: session(ago(3 * HOUR)),
        offlineSpans: [{ from: ago(25 * MINUTE), until: ago(10 * MINUTE) }],
      }),
      SETTINGS,
    );
    expect(result).toEqual([closed(ago(25 * MINUTE), END_REASON.DEVICE_OFFLINE)]);
  });

  it('ignores spans that start at or before StartedAt', () => {
    const startedAt = ago(3 * HOUR);
    const result = decide(
      input({
        device: onlineDevice({ stateSince: ago(10 * MINUTE) }),
        open: session(startedAt),
        offlineSpans: [
          { from: startedAt, until: ago(2 * HOUR) },
          { from: ago(4 * HOUR), until: ago(150 * MINUTE) },
        ],
      }),
      SETTINGS,
    );
    expect(result).toEqual([]);
  });

  it('counts an ongoing span once now − from ≥ merge gap', () => {
    const result = decide(
      input({
        device: unknownDevice(ago(5 * MINUTE)),
        open: session(ago(3 * HOUR)),
        offlineSpans: [{ from: ago(15 * MINUTE), until: null }],
      }),
      SETTINGS,
    );
    expect(result).toEqual([closed(ago(15 * MINUTE), END_REASON.DEVICE_OFFLINE)]);
  });

  it('ignores an ongoing span younger than the merge gap', () => {
    const result = decide(
      input({
        device: offlineDevice(ago(10 * MINUTE)),
        open: session(ago(3 * HOUR)),
        offlineSpans: [{ from: ago(10 * MINUTE), until: null }],
      }),
      SETTINGS,
    );
    expect(result).toEqual([]);
  });

  it('closes at the earliest qualifying span even when spans arrive unsorted', () => {
    const result = decide(
      input({
        device: onlineDevice({ stateSince: ago(10 * MINUTE) }),
        open: session(ago(3 * HOUR)),
        offlineSpans: [
          { from: ago(30 * MINUTE), until: ago(10 * MINUTE) },
          { from: ago(2 * HOUR), until: ago(HOUR) },
          { from: ago(150 * MINUTE), until: ago(145 * MINUTE) },
        ],
      }),
      SETTINGS,
    );
    expect(result).toEqual([closed(ago(2 * HOUR), END_REASON.DEVICE_OFFLINE)]);
  });
});

describe('rule 5a — observation gap after StartedAt', () => {
  it('rule 5a: gap ≥ unknown max after StartedAt closes at gap.from; next open starts at gap.until after debounce', () => {
    const gap = { from: ago(90 * MINUTE), until: ago(20 * MINUTE) };
    const device = onlineDevice({ stateSince: ago(3 * HOUR), gap });

    const close = decide(input({ device, open: session(ago(3 * HOUR)) }), SETTINGS);
    expect(close).toEqual([closed(gap.from, END_REASON.STATUS_UNKNOWN)]);

    const tooEarly = decide(input({ now: ago(6 * MINUTE), device, lastEndedAt: gap.from }), SETTINGS);
    expect(tooEarly).toEqual([]);

    const reopen = decide(input({ device, lastEndedAt: gap.from }), SETTINGS);
    expect(reopen).toEqual([opened(gap.until)]);
  });

  it('gap shorter than unknown max is ignored', () => {
    const gap = { from: ago(50 * MINUTE), until: ago(20 * MINUTE + 1) };
    const result = decide(
      input({ device: onlineDevice({ stateSince: ago(3 * HOUR), gap }), open: session(ago(3 * HOUR)) }),
      SETTINGS,
    );
    expect(result).toEqual([]);
  });

  it('closes when the gap is exactly unknown max long', () => {
    const gap = { from: ago(50 * MINUTE), until: ago(20 * MINUTE) };
    const result = decide(
      input({ device: onlineDevice({ stateSince: ago(3 * HOUR), gap }), open: session(ago(3 * HOUR)) }),
      SETTINGS,
    );
    expect(result).toEqual([closed(gap.from, END_REASON.STATUS_UNKNOWN)]);
  });

  it('I2: discards the open segment when a long gap began at or before StartedAt and ended after it', () => {
    const gap = { from: ago(3 * HOUR), until: ago(HOUR) };
    const device = onlineDevice({ stateSince: ago(4 * HOUR), gap });
    expect(decide(input({ device, open: session(gap.from) }), SETTINGS)).toEqual([discarded(END_REASON.STATUS_UNKNOWN)]);
    expect(decide(input({ device, open: session(ago(2 * HOUR)) }), SETTINGS)).toEqual([
      discarded(END_REASON.STATUS_UNKNOWN),
    ]);
  });

  it('ignores a long gap that ended at or before StartedAt', () => {
    const gap = { from: ago(3 * HOUR), until: ago(HOUR) };
    const device = onlineDevice({ stateSince: ago(4 * HOUR), gap });
    expect(decide(input({ device, open: session(gap.until) }), SETTINGS)).toEqual([]);
    expect(decide(input({ device, open: session(ago(30 * MINUTE)) }), SETTINGS)).toEqual([]);
  });

  it('I2: GpsPoll first and sweep first agree for a cap successor that starts inside an outage ≥ unknown max', () => {
    const lastSeen = ago(40 * MINUTE);
    const splitAt = ago(39 * MINUTE);
    const open = session(splitAt);
    const pollFirst = decide(
      input({
        device: onlineDevice({ stateSince: ago(13 * HOUR), gap: { from: lastSeen, until: ago(SECOND) } }),
        open,
        lastEndedAt: splitAt,
      }),
      SETTINGS,
    );
    const sweepFirst = decide(
      input({ device: unknownDevice(lastSeen, { stateSince: ago(13 * HOUR) }), open, lastEndedAt: splitAt }),
      SETTINGS,
    );
    expect(pollFirst).toEqual([discarded(END_REASON.STATUS_UNKNOWN)]);
    expect(sweepFirst).toEqual(pollFirst);
  });

  it('I2: GpsPoll first and sweep first agree for a session opened at its only observation, then an outage ≥ unknown max', () => {
    const devSettings = { ...SETTINGS, debounceMinutes: 1, mergeGapMinutes: 1, unknownMaxMinutes: 5 };
    const seenOnce = ago(8 * MINUTE);
    const open = session(seenOnce);
    const pollFirst = decide(
      input({ device: onlineDevice({ stateSince: seenOnce, gap: { from: seenOnce, until: ago(SECOND) } }), open }),
      devSettings,
    );
    const sweepFirst = decide(input({ device: unknownDevice(seenOnce, { stateSince: seenOnce }), open }), devSettings);
    expect(pollFirst).toEqual([discarded(END_REASON.STATUS_UNKNOWN)]);
    expect(sweepFirst).toEqual(pollFirst);
  });
});

describe('rule 4 — open session, offline past the merge gap', () => {
  it('closes at StateSince after merge gap (DeviceOffline)', () => {
    const result = decide(input({ device: offlineDevice(ago(15 * MINUTE)), open: session(ago(2 * HOUR)) }), SETTINGS);
    expect(result).toEqual([closed(ago(15 * MINUTE), END_REASON.DEVICE_OFFLINE)]);
  });

  it('holds an offline shorter than the merge gap', () => {
    const result = decide(
      input({ device: offlineDevice(ago(15 * MINUTE - 1)), open: session(ago(2 * HOUR)) }),
      SETTINGS,
    );
    expect(result).toEqual([]);
  });

  it('merge gap 0 closes as soon as the camera is seen offline', () => {
    const result = decide(
      input({ device: offlineDevice(ago(SECOND)), open: session(ago(2 * HOUR)) }),
      { ...SETTINGS, mergeGapMinutes: 0 },
    );
    expect(result).toEqual([closed(ago(SECOND), END_REASON.DEVICE_OFFLINE)]);
  });
});

describe('rule 5 — open session, unknown past unknown max', () => {
  it('closes at LastOnlineObservedAt after unknown max (StatusUnknown)', () => {
    const device = unknownDevice(ago(30 * MINUTE), { lastOnlineObservedAt: ago(36 * MINUTE) });
    const result = decide(input({ device, open: session(ago(3 * HOUR)) }), SETTINGS);
    expect(result).toEqual([closed(ago(36 * MINUTE), END_REASON.STATUS_UNKNOWN)]);
  });

  it('holds while unknown is shorter than unknown max', () => {
    const result = decide(
      input({ device: unknownDevice(ago(30 * MINUTE - 1)), open: session(ago(3 * HOUR)) }),
      SETTINGS,
    );
    expect(result).toEqual([]);
  });

  it('holds when the camera was never seen online', () => {
    const device = unknownDevice(ago(2 * HOUR), { lastOnlineObservedAt: null });
    expect(decide(input({ device, open: session(ago(3 * HOUR)) }), SETTINGS)).toEqual([]);
  });
});

describe('earliest close wins', () => {
  it('earliest candidate wins when 4a and 5 both apply', () => {
    const spanFirst = decide(
      input({
        device: unknownDevice(ago(40 * MINUTE)),
        open: session(ago(5 * HOUR)),
        offlineSpans: [{ from: ago(3 * HOUR), until: ago(2 * HOUR) }],
      }),
      SETTINGS,
    );
    expect(spanFirst).toEqual([closed(ago(3 * HOUR), END_REASON.DEVICE_OFFLINE)]);

    const unknownFirst = decide(
      input({
        device: unknownDevice(ago(35 * MINUTE), { lastOnlineObservedAt: ago(50 * MINUTE) }),
        open: session(ago(5 * HOUR)),
        offlineSpans: [{ from: ago(35 * MINUTE), until: null }],
      }),
      SETTINGS,
    );
    expect(unknownFirst).toEqual([closed(ago(50 * MINUTE), END_REASON.STATUS_UNKNOWN)]);
  });

  it('an offline span before the gap wins over the gap (4a before 5a)', () => {
    const result = decide(
      input({
        device: onlineDevice({ stateSince: ago(2 * HOUR), gap: { from: ago(90 * MINUTE), until: ago(30 * MINUTE) } }),
        open: session(ago(5 * HOUR)),
        offlineSpans: [{ from: ago(3 * HOUR), until: ago(2 * HOUR) }],
      }),
      SETTINGS,
    );
    expect(result).toEqual([closed(ago(3 * HOUR), END_REASON.DEVICE_OFFLINE)]);
  });

  it('a gap before the current offline wins over it (5a before 4)', () => {
    const result = decide(
      input({
        device: offlineDevice(ago(20 * MINUTE), { gap: { from: ago(2 * HOUR), until: ago(80 * MINUTE) } }),
        open: session(ago(5 * HOUR)),
      }),
      SETTINGS,
    );
    expect(result).toEqual([closed(ago(2 * HOUR), END_REASON.STATUS_UNKNOWN)]);
  });

  it('ties go to the lower rule number: 4a before 5a, 5a before 4', () => {
    const at = ago(2 * HOUR);
    const spanAndGap = decide(
      input({
        device: onlineDevice({ stateSince: ago(10 * MINUTE), gap: { from: at, until: ago(HOUR) } }),
        open: session(ago(5 * HOUR)),
        offlineSpans: [{ from: at, until: ago(10 * MINUTE) }],
      }),
      SETTINGS,
    );
    expect(spanAndGap).toEqual([closed(at, END_REASON.DEVICE_OFFLINE)]);

    const gapAndOffline = decide(
      input({
        device: offlineDevice(at, { gap: { from: at, until: ago(HOUR) } }),
        open: session(ago(5 * HOUR)),
      }),
      SETTINGS,
    );
    expect(gapAndOffline).toEqual([closed(at, END_REASON.STATUS_UNKNOWN)]);
  });
});

describe('rule 7 — cap while online', () => {
  it('splits at the cap while online (MaxSegment, same shape, SplitBoundary)', () => {
    const result = decide(input({ open: session(ago(12 * HOUR + 5 * MINUTE)) }), SETTINGS);
    expect(result).toEqual([capSplit(ago(5 * MINUTE), AWAY)]);
  });

  it('splits when the cap boundary is exactly now', () => {
    const result = decide(input({ open: session(ago(12 * HOUR)) }), SETTINGS);
    expect(result).toEqual([capSplit(NOW)]);
  });

  it('does not split before the cap', () => {
    const result = decide(input({ open: session(ago(12 * HOUR - 1)) }), SETTINGS);
    expect(result).toEqual([]);
  });

  it('catches up several caps in one call', () => {
    const result = decide(input({ open: session(ago(40 * HOUR)) }), SETTINGS);
    expect(result).toEqual([capSplit(ago(28 * HOUR)), capSplit(ago(16 * HOUR)), capSplit(ago(4 * HOUR))]);
  });

  it('keeps the Classified shape across cap splits', () => {
    const result = decide(
      input({ device: onlineDevice({ atBase: true }), open: session(ago(13 * HOUR), AT_BASE) }),
      SETTINGS,
    );
    expect(result).toEqual([capSplit(ago(HOUR), AT_BASE)]);
  });

  it('Review Focus 1: cap lowered 12 → 1 on a 5 h session gives 5 splits', () => {
    const startedAt = ago(5 * HOUR);
    const result = decide(input({ open: session(startedAt) }), { ...SETTINGS, maxSegmentHours: 1 });
    expect(result).toEqual([
      capSplit(ago(4 * HOUR)),
      capSplit(ago(3 * HOUR)),
      capSplit(ago(2 * HOUR)),
      capSplit(ago(HOUR)),
      capSplit(NOW),
    ]);
    const starts = [startedAt, ...result.map((a) => (a.kind === 'split' ? a.at : NOW))];
    const lengths = starts.slice(1).map((at, i) => at.getTime() - starts[i].getTime());
    expect(lengths).toEqual([HOUR, HOUR, HOUR, HOUR, HOUR]);
  });

  it('a cap that is not a positive number of hours never splits', () => {
    const open = session(ago(40 * HOUR));
    expect(decide(input({ open }), { ...SETTINGS, maxSegmentHours: 0 })).toEqual([]);
    expect(decide(input({ open }), { ...SETTINGS, maxSegmentHours: Number.NaN })).toEqual([]);
  });

  it('does not split at the cap while offline or unknown is pending', () => {
    const open = session(ago(13 * HOUR));
    expect(decide(input({ device: offlineDevice(ago(5 * MINUTE)), open }), SETTINGS)).toEqual([]);
    expect(decide(input({ device: unknownDevice(ago(5 * MINUTE)), open }), SETTINGS)).toEqual([]);
  });
});

describe('rule 9 — at-base change while online', () => {
  it('at-base change splits at now; stale fix (atBase null) never splits', () => {
    const entering = decide(
      input({ device: onlineDevice({ atBase: true }), open: session(ago(HOUR), AWAY) }),
      SETTINGS,
    );
    expect(entering).toEqual([baseSplit(NOW, AT_BASE)]);

    const staleAtBase = decide(
      input({ device: onlineDevice({ atBase: null }), open: session(ago(HOUR), AT_BASE) }),
      SETTINGS,
    );
    const staleAway = decide(input({ device: onlineDevice({ atBase: null }), open: session(ago(HOUR), AWAY) }), SETTINGS);
    expect(staleAtBase).toEqual([]);
    expect(staleAway).toEqual([]);
  });

  it('leaving base splits to AwaitingMatch', () => {
    const result = decide(
      input({ device: onlineDevice({ atBase: false }), open: session(ago(HOUR), AT_BASE) }),
      SETTINGS,
    );
    expect(result).toEqual([baseSplit(NOW, AWAY)]);
  });

  it('an unchanged base status does not split', () => {
    expect(decide(input({ device: onlineDevice({ atBase: false }), open: session(ago(HOUR), AWAY) }), SETTINGS)).toEqual(
      [],
    );
    expect(
      decide(input({ device: onlineDevice({ atBase: true }), open: session(ago(HOUR), AT_BASE) }), SETTINGS),
    ).toEqual([]);
  });

  it('does not split for a base change while offline or unknown', () => {
    const open = session(ago(HOUR), AWAY);
    expect(decide(input({ device: offlineDevice(ago(5 * MINUTE), { atBase: true }), open }), SETTINGS)).toEqual([]);
    expect(decide(input({ device: unknownDevice(ago(5 * MINUTE), { atBase: true }), open }), SETTINGS)).toEqual([]);
  });

  it('splits the caps first, then the base change at now', () => {
    const result = decide(
      input({ device: onlineDevice({ atBase: true }), open: session(ago(13 * HOUR), AWAY) }),
      SETTINGS,
    );
    expect(result).toEqual([capSplit(ago(HOUR), AWAY), baseSplit(NOW, AT_BASE)]);
  });

  it('skips the base change when the last segment starts at now (no zero-length segment)', () => {
    const result = decide(
      input({ device: onlineDevice({ atBase: true }), open: session(ago(12 * HOUR), AWAY) }),
      SETTINGS,
    );
    expect(result).toEqual([capSplit(NOW, AWAY)]);
  });
});

describe('cap rule on every close', () => {
  it('splits caps before a late close (offline after cap)', () => {
    const result = decide(input({ device: offlineDevice(ago(HOUR)), open: session(ago(14 * HOUR)) }), SETTINGS);
    expect(result).toEqual([capSplit(ago(2 * HOUR)), closed(ago(HOUR), END_REASON.DEVICE_OFFLINE)]);
  });

  it('splits caps before a StatusUnknown close', () => {
    const result = decide(input({ device: unknownDevice(ago(HOUR)), open: session(ago(30 * HOUR)) }), SETTINGS);
    expect(result).toEqual([
      capSplit(ago(18 * HOUR)),
      capSplit(ago(6 * HOUR)),
      closed(ago(HOUR), END_REASON.STATUS_UNKNOWN),
    ]);
  });

  it('splits caps before a 4a close and keeps the shape', () => {
    const result = decide(
      input({
        device: onlineDevice({ stateSince: ago(30 * MINUTE), atBase: true }),
        open: session(ago(26 * HOUR), AT_BASE),
        offlineSpans: [{ from: ago(HOUR), until: ago(30 * MINUTE) }],
      }),
      SETTINGS,
    );
    expect(result).toEqual([
      capSplit(ago(14 * HOUR), AT_BASE),
      capSplit(ago(2 * HOUR), AT_BASE),
      closed(ago(HOUR), END_REASON.DEVICE_OFFLINE),
    ]);
  });

  it('splits caps before a 5a close', () => {
    const gap = { from: ago(HOUR), until: ago(10 * MINUTE) };
    const result = decide(
      input({ device: onlineDevice({ stateSince: ago(20 * HOUR), gap }), open: session(ago(14 * HOUR)) }),
      SETTINGS,
    );
    expect(result).toEqual([capSplit(ago(2 * HOUR)), closed(gap.from, END_REASON.STATUS_UNKNOWN)]);
  });

  it('does not split at a boundary equal to the close time', () => {
    const result = decide(input({ device: offlineDevice(ago(HOUR)), open: session(ago(13 * HOUR)) }), SETTINGS);
    expect(result).toEqual([closed(ago(HOUR), END_REASON.DEVICE_OFFLINE)]);
  });
});

describe('close time at or before the last segment start', () => {
  it('discards when the close time ≤ the last segment start', () => {
    const boundary = ago(40 * MINUTE);
    const device = unknownDevice(ago(40 * MINUTE + 30 * SECOND));
    const result = decide(input({ device, open: session(boundary) }), SETTINGS);
    expect(result).toEqual([discarded(END_REASON.STATUS_UNKNOWN)]);
  });

  it('discards when the close time equals StartedAt', () => {
    const startedAt = ago(HOUR);
    const result = decide(input({ device: offlineDevice(startedAt), open: session(startedAt) }), SETTINGS);
    expect(result).toEqual([discarded(END_REASON.DEVICE_OFFLINE)]);
  });

  it('closes when the close time is 1 ms after StartedAt', () => {
    const startedAt = ago(HOUR);
    const offlineAt = new Date(startedAt.getTime() + 1);
    const result = decide(input({ device: offlineDevice(offlineAt), open: session(startedAt) }), SETTINGS);
    expect(result).toEqual([closed(offlineAt, END_REASON.DEVICE_OFFLINE)]);
  });
});

describe('rule 12 — hold', () => {
  it('holds a short offline (< merge gap) and a short unknown (< unknown max)', () => {
    const open = session(ago(HOUR));
    expect(decide(input({ device: offlineDevice(ago(10 * MINUTE)), open }), SETTINGS)).toEqual([]);
    expect(decide(input({ device: unknownDevice(ago(20 * MINUTE)), open }), SETTINGS)).toEqual([]);
  });

  it('holds an online session younger than the cap with an unchanged base', () => {
    expect(decide(input({ open: session(ago(HOUR)) }), SETTINGS)).toEqual([]);
  });

  it('Review Focus 2: never-observed device holds without throwing', () => {
    expect(() => decide(input({ device: NEVER_OBSERVED }), SETTINGS)).not.toThrow();
    expect(decide(input({ device: NEVER_OBSERVED }), SETTINGS)).toEqual([]);
    expect(decide(input({ device: NEVER_OBSERVED, lastEndedAt: ago(HOUR) }), SETTINGS)).toEqual([]);
    expect(decide(input({ device: NEVER_OBSERVED, open: session(ago(HOUR)) }), SETTINGS)).toEqual([]);
  });
});

describe('scenarios', () => {
  it('battery swap faster than the merge gap keeps the session', () => {
    const result = decide(
      input({
        device: onlineDevice({ stateSince: ago(3 * MINUTE) }),
        open: session(ago(2 * HOUR)),
        offlineSpans: [{ from: ago(10 * MINUTE), until: ago(3 * MINUTE) }],
      }),
      SETTINGS,
    );
    expect(result).toEqual([]);
  });

  it('battery swap slower than the merge gap closes, then reopens no earlier than the old EndedAt', () => {
    const offlineAt = ago(20 * MINUTE);
    const close = decide(input({ device: offlineDevice(offlineAt), open: session(ago(2 * HOUR)) }), SETTINGS);
    expect(close).toEqual([closed(offlineAt, END_REASON.DEVICE_OFFLINE)]);

    const backOnlineAt = later(2 * MINUTE);
    const device = onlineDevice({ stateSince: backOnlineAt });
    expect(decide(input({ now: later(10 * MINUTE), device, lastEndedAt: offlineAt }), SETTINGS)).toEqual([]);

    const reopen = decide(input({ now: later(17 * MINUTE), device, lastEndedAt: offlineAt }), SETTINGS);
    expect(reopen).toEqual([opened(backOnlineAt)]);
    expect(backOnlineAt.getTime()).toBeGreaterThanOrEqual(offlineAt.getTime());
  });

  it('flapping online ↔ offline keeps the open session and never opens a new one', () => {
    const flaps: OfflineSpan[] = [
      { from: ago(30 * MINUTE), until: ago(28 * MINUTE) },
      { from: ago(25 * MINUTE), until: ago(23 * MINUTE) },
      { from: ago(20 * MINUTE), until: ago(18 * MINUTE) },
      { from: ago(15 * MINUTE), until: ago(13 * MINUTE) },
      { from: ago(5 * MINUTE), until: ago(3 * MINUTE) },
    ];
    const open = session(ago(2 * HOUR));
    const online = onlineDevice({ stateSince: ago(3 * MINUTE) });
    const offlineAgain = offlineDevice(ago(MINUTE));
    const ongoing = [...flaps, { from: ago(MINUTE), until: null }];
    expect(decide(input({ device: online, open, offlineSpans: flaps }), SETTINGS)).toEqual([]);
    expect(decide(input({ device: offlineAgain, open, offlineSpans: ongoing }), SETTINGS)).toEqual([]);
    expect(decide(input({ device: online }), SETTINGS)).toEqual([]);
  });

  it('sweep stopped while offline ≥ merge gap, camera back online first: closes at the real offline time, then reopens after debounce', () => {
    const offlineAt = ago(60 * MINUTE);
    const backOnlineAt = ago(20 * MINUTE);
    const device = onlineDevice({ stateSince: backOnlineAt });

    const close = decide(
      input({ device, open: session(ago(3 * HOUR)), offlineSpans: [{ from: offlineAt, until: backOnlineAt }] }),
      SETTINGS,
    );
    expect(close).toEqual([closed(offlineAt, END_REASON.DEVICE_OFFLINE)]);

    const reopen = decide(input({ device, lastEndedAt: offlineAt }), SETTINGS);
    expect(reopen).toEqual([opened(backOnlineAt)]);
  });

  it('a short unknown that came back online holds', () => {
    const gap = { from: ago(20 * MINUTE), until: ago(5 * MINUTE) };
    const result = decide(
      input({ device: onlineDevice({ stateSince: ago(3 * HOUR), gap }), open: session(ago(2 * HOUR)) }),
      SETTINGS,
    );
    expect(result).toEqual([]);
  });

  it('enters base, leaves base, then a stale fix at base keeps the last classification', () => {
    const enter = decide(input({ device: onlineDevice({ atBase: true }), open: session(ago(HOUR), AWAY) }), SETTINGS);
    expect(enter).toEqual([baseSplit(NOW, AT_BASE)]);

    const stale = decide(input({ device: onlineDevice({ atBase: null }), open: session(NOW, AT_BASE) }), SETTINGS);
    expect(stale).toEqual([]);

    const leave = decide(
      input({ now: later(HOUR), device: onlineDevice({ atBase: false }), open: session(NOW, AT_BASE) }),
      SETTINGS,
    );
    expect(leave).toEqual([baseSplit(later(HOUR), AWAY)]);
  });
});
