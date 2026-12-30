import type { SessionSettings } from './decide';
import { END_REASON, START_INFERRED } from './session-enums';
import { itemAt } from '../../common/validation/present';
import type { TrackingSessionId } from '../../db/ids';

export type VerifyInput = {
  now: Date;
  rangeFrom: Date;
  settings: SessionSettings;
  sweepSlackSeconds: number;
  device: { code: string; active: boolean };
  history: { toState: number; observedAt: Date }[];
  sessions: { id: TrackingSessionId; startedAt: Date; endedAt: Date | null; startInferred: number; endReason: number | null }[];
  gap: { from: Date; until: Date } | null;
  current: { effective: 'online' | 'offline' | 'unknown'; stateSince: Date | null; lastObservedAt: Date | null };
};

export type Violation = { rule: 'V1' | 'V2' | 'V3' | 'V4' | 'V5' | 'V6' | 'V7'; sessionId: TrackingSessionId | null; detail: string };

type SessionRow = VerifyInput['sessions'][number];

type History = VerifyInput['history'];

type Stretch = { state: number; from: Date; until: Date | null; isFirstRow: boolean };

const ONLINE = 1;
const OFFLINE = 2;
const SECOND_MS = 1000;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const BOUNDARY_TOLERANCE_MS = SECOND_MS;
const NEVER = Number.POSITIVE_INFINITY;

const END_REASON_LABELS = new Map<number, string>([
  [END_REASON.DEVICE_OFFLINE, 'DeviceOffline'],
  [END_REASON.STATUS_UNKNOWN, 'StatusUnknown'],
  [END_REASON.WORK_ORDER_CLOSED, 'WorkOrderClosed'],
  [END_REASON.JOB_SWITCHED, 'JobSwitched'],
  [END_REASON.MAX_SEGMENT, 'MaxSegment'],
  [END_REASON.DEVICE_REASSIGNED, 'DeviceReassigned'],
  [END_REASON.ADMIN_SPLIT, 'AdminSplit'],
  [END_REASON.DEVICE_DEACTIVATED, 'DeviceDeactivated'],
]);

const START_LABELS = new Map<number, string>([
  [START_INFERRED.OBSERVED, 'observed'],
  [START_INFERRED.SPLIT_BOUNDARY, 'split boundary'],
  [START_INFERRED.PLANNED_BOUNDARY, 'planned boundary'],
]);

export function historyUpperBound(to: Date, sessions: { endedAt: Date | null }[]): Date {
  return sessions.reduce((latest, s) => (s.endedAt !== null && s.endedAt.getTime() > latest.getTime() ? s.endedAt : latest), to);
}

export function verifySessions(input: VerifyInput): Violation[] {
  const sessions = sortedSessions(input.sessions);
  const history = sortedHistory(input.history);
  const stretches = stretchesOf(history);
  return [
    ...checkNoOverlap(sessions),
    ...checkObservedStarts(input, sessions, history),
    ...checkOfflineEnds(sessions, history),
    ...checkOnlineStretchesCovered(input, sessions, history, stretches),
    ...checkOfflineStretchesUncovered(input, sessions, stretches),
    ...checkSegmentCap(input, sessions),
    ...checkOpenSessionState(input, sessions),
  ];
}

export function verifySessionsInRange(input: VerifyInput, rangeTo: Date): Violation[] {
  const violations = verifySessions(input);
  if (rangeTo.getTime() >= input.now.getTime()) return violations;
  return violations.filter((violation) => violation.rule !== 'V7');
}

export function formatInstant(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

export function formatTimeline(input: VerifyInput, timeZone: string): string[] {
  const stamp = (date: Date): string => formatInstant(date, timeZone);
  const events: { at: Date; order: number; text: string }[] = [];

  for (const row of input.history) {
    const label = row.toState === ONLINE ? 'ONLINE' : row.toState === OFFLINE ? 'OFFLINE' : `STATE ${row.toState}`;
    events.push({ at: row.observedAt, order: 1, text: `status ${label}` });
  }
  for (const s of input.sessions) {
    const start = START_LABELS.get(s.startInferred) ?? `start ${s.startInferred}`;
    events.push({ at: s.startedAt, order: 2, text: `session #${s.id} opened (${start})` });
    if (s.endedAt !== null) {
      const reason = s.endReason === null ? 'no reason' : (END_REASON_LABELS.get(s.endReason) ?? `reason ${s.endReason}`);
      events.push({ at: s.endedAt, order: 0, text: `session #${s.id} closed (${reason})` });
    }
  }
  if (input.gap !== null) {
    events.push({ at: input.gap.from, order: 1, text: 'observation gap begins' });
    events.push({ at: input.gap.until, order: 1, text: 'observation gap ends' });
  }
  events.sort((a, b) => a.at.getTime() - b.at.getTime() || a.order - b.order);

  const lines = [
    `Device ${input.device.code} (${input.device.active ? 'active' : 'inactive'}), ${input.sessions.length} session(s), ${input.history.length} status change(s)`,
    ...events.map((event) => `${stamp(event.at)}  ${event.text}`),
  ];
  for (const s of input.sessions) {
    if (s.endedAt === null) lines.push(`${' '.repeat(19)}  session #${s.id} still open`);
  }
  const since = input.current.stateSince === null ? 'unknown' : stamp(input.current.stateSince);
  lines.push(`now ${stamp(input.now)}  device is ${input.current.effective} (state since ${since})`);
  return lines;
}

function sortedSessions(sessions: SessionRow[]): SessionRow[] {
  return [...sessions].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime() || Number(a.id - b.id));
}

function sortedHistory(history: History): History {
  return [...history].sort((a, b) => a.observedAt.getTime() - b.observedAt.getTime());
}

function stretchesOf(history: History): Stretch[] {
  const stretches: Stretch[] = [];
  history.forEach((row, index) => {
    const previous = stretches[stretches.length - 1];
    if (previous !== undefined && previous.state === row.toState) return;
    if (previous !== undefined) previous.until = row.observedAt;
    stretches.push({ state: row.toState, from: row.observedAt, until: null, isFirstRow: index === 0 });
  });
  return stretches;
}

function endMs(session: SessionRow): number {
  return session.endedAt === null ? NEVER : session.endedAt.getTime();
}

function isNear(a: Date, b: Date, toleranceMs: number): boolean {
  return Math.abs(a.getTime() - b.getTime()) <= toleranceMs;
}

function resumesAfterOverwrittenGap(input: VerifyInput, session: SessionRow, sessions: SessionRow[], history: History): boolean {
  const { gap } = input;
  if (gap !== null && gap.from.getTime() < session.startedAt.getTime()) return false;
  const previous = precedingSession(session, sessions);
  if (previous === null) return gap !== null && unseenForUnknownMaxBefore(input, session, history);
  return reopensAfterUnknownClose(input, session, previous, history);
}

function unseenForUnknownMaxBefore(input: VerifyInput, session: SessionRow, history: History): boolean {
  const startedAt = session.startedAt.getTime();
  const unseenFrom = startedAt - input.settings.unknownMaxMinutes * MINUTE_MS + BOUNDARY_TOLERANCE_MS;
  return !history.some(
    (row) => row.observedAt.getTime() > unseenFrom && row.observedAt.getTime() < startedAt - BOUNDARY_TOLERANCE_MS,
  );
}

function precedingSession(session: SessionRow, sessions: SessionRow[]): SessionRow | null {
  const index = sessions.indexOf(session);
  return index > 0 ? itemAt(sessions, index - 1) : null;
}

function reopensAfterUnknownClose(input: VerifyInput, session: SessionRow, previous: SessionRow, history: History): boolean {
  if (previous.endReason !== END_REASON.STATUS_UNKNOWN || previous.endedAt === null) return false;
  const closedAt = previous.endedAt.getTime();
  const startedAt = session.startedAt.getTime();
  const earliestReopen = closedAt + input.settings.unknownMaxMinutes * MINUTE_MS - BOUNDARY_TOLERANCE_MS;
  if (startedAt < earliestReopen) return false;
  return !history.some(
    (row) =>
      row.toState === ONLINE &&
      row.observedAt.getTime() > closedAt + BOUNDARY_TOLERANCE_MS &&
      row.observedAt.getTime() < startedAt - BOUNDARY_TOLERANCE_MS,
  );
}

function endedOtherThanStatusUnknownAt(session: SessionRow, at: Date): boolean {
  if (session.endedAt === null || session.endReason === END_REASON.STATUS_UNKNOWN) return false;
  return isNear(session.endedAt, at, BOUNDARY_TOLERANCE_MS);
}

function checkNoOverlap(sessions: SessionRow[]): Violation[] {
  const violations: Violation[] = [];
  for (let i = 1; i < sessions.length; i++) {
    const earlier = sessions.slice(1, i).reduce((latest, s) => (endMs(s) > endMs(latest) ? s : latest), itemAt(sessions, 0));
    const later = itemAt(sessions, i);
    if (later.startedAt.getTime() < endMs(earlier)) {
      const openBoth = earlier.endedAt === null && later.endedAt === null;
      violations.push({
        rule: 'V1',
        sessionId: later.id,
        detail: openBoth
          ? `more than one open session (#${earlier.id} and #${later.id})`
          : `overlaps session #${earlier.id}`,
      });
    }
  }
  return violations;
}

function checkObservedStarts(input: VerifyInput, sessions: SessionRow[], history: History): Violation[] {
  const firstKnown = history[0]?.observedAt ?? null;
  const onlineTimes = history.filter((row) => row.toState === ONLINE).map((row) => row.observedAt);
  const violations: Violation[] = [];
  for (const s of sessions) {
    if (s.startInferred !== START_INFERRED.OBSERVED) continue;
    if (firstKnown !== null && s.startedAt.getTime() < firstKnown.getTime()) continue;
    const onTransition = onlineTimes.some((t) => isNear(t, s.startedAt, BOUNDARY_TOLERANCE_MS));
    const afterPrevious = sessions.some((p) => p.id !== s.id && endedOtherThanStatusUnknownAt(p, s.startedAt));
    const afterGap = input.gap !== null && isNear(input.gap.until, s.startedAt, BOUNDARY_TOLERANCE_MS);
    if (!onTransition && !afterPrevious && !afterGap && !resumesAfterOverwrittenGap(input, s, sessions, history)) {
      violations.push({
        rule: 'V2',
        sessionId: s.id,
        detail: 'observed start is not an ONLINE transition, a previous session end or the end of an observation gap',
      });
    }
  }
  return violations;
}

function checkOfflineEnds(sessions: SessionRow[], history: History): Violation[] {
  const firstKnown = history[0]?.observedAt ?? null;
  const offlineTimes = history.filter((row) => row.toState === OFFLINE).map((row) => row.observedAt);
  const violations: Violation[] = [];
  for (const s of sessions) {
    const { endedAt } = s;
    if (s.endReason !== END_REASON.DEVICE_OFFLINE || endedAt === null) continue;
    if (firstKnown !== null && endedAt.getTime() < firstKnown.getTime()) continue;
    if (!offlineTimes.some((t) => isNear(t, endedAt, BOUNDARY_TOLERANCE_MS))) {
      violations.push({ rule: 'V3', sessionId: s.id, detail: 'DeviceOffline end is not an OFFLINE transition' });
    }
  }
  return violations;
}

function endedStretches(input: VerifyInput, stretches: Stretch[], state: number): (Stretch & { until: Date })[] {
  return stretches.filter(
    (s): s is Stretch & { until: Date } =>
      s.state === state && s.until !== null && !(s.isFirstRow && s.from.getTime() < input.rangeFrom.getTime()),
  );
}

function checkOnlineStretchesCovered(input: VerifyInput, sessions: SessionRow[], history: History, stretches: Stretch[]): Violation[] {
  if (!input.device.active) return [];
  const { gap } = input;
  const slackMs = input.sweepSlackSeconds * SECOND_MS;
  const minimumMs = input.settings.debounceMinutes * MINUTE_MS + slackMs;
  const violations: Violation[] = [];
  for (const stretch of endedStretches(input, stretches, ONLINE)) {
    if (stretch.until.getTime() - stretch.from.getTime() < minimumMs) continue;
    const coveredFromStart = sessions.some(
      (s) => s.startedAt.getTime() <= stretch.from.getTime() + slackMs && endMs(s) > stretch.from.getTime(),
    );
    const resumedAfterGap =
      (gap !== null &&
        gap.until.getTime() >= stretch.from.getTime() &&
        gap.until.getTime() <= stretch.until.getTime() &&
        sessions.some((s) => Math.abs(s.startedAt.getTime() - gap.until.getTime()) <= slackMs)) ||
      sessions.some(
        (s) =>
          s.startedAt.getTime() >= stretch.from.getTime() &&
          s.startedAt.getTime() <= stretch.until.getTime() &&
          resumesAfterOverwrittenGap(input, s, sessions, history),
      );
    if (!coveredFromStart && !resumedAfterGap) {
      violations.push({
        rule: 'V4',
        sessionId: null,
        detail: `online stretch ${stretch.from.toISOString()} to ${stretch.until.toISOString()} has no session from its start`,
      });
    }
  }
  return violations;
}

function checkOfflineStretchesUncovered(input: VerifyInput, sessions: SessionRow[], stretches: Stretch[]): Violation[] {
  if (!input.device.active) return [];
  const minimumMs = input.settings.mergeGapMinutes * MINUTE_MS;
  const violations: Violation[] = [];
  for (const stretch of endedStretches(input, stretches, OFFLINE)) {
    if (stretch.until.getTime() - stretch.from.getTime() < minimumMs) continue;
    for (const s of sessions) {
      if (s.endReason === END_REASON.DEVICE_DEACTIVATED) continue;
      const overlapMs = Math.min(endMs(s), stretch.until.getTime()) - Math.max(s.startedAt.getTime(), stretch.from.getTime());
      if (overlapMs > 0) {
        violations.push({
          rule: 'V5',
          sessionId: s.id,
          detail: `covers offline stretch ${stretch.from.toISOString()} to ${stretch.until.toISOString()}`,
        });
      }
    }
  }
  return violations;
}

function openAllowanceMs(input: VerifyInput): number {
  if (input.current.effective === 'offline') return input.settings.mergeGapMinutes * MINUTE_MS;
  if (input.current.effective === 'unknown') return input.settings.unknownMaxMinutes * MINUTE_MS;
  return 0;
}

function checkSegmentCap(input: VerifyInput, sessions: SessionRow[]): Violation[] {
  const closedLimitMs = input.settings.maxSegmentHours * HOUR_MS + input.sweepSlackSeconds * SECOND_MS;
  const violations: Violation[] = [];
  for (const s of sessions) {
    const limitMs = s.endedAt === null ? closedLimitMs + openAllowanceMs(input) : closedLimitMs;
    const lengthMs = (s.endedAt ?? input.now).getTime() - s.startedAt.getTime();
    if (lengthMs > limitMs) {
      violations.push({
        rule: 'V6',
        sessionId: s.id,
        detail: `lasts ${(lengthMs / HOUR_MS).toFixed(2)} h, longer than ${input.settings.maxSegmentHours} h`,
      });
    }
  }
  return violations;
}

function checkOpenSessionState(input: VerifyInput, sessions: SessionRow[]): Violation[] {
  const slackMs = input.sweepSlackSeconds * SECOND_MS;
  const { effective, stateSince, lastObservedAt } = input.current;
  const violations: Violation[] = [];
  for (const s of sessions) {
    if (s.endedAt !== null) continue;
    if (effective === 'offline' && stateSince !== null) {
      const limitMs = input.settings.mergeGapMinutes * MINUTE_MS + slackMs;
      if (input.now.getTime() - stateSince.getTime() > limitMs) {
        violations.push({ rule: 'V7', sessionId: s.id, detail: 'still open although the camera is offline beyond the merge gap' });
      }
    }
    if (effective === 'unknown' && lastObservedAt !== null) {
      const limitMs = input.settings.unknownMaxMinutes * MINUTE_MS + slackMs;
      if (input.now.getTime() - lastObservedAt.getTime() > limitMs) {
        violations.push({ rule: 'V7', sessionId: s.id, detail: 'still open although the camera status is unknown beyond the limit' });
      }
    }
  }
  return violations;
}
