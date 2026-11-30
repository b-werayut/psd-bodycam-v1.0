import { CLASSIFICATION, END_REASON, MATCH_STATE, START_INFERRED } from './session-enums';

export type EffectiveState = 'online' | 'offline' | 'unknown';

export type SessionSettings = {
  debounceMinutes: number;
  mergeGapMinutes: number;
  unknownMaxMinutes: number;
  maxSegmentHours: number;
};

export type SessionShape = { matchState: number; classification: number | null };

export type DecideInput = {
  now: Date;
  device: {
    active: boolean;
    effective: EffectiveState;
    stateSince: Date | null;
    lastObservedAt: Date | null;
    lastOnlineObservedAt: Date | null;
    atBase: boolean | null;
    gap: { from: Date; until: Date } | null;
  };
  open: { startedAt: Date; shape: SessionShape } | null;
  offlineSpans: { from: Date; until: Date | null }[];
  lastEndedAt: Date | null;
};

export type SessionAction =
  | { kind: 'open'; startedAt: Date; startInferred: number; shape: SessionShape }
  | { kind: 'split'; at: Date; endReason: number; successor: { startInferred: number; shape: SessionShape } }
  | { kind: 'close'; endedAt: Date; endReason: number }
  | { kind: 'discard'; endReason: number };

type OpenSession = NonNullable<DecideInput['open']>;

type CloseCandidate = { at: Date; endReason: number };

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export function decide(input: DecideInput, settings: SessionSettings): SessionAction[] {
  if (input.open === null) return decideWithoutSession(input, settings);
  return decideWithSession(input, input.open, settings);
}

function decideWithoutSession(input: DecideInput, settings: SessionSettings): SessionAction[] {
  if (!input.device.active || input.device.effective !== 'online') return [];
  const onlineFrom = onlineFromOf(input, settings);
  if (onlineFrom === null) return [];
  if (elapsedMs(onlineFrom, input.now) < settings.debounceMinutes * MINUTE_MS) return [];
  return [
    { kind: 'open', startedAt: onlineFrom, startInferred: START_INFERRED.OBSERVED, shape: shapeFor(input.device.atBase) },
  ];
}

function onlineFromOf(input: DecideInput, settings: SessionSettings): Date | null {
  const { stateSince, gap } = input.device;
  const seenAgainAt = gap !== null && isLongGap(gap, settings) ? gap.until : null;
  return latestOf([stateSince, seenAgainAt, seenAgainAfterOnlineClose(input), input.lastEndedAt]);
}

function seenAgainAfterOnlineClose(input: DecideInput): Date | null {
  const { stateSince, gap } = input.device;
  const { lastEndedAt } = input;
  if (gap === null || lastEndedAt === null || stateSince === null) return null;
  if (!isAfter(lastEndedAt, stateSince) || !isAfter(gap.until, lastEndedAt)) return null;
  return gap.until;
}

function decideWithSession(input: DecideInput, open: OpenSession, settings: SessionSettings): SessionAction[] {
  const close = earliestOf(closeCandidates(input, open, settings));
  if (close !== null) return closeWithCaps(open, close, settings);
  if (input.device.effective !== 'online') return [];
  return splitsWhileOnline(input, open, settings);
}

function closeCandidates(input: DecideInput, open: OpenSession, settings: SessionSettings): (CloseCandidate | null)[] {
  return [
    deactivatedClose(input),
    recordedOfflineClose(input, open, settings),
    observationGapClose(input, open, settings),
    offlineClose(input, settings),
    unknownClose(input, settings),
  ];
}

function deactivatedClose(input: DecideInput): CloseCandidate | null {
  if (input.device.active) return null;
  return { at: input.now, endReason: END_REASON.DEVICE_DEACTIVATED };
}

function recordedOfflineClose(input: DecideInput, open: OpenSession, settings: SessionSettings): CloseCandidate | null {
  const mergeGapMs = settings.mergeGapMinutes * MINUTE_MS;
  const starts = input.offlineSpans
    .filter((span) => isAfter(span.from, open.startedAt))
    .filter((span) => elapsedMs(span.from, span.until ?? input.now) >= mergeGapMs)
    .map((span) => span.from);
  const firstStart = earliestDateOf(starts);
  if (firstStart === null) return null;
  return { at: firstStart, endReason: END_REASON.DEVICE_OFFLINE };
}

function observationGapClose(input: DecideInput, open: OpenSession, settings: SessionSettings): CloseCandidate | null {
  const { gap } = input.device;
  if (gap === null || !isAfter(gap.until, open.startedAt) || !isLongGap(gap, settings)) return null;
  return { at: gap.from, endReason: END_REASON.STATUS_UNKNOWN };
}

function offlineClose(input: DecideInput, settings: SessionSettings): CloseCandidate | null {
  const { effective, stateSince } = input.device;
  if (effective !== 'offline' || stateSince === null) return null;
  if (elapsedMs(stateSince, input.now) < settings.mergeGapMinutes * MINUTE_MS) return null;
  return { at: stateSince, endReason: END_REASON.DEVICE_OFFLINE };
}

function unknownClose(input: DecideInput, settings: SessionSettings): CloseCandidate | null {
  const { effective, lastObservedAt, lastOnlineObservedAt } = input.device;
  if (effective !== 'unknown' || lastObservedAt === null || lastOnlineObservedAt === null) return null;
  if (elapsedMs(lastObservedAt, input.now) < settings.unknownMaxMinutes * MINUTE_MS) return null;
  return { at: lastOnlineObservedAt, endReason: END_REASON.STATUS_UNKNOWN };
}

function closeWithCaps(open: OpenSession, close: CloseCandidate, settings: SessionSettings): SessionAction[] {
  const boundaries = capBoundaries(open.startedAt, settings, (atMs) => atMs < close.at.getTime());
  const splits = boundaries.map((at) => capSplit(at, open.shape));
  const lastSegmentStart = lastOf(boundaries) ?? open.startedAt;
  const ending: SessionAction = isAfter(close.at, lastSegmentStart)
    ? { kind: 'close', endedAt: close.at, endReason: close.endReason }
    : { kind: 'discard', endReason: close.endReason };
  return [...splits, ending];
}

function splitsWhileOnline(input: DecideInput, open: OpenSession, settings: SessionSettings): SessionAction[] {
  const boundaries = capBoundaries(open.startedAt, settings, (atMs) => atMs <= input.now.getTime());
  const splits = boundaries.map((at) => capSplit(at, open.shape));
  const lastSegmentStart = lastOf(boundaries) ?? open.startedAt;
  const baseSplit = atBaseSplit(input, open.shape, lastSegmentStart);
  return baseSplit === null ? splits : [...splits, baseSplit];
}

function atBaseSplit(input: DecideInput, shape: SessionShape, lastSegmentStart: Date): SessionAction | null {
  const { atBase } = input.device;
  if (atBase === null || atBase === isAtBaseShape(shape)) return null;
  if (!isAfter(input.now, lastSegmentStart)) return null;
  return {
    kind: 'split',
    at: input.now,
    endReason: END_REASON.AT_BASE_CHANGED,
    successor: { startInferred: START_INFERRED.SPLIT_BOUNDARY, shape: shapeFor(atBase) },
  };
}

function capBoundaries(startedAt: Date, settings: SessionSettings, includes: (atMs: number) => boolean): Date[] {
  const capMs = settings.maxSegmentHours * HOUR_MS;
  if (!(capMs > 0)) return [];
  const boundaries: Date[] = [];
  for (let atMs = startedAt.getTime() + capMs; includes(atMs); atMs += capMs) boundaries.push(new Date(atMs));
  return boundaries;
}

function capSplit(at: Date, shape: SessionShape): SessionAction {
  return {
    kind: 'split',
    at,
    endReason: END_REASON.MAX_SEGMENT,
    successor: { startInferred: START_INFERRED.SPLIT_BOUNDARY, shape: { ...shape } },
  };
}

function shapeFor(atBase: boolean | null): SessionShape {
  if (atBase === true) return { matchState: MATCH_STATE.CLASSIFIED, classification: CLASSIFICATION.IDLE_OR_CHARGING };
  return { matchState: MATCH_STATE.AWAITING_MATCH, classification: null };
}

function isAtBaseShape(shape: SessionShape): boolean {
  return shape.classification === CLASSIFICATION.IDLE_OR_CHARGING;
}

function isLongGap(gap: { from: Date; until: Date }, settings: SessionSettings): boolean {
  return elapsedMs(gap.from, gap.until) >= settings.unknownMaxMinutes * MINUTE_MS;
}

function earliestOf(candidates: (CloseCandidate | null)[]): CloseCandidate | null {
  let earliest: CloseCandidate | null = null;
  for (const candidate of candidates) {
    if (candidate !== null && (earliest === null || isAfter(earliest.at, candidate.at))) earliest = candidate;
  }
  return earliest;
}

function earliestDateOf(dates: Date[]): Date | null {
  let earliest: Date | null = null;
  for (const date of dates) if (earliest === null || isAfter(earliest, date)) earliest = date;
  return earliest;
}

function latestOf(dates: (Date | null)[]): Date | null {
  let latest: Date | null = null;
  for (const date of dates) if (date !== null && (latest === null || isAfter(date, latest))) latest = date;
  return latest;
}

function lastOf(dates: Date[]): Date | null {
  return dates.length === 0 ? null : dates[dates.length - 1];
}

function isAfter(a: Date, b: Date): boolean {
  return a.getTime() > b.getTime();
}

function elapsedMs(from: Date, to: Date): number {
  return to.getTime() - from.getTime();
}
