import { describe, expect, it } from 'vitest';
import { END_REASON, START_INFERRED } from './session-enums';
import { formatTimeline, historyUpperBound, verifySessions, verifySessionsInRange, type VerifyInput } from './verify-sessions';

const ONLINE = 1;
const OFFLINE = 2;
const BASE = Date.parse('2026-11-30T03:00:00Z');
const at = (minutes: number): Date => new Date(BASE + Math.round(minutes * 60_000));
const hours = (h: number): number => h * 60;

const SETTINGS = { debounceMinutes: 15, mergeGapMinutes: 15, unknownMaxMinutes: 30, maxSegmentHours: 12 };

type Session = VerifyInput['sessions'][number];
type Change = { toState: number; observedAt: Date };

const online = (min: number): Change => ({ toState: ONLINE, observedAt: at(min) });
const offline = (min: number): Change => ({ toState: OFFLINE, observedAt: at(min) });

function session(id: number, startMin: number, endMin: number | null, overrides: Partial<Session> = {}): Session {
  return {
    id: BigInt(id),
    startedAt: at(startMin),
    endedAt: endMin === null ? null : at(endMin),
    startInferred: START_INFERRED.OBSERVED,
    endReason: endMin === null ? null : END_REASON.DEVICE_OFFLINE,
    ...overrides,
  };
}

function split(id: number, startMin: number, endMin: number | null, overrides: Partial<Session> = {}): Session {
  return session(id, startMin, endMin, { startInferred: START_INFERRED.SPLIT_BOUNDARY, ...overrides });
}

function input(overrides: Partial<VerifyInput> = {}): VerifyInput {
  return {
    now: at(230),
    rangeFrom: at(0),
    settings: SETTINGS,
    sweepSlackSeconds: 60,
    device: { code: 'CAM-1', active: true },
    history: [online(0), offline(60), online(90), offline(150), online(152), offline(200)],
    sessions: [session(1, 0, 60), session(2, 90, 200)],
    gap: null,
    current: { effective: 'offline', stateSince: at(200), lastObservedAt: at(229) },
    ...overrides,
  };
}

function rulesOf(result: ReturnType<typeof verifySessions>): string[] {
  return [...new Set(result.map((v) => v.rule))];
}

describe('verifySessions', () => {
  it('accepts a correct timeline', () => {
    expect(verifySessions(input())).toEqual([]);
  });

  describe('V1 no overlap, at most one open session', () => {
    it('accepts back to back sessions', () => {
      const result = verifySessions(
        input({
          history: [online(0), offline(200)],
          sessions: [session(1, 0, 60, { endReason: END_REASON.MAX_SEGMENT }), split(2, 60, 200)],
        }),
      );
      expect(result).toEqual([]);
    });

    it('reports overlapping sessions', () => {
      const result = verifySessions(
        input({ sessions: [session(1, 0, 60), session(2, 90, 200), split(3, 100, 110, { endReason: END_REASON.MAX_SEGMENT })] }),
      );
      expect(rulesOf(result)).toEqual(['V1']);
      expect(result[0]?.sessionId).toBe(3n);
    });

    it('reports a session that overlaps a longer earlier one even when the session between them ended sooner', () => {
      const result = verifySessions(
        input({
          history: [online(0), offline(200)],
          sessions: [
            session(1, 0, 200, { endReason: END_REASON.MAX_SEGMENT }),
            split(2, 100, 110, { endReason: END_REASON.MAX_SEGMENT }),
            split(3, 150, 160, { endReason: END_REASON.MAX_SEGMENT }),
          ],
        }),
      );
      expect(result.filter((v) => v.rule === 'V1')).toEqual([
        { rule: 'V1', sessionId: 2n, detail: 'overlaps session #1' },
        { rule: 'V1', sessionId: 3n, detail: 'overlaps session #1' },
      ]);
    });

    it('reports two open sessions', () => {
      const result = verifySessions(
        input({
          history: [online(0)],
          sessions: [session(1, 0, null), split(2, 10, null)],
          current: { effective: 'online', stateSince: at(0), lastObservedAt: at(229) },
        }),
      );
      expect(rulesOf(result)).toEqual(['V1']);
    });
  });

  describe('V2 observed start lies on a known boundary', () => {
    it('accepts a start at the previous session end', () => {
      const result = verifySessions(
        input({
          sessions: [session(1, 0, 75, { endReason: END_REASON.MAX_SEGMENT }), session(2, 75, 200)],
          history: [online(0), offline(200)],
        }),
      );
      expect(result).toEqual([]);
    });

    it('accepts a start at the observation gap end', () => {
      const result = verifySessions(input({ sessions: [session(1, 0, 60), session(2, 100, 200)], gap: { from: at(65), until: at(100) } }));
      expect(result).toEqual([]);
    });

    it('accepts a start after a StatusUnknown close when the gap is no longer the latest', () => {
      const result = verifySessions(
        input({
          history: [online(0), offline(200)],
          sessions: [session(1, 0, 60, { endReason: END_REASON.STATUS_UNKNOWN }), session(2, 120, 200)],
          gap: null,
        }),
      );
      expect(result).toEqual([]);
    });

    it('reports a start after a StatusUnknown close when an ONLINE transition lies between', () => {
      const result = verifySessions(
        input({
          history: [online(0), offline(70), online(90), offline(200)],
          sessions: [session(1, 0, 60, { endReason: END_REASON.STATUS_UNKNOWN }), session(2, 120, 200)],
          gap: null,
        }),
      );
      expect(result.filter((v) => v.rule === 'V2').map((v) => v.sessionId)).toEqual([2n]);
    });

    it('reports an observed start away from every boundary', () => {
      const result = verifySessions(input({ sessions: [session(1, 0, 60), session(2, 90.5, 200)] }));
      expect(rulesOf(result)).toEqual(['V2']);
      expect(result[0]?.sessionId).toBe(2n);
    });

    it('does not check split successors', () => {
      const result = verifySessions(
        input({ sessions: [session(1, 0, 60), session(2, 90, 100, { endReason: END_REASON.MAX_SEGMENT }), split(3, 100, 200)] }),
      );
      expect(result).toEqual([]);
    });
  });

  describe('V3 DeviceOffline ends on an OFFLINE transition', () => {
    it('accepts an end on a mid-range OFFLINE transition followed by a reopen', () => {
      const result = verifySessions(
        input({
          history: [online(0), offline(150), online(180), offline(260)],
          sessions: [session(1, 0, 150), session(2, 180, 260)],
          now: at(300),
          current: { effective: 'offline', stateSince: at(260), lastObservedAt: at(299) },
        }),
      );
      expect(result).toEqual([]);
    });

    it('does not check other end reasons', () => {
      const result = verifySessions(input({ sessions: [session(1, 0, 55, { endReason: END_REASON.STATUS_UNKNOWN }), session(2, 90, 200)] }));
      expect(rulesOf(result)).not.toContain('V3');
    });

    it('reports an end away from the transition', () => {
      const result = verifySessions(input({ sessions: [session(1, 0, 55), session(2, 90, 200)] }));
      expect(rulesOf(result)).toEqual(['V3']);
      expect(result[0]?.sessionId).toBe(1n);
    });

    it('reports a DeviceOffline end whose OFFLINE row was not loaded', () => {
      const result = verifySessions(input({ history: [online(0), offline(60), online(90)], sessions: [session(1, 0, 60), session(2, 90, 200)] }));
      expect(rulesOf(result)).toEqual(['V3']);
    });

    it('accepts a session that straddles the range end when history is loaded up to its end', () => {
      const to = at(150);
      const sessions = [session(1, 0, 60), session(2, 90, 200)];
      const bound = historyUpperBound(to, sessions);
      expect(bound).toEqual(at(200));
      const loaded = [online(0), offline(60), online(90), offline(150), online(152), offline(200)].filter((row) => row.observedAt <= bound);
      expect(verifySessions(input({ history: loaded, sessions }))).toEqual([]);
    });
  });

  describe('historyUpperBound', () => {
    it('keeps to when no session ends later', () => {
      expect(historyUpperBound(at(100), [{ endedAt: at(50) }, { endedAt: null }])).toEqual(at(100));
    });

    it('moves to the latest session end after to', () => {
      expect(historyUpperBound(at(100), [{ endedAt: at(120) }, { endedAt: at(110) }])).toEqual(at(120));
    });
  });

  describe('V4 long online stretch is covered', () => {
    it('accepts a stretch covered by a session that started earlier', () => {
      const result = verifySessions(
        input({
          history: [online(0), offline(40), online(41), offline(100)],
          sessions: [session(1, 0, 100)],
          now: at(130),
          current: { effective: 'offline', stateSince: at(100), lastObservedAt: at(129) },
        }),
      );
      expect(result).toEqual([]);
    });

    const uncoveredStretch = (sessions: Session[], gap: VerifyInput['gap']): VerifyInput =>
      input({ history: [offline(0), online(30), offline(200)], sessions, gap });

    it('accepts a stretch with no session from its start that resumes at the gap end', () => {
      expect(verifySessions(uncoveredStretch([session(1, 100, 200)], { from: at(40), until: at(100) }))).toEqual([]);
    });

    it('reports the same stretch without the gap', () => {
      expect(rulesOf(verifySessions(uncoveredStretch([session(1, 100, 200)], null)))).toContain('V4');
    });

    it('accepts a stretch with no session from its start that resumes after a StatusUnknown close', () => {
      const result = verifySessions(
        uncoveredStretch([split(1, 50, 70, { endReason: END_REASON.STATUS_UNKNOWN }), session(2, 120, 200)], null),
      );
      expect(result).toEqual([]);
    });

    it('reports the same stretch when the earlier session did not close as StatusUnknown', () => {
      const result = verifySessions(
        uncoveredStretch([split(1, 50, 70, { endReason: END_REASON.MAX_SEGMENT }), session(2, 120, 200)], null),
      );
      expect(rulesOf(result)).toContain('V4');
    });

    it('accepts a short online stretch without a session', () => {
      const result = verifySessions(
        input({
          history: [offline(0), online(10), offline(20)],
          sessions: [],
          current: { effective: 'offline', stateSince: at(20), lastObservedAt: at(229) },
        }),
      );
      expect(result).toEqual([]);
    });

    it('accepts a stretch just below debounce plus slack without a session', () => {
      const result = verifySessions(
        input({
          history: [offline(0), online(10), offline(10 + 959 / 60)],
          sessions: [],
          current: { effective: 'offline', stateSince: at(30), lastObservedAt: at(229) },
        }),
      );
      expect(result).toEqual([]);
    });

    it('reports a stretch exactly at debounce plus slack without a session', () => {
      const result = verifySessions(
        input({
          history: [offline(0), online(10), offline(26)],
          sessions: [],
          current: { effective: 'offline', stateSince: at(26), lastObservedAt: at(229) },
        }),
      );
      expect(rulesOf(result)).toEqual(['V4']);
    });

    it('skips inactive cameras', () => {
      expect(verifySessions(input({ device: { code: 'CAM-1', active: false }, sessions: [] }))).toEqual([]);
    });

    it('reports an uncovered long online stretch', () => {
      const result = verifySessions(input({ sessions: [session(1, 0, 60)] }));
      expect(rulesOf(result)).toEqual(['V4']);
    });

    it('reports an uncovered first-ever stretch that starts inside the range', () => {
      const result = verifySessions(
        input({
          rangeFrom: at(-60),
          history: [online(0), offline(60)],
          sessions: [],
          current: { effective: 'offline', stateSince: at(60), lastObservedAt: at(229) },
        }),
      );
      expect(rulesOf(result)).toEqual(['V4']);
    });

    it('skips the first stretch when its start lies before the range', () => {
      const result = verifySessions(
        input({
          rangeFrom: at(30),
          history: [online(0), offline(60)],
          sessions: [],
          current: { effective: 'offline', stateSince: at(60), lastObservedAt: at(229) },
        }),
      );
      expect(result).toEqual([]);
    });
  });

  describe('V5 long offline stretch is not covered', () => {
    it('accepts sessions that end at the stretch start and restart at its end', () => {
      const result = verifySessions(
        input({
          history: [online(0), offline(60), online(90), offline(200)],
          sessions: [session(1, 0, 60), session(2, 90, 200)],
        }),
      );
      expect(result).toEqual([]);
    });

    it('accepts a short offline stretch bridged by one session', () => {
      const result = verifySessions(
        input({
          history: [online(0), offline(100), online(110), offline(200)],
          sessions: [session(1, 0, 200)],
        }),
      );
      expect(result).toEqual([]);
    });

    it('accepts a DeviceDeactivated close that overlaps the offline stretch', () => {
      const result = verifySessions(
        input({
          history: [online(0), offline(60), online(120), offline(200)],
          sessions: [session(1, 0, 90, { endReason: END_REASON.DEVICE_DEACTIVATED }), session(2, 120, 200)],
        }),
      );
      expect(result).toEqual([]);
    });

    it('reports a session covering a long offline stretch', () => {
      const result = verifySessions(input({ sessions: [session(1, 0, 75, { endReason: END_REASON.MAX_SEGMENT }), session(2, 90, 200)] }));
      expect(rulesOf(result)).toEqual(['V5']);
      expect(result[0]?.sessionId).toBe(1n);
    });

    it('reports a covered first-ever offline stretch that starts inside the range', () => {
      const result = verifySessions(
        input({
          rangeFrom: at(-60),
          history: [offline(0), online(40), offline(200)],
          sessions: [session(1, -10, 20, { endReason: END_REASON.MAX_SEGMENT }), session(2, 40, 200)],
        }),
      );
      expect(rulesOf(result)).toEqual(['V5']);
    });

    it('skips the first offline stretch when its start lies before the range', () => {
      const result = verifySessions(
        input({
          rangeFrom: at(30),
          history: [offline(0), online(40), offline(200)],
          sessions: [session(1, -10, 20, { endReason: END_REASON.MAX_SEGMENT }), session(2, 40, 200)],
        }),
      );
      expect(result).toEqual([]);
    });
  });

  describe('V6 session length cap', () => {
    const longInput = (endMin: number | null): VerifyInput =>
      input({
        now: at(hours(14)),
        history: [online(0)],
        sessions: [session(1, 0, endMin, { endReason: endMin === null ? null : END_REASON.STATUS_UNKNOWN })],
        current: { effective: 'online', stateSince: at(0), lastObservedAt: at(hours(14) - 1) },
      });

    it('accepts a session within the cap', () => {
      expect(verifySessions(longInput(hours(11)))).toEqual([]);
    });

    it('accepts a chain of capped segments', () => {
      const result = verifySessions(
        input({
          now: at(hours(41)),
          history: [online(0), offline(hours(40))],
          sessions: [
            session(1, 0, hours(12), { endReason: END_REASON.MAX_SEGMENT }),
            split(2, hours(12), hours(24), { endReason: END_REASON.MAX_SEGMENT }),
            split(3, hours(24), hours(36), { endReason: END_REASON.MAX_SEGMENT }),
            split(4, hours(36), hours(40)),
          ],
          current: { effective: 'offline', stateSince: at(hours(40)), lastObservedAt: at(hours(41) - 1) },
        }),
      );
      expect(result).toEqual([]);
    });

    it('accepts a chain that splits on an at-base change', () => {
      const result = verifySessions(
        input({
          history: [online(0), offline(200)],
          sessions: [session(1, 0, 100, { endReason: END_REASON.AT_BASE_CHANGED }), split(2, 100, 200)],
        }),
      );
      expect(result).toEqual([]);
    });

    it('reports a closed session over the cap', () => {
      expect(rulesOf(verifySessions(longInput(hours(13))))).toEqual(['V6']);
    });

    it('reports an open session over the cap while online', () => {
      expect(rulesOf(verifySessions(longInput(null)))).toEqual(['V6']);
    });

    const openPastCap = (effective: 'offline' | 'unknown', minutesPastCap: number): VerifyInput =>
      input({
        now: at(hours(12) + minutesPastCap),
        history: effective === 'offline' ? [online(0), offline(hours(12))] : [online(0)],
        sessions: [session(1, 0, null)],
        current: {
          effective,
          stateSince: at(hours(12)),
          lastObservedAt: at(hours(12)),
        },
      });

    it('accepts an open session past the cap while offline inside the merge gap', () => {
      expect(verifySessions(openPastCap('offline', 14))).toEqual([]);
    });

    it('accepts an open session past the cap while unknown inside the limit', () => {
      expect(verifySessions(openPastCap('unknown', 25))).toEqual([]);
    });

    it('reports an open session past the cap beyond the offline allowance', () => {
      expect(rulesOf(verifySessions(openPastCap('offline', 20)))).toContain('V6');
    });

    it('reports an open session past the cap beyond the unknown allowance', () => {
      expect(rulesOf(verifySessions(openPastCap('unknown', 40)))).toContain('V6');
    });

    it('keeps closed sessions at the cap even when the camera is offline now', () => {
      const result = verifySessions(
        input({
          history: [online(0), offline(hours(12) + 10)],
          sessions: [session(1, 0, hours(12) + 10)],
          now: at(hours(13)),
          current: { effective: 'offline', stateSince: at(hours(12) + 10), lastObservedAt: at(hours(13) - 1) },
        }),
      );
      expect(rulesOf(result)).toEqual(['V6']);
    });
  });

  describe('V7 open session follows the camera state', () => {
    const openInput = (nowMin: number, effective: 'online' | 'offline' | 'unknown'): VerifyInput =>
      input({
        now: at(nowMin),
        history: [online(0), offline(100)],
        sessions: [session(1, 0, null)],
        current: {
          effective,
          stateSince: effective === 'online' ? at(0) : at(100),
          lastObservedAt: effective === 'unknown' ? at(100) : at(nowMin - 1),
        },
      });

    it('accepts an open session while offline inside the merge gap', () => {
      expect(verifySessions(openInput(110, 'offline'))).toEqual([]);
    });

    it('accepts an open session while online', () => {
      expect(verifySessions(openInput(110, 'online'))).toEqual([]);
    });

    it('accepts an open session while unknown inside the limit', () => {
      expect(verifySessions(openInput(120, 'unknown'))).toEqual([]);
    });

    it('reports an open session offline beyond merge gap plus slack', () => {
      const result = verifySessions(openInput(120, 'offline'));
      expect(rulesOf(result)).toEqual(['V7']);
      expect(result[0]?.sessionId).toBe(1n);
    });

    it('reports an open session unknown beyond the limit plus slack', () => {
      expect(rulesOf(verifySessions(openInput(140, 'unknown')))).toEqual(['V7']);
    });
  });

  describe('gap close and reopen', () => {
    it('accepts a 5a close at the gap start and a reopen at the gap end', () => {
      const result = verifySessions(
        input({
          now: at(200),
          history: [online(0)],
          sessions: [session(1, 0, 60, { endReason: END_REASON.STATUS_UNKNOWN }), session(2, 120, null)],
          gap: { from: at(60), until: at(120) },
          current: { effective: 'online', stateSince: at(0), lastObservedAt: at(199) },
        }),
      );
      expect(result).toEqual([]);
    });

    it('accepts the same pair after the stored gap was replaced by a later one', () => {
      const result = verifySessions(
        input({
          now: at(200),
          history: [online(0)],
          sessions: [session(1, 0, 60, { endReason: END_REASON.STATUS_UNKNOWN }), session(2, 120, null)],
          gap: null,
          current: { effective: 'online', stateSince: at(0), lastObservedAt: at(199) },
        }),
      );
      expect(result).toEqual([]);
    });
  });

  describe('I3 reopen after a StatusUnknown close', () => {
    const afterUnknownClose = (reopenMin: number, gap: VerifyInput['gap']): VerifyInput =>
      input({
        now: at(200),
        history: [online(0)],
        sessions: [session(1, 0, 60, { endReason: END_REASON.STATUS_UNKNOWN }), session(2, reopenMin, null)],
        gap,
        current: { effective: 'online', stateSince: at(0), lastObservedAt: at(199) },
      });
    const longGap = { from: at(60), until: at(100) };

    it('accepts a reopen at gap.until', () => {
      expect(verifySessions(afterUnknownClose(100, longGap))).toEqual([]);
    });

    it('reports a reopen 35 min after gap.until', () => {
      const result = verifySessions(afterUnknownClose(135, longGap));
      expect(result.map((v) => [v.rule, v.sessionId])).toEqual([['V2', 2n]]);
    });

    it('reports a reopen inside the gap', () => {
      const result = verifySessions(afterUnknownClose(80, longGap));
      expect(result.map((v) => [v.rule, v.sessionId])).toEqual([['V2', 2n]]);
    });

    it('reports the I1 reopen backdated to the close time once a short gap replaced the long one', () => {
      const result = verifySessions(afterUnknownClose(60, { from: at(105), until: at(110) }));
      expect(result.map((v) => [v.rule, v.sessionId])).toEqual([['V2', 2n]]);
    });

    it('accepts the corrected reopen at the end of the short gap', () => {
      expect(verifySessions(afterUnknownClose(110, { from: at(105), until: at(110) }))).toEqual([]);
    });

    it('accepts a reopen at least unknown max after the close when the stored gap is newer than the start', () => {
      expect(verifySessions(afterUnknownClose(100, { from: at(150), until: at(155) }))).toEqual([]);
    });

    it('reports a reopen sooner than unknown max after the close when the stored gap is newer than the start', () => {
      const result = verifySessions(afterUnknownClose(85, { from: at(150), until: at(155) }));
      expect(result.map((v) => [v.rule, v.sessionId])).toEqual([['V2', 2n]]);
    });

    it('binds the leniency to the immediately preceding session', () => {
      const result = verifySessions(
        input({
          now: at(200),
          history: [online(0)],
          sessions: [
            session(1, 0, 60, { endReason: END_REASON.STATUS_UNKNOWN }),
            session(2, 100, 120, { endReason: END_REASON.MAX_SEGMENT }),
            split(3, 120, 130, { endReason: END_REASON.AT_BASE_CHANGED }),
            session(4, 170, null),
          ],
          gap: { from: at(180), until: at(185) },
          current: { effective: 'online', stateSince: at(0), lastObservedAt: at(199) },
        }),
      );
      expect(result.map((v) => [v.rule, v.sessionId])).toEqual([['V2', 4n]]);
    });

    it('V4 reports a stretch whose only reopen lies 35 min after the stored gap end', () => {
      const result = verifySessions(
        input({
          history: [offline(0), online(30), offline(200)],
          sessions: [split(1, 50, 70, { endReason: END_REASON.STATUS_UNKNOWN }), session(2, 135, 200)],
          gap: { from: at(70), until: at(110) },
        }),
      );
      expect(rulesOf(result)).toEqual(['V2', 'V4']);
    });

    it('V4 accepts the same stretch when the reopen is at the stored gap end', () => {
      const result = verifySessions(
        input({
          history: [offline(0), online(30), offline(200)],
          sessions: [split(1, 50, 70, { endReason: END_REASON.STATUS_UNKNOWN }), session(2, 110, 200)],
          gap: { from: at(70), until: at(110) },
        }),
      );
      expect(result).toEqual([]);
    });
  });

  describe('M7 first session after an overwritten gap', () => {
    const firstSession = (gap: VerifyInput['gap']): VerifyInput =>
      input({
        now: at(200),
        history: [online(0)],
        sessions: [session(1, 45, null)],
        gap,
        current: { effective: 'online', stateSince: at(0), lastObservedAt: at(199) },
      });

    it('accepts a start with no preceding session when the stored gap is newer than the start', () => {
      expect(verifySessions(firstSession({ from: at(150), until: at(155) }))).toEqual([]);
      expect(verifySessions(firstSession({ from: at(45), until: at(50) }))).toEqual([]);
    });

    it('reports the same start when no gap is stored or the stored gap is older than the start', () => {
      expect(rulesOf(verifySessions(firstSession(null)))).toEqual(['V2']);
      expect(rulesOf(verifySessions(firstSession({ from: at(10), until: at(15) })))).toEqual(['V2']);
    });

    it('reports the same start when a status change lies within unknown max before it', () => {
      const result = verifySessions({ ...firstSession({ from: at(150), until: at(155) }), history: [offline(0), online(20)] });
      expect(rulesOf(result)).toEqual(['V2']);
    });

    it('V4 accepts a stretch whose first session starts after an overwritten gap', () => {
      const result = verifySessions(
        input({
          history: [offline(0), online(30), offline(200)],
          sessions: [session(1, 90, 200)],
          gap: { from: at(150), until: at(155) },
        }),
      );
      expect(result).toEqual([]);
    });
  });
});

describe('verifySessionsInRange', () => {
  const openPastCapWhileOffline = input({
    now: at(hours(12) + 14),
    history: [online(0), offline(hours(12))],
    sessions: [session(1, 0, null)],
    current: { effective: 'offline', stateSince: at(hours(12)), lastObservedAt: at(hours(12) + 13) },
  });

  it('M3: a range that ended in the past keeps the open-session allowance of the real current state', () => {
    expect(verifySessionsInRange(openPastCapWhileOffline, at(60))).toEqual([]);
  });

  it('M3: a range that ended in the past still reports an open session past its allowance', () => {
    const lingering = { ...openPastCapWhileOffline, now: at(hours(12) + 20) };
    expect(rulesOf(verifySessionsInRange(lingering, at(60)))).toEqual(['V6']);
  });

  it('does not evaluate V7 when the range ends before now, and does when it reaches now', () => {
    const lingering = input({
      now: at(130),
      history: [online(0), offline(100)],
      sessions: [session(1, 0, null)],
      current: { effective: 'offline', stateSince: at(100), lastObservedAt: at(129) },
    });
    expect(verifySessionsInRange(lingering, at(60))).toEqual([]);
    expect(rulesOf(verifySessionsInRange(lingering, at(130)))).toEqual(['V7']);
    expect(rulesOf(verifySessionsInRange(lingering, at(140)))).toEqual(['V7']);
  });
});

describe('formatTimeline', () => {
  it('prints Bangkok times and English labels in time order', () => {
    const lines = formatTimeline(input(), 'Asia/Bangkok');
    expect(lines[0]).toContain('CAM-1');
    expect(lines).toContain('2026-11-30 10:00:00  status ONLINE');
    expect(lines).toContain('2026-11-30 11:00:00  status OFFLINE');
    expect(lines).toContain('2026-11-30 10:00:00  session #1 opened (observed)');
    expect(lines).toContain('2026-11-30 11:00:00  session #1 closed (DeviceOffline)');
    const opened = lines.findIndex((line) => line.includes('session #1 opened'));
    const closed = lines.findIndex((line) => line.includes('session #1 closed'));
    expect(opened).toBeLessThan(closed);
  });

  it('shows open sessions and the current state', () => {
    const lines = formatTimeline(
      input({
        sessions: [session(7, 0, null)],
        current: { effective: 'online', stateSince: at(0), lastObservedAt: at(229) },
      }),
      'Asia/Bangkok',
    );
    expect(lines.some((line) => line.includes('session #7 still open'))).toBe(true);
    expect(lines.some((line) => line.includes('now 2026-11-30 13:50:00') && line.includes('online'))).toBe(true);
  });
});

it('renders the start and end of a recorded observation gap in chronological order', () => {
  const lines = formatTimeline(input({ gap: { from: at(10), until: at(20) } }), 'Asia/Bangkok');
  expect(lines.filter((line) => line.includes('observation gap'))).toEqual([
    '2026-11-30 10:10:00  observation gap begins',
    '2026-11-30 10:20:00  observation gap ends',
  ]);
});

it('renders unknown state and reason codes in the operator timeline', () => {
  const lines = formatTimeline(input({
    device: { code: 'CAM-1', active: false },
    history: [{ observedAt: at(0), toState: 99 }],
    sessions: [
      session(1, 0, 10, { startInferred: 99, endReason: null }),
      session(2, 15, 20, { endReason: 99 }),
    ],
    current: { effective: 'unknown', stateSince: null, lastObservedAt: null },
  }), 'Asia/Bangkok');
  expect(lines[0]).toContain('CAM-1 (inactive)');
  expect(lines).toEqual(expect.arrayContaining([
    '2026-11-30 10:00:00  status STATE 99',
    '2026-11-30 10:00:00  session #1 opened (start 99)',
    '2026-11-30 10:10:00  session #1 closed (no reason)',
    '2026-11-30 10:20:00  session #2 closed (reason 99)',
    'now 2026-11-30 13:50:00  device is unknown (state since unknown)',
  ]));
});

it('reports overlapping sessions with identical start times in ID order', () => {
  const result = verifySessions(input({
    history: [online(0), offline(60)],
    sessions: [session(3, 0, 40), session(1, 0, 20), session(2, 0, 60)],
  }));
  expect(result.filter(({ rule }) => rule === 'V1')).toEqual([
    { rule: 'V1', sessionId: 2n, detail: 'overlaps session #1' },
    { rule: 'V1', sessionId: 3n, detail: 'overlaps session #2' },
  ]);
});

it('reports unexplained session boundaries with no status history and ignores boundaries before the loaded history', () => {
  const sessions = [session(1, 0, 20)];
  expect(rulesOf(verifySessions(input({ history: [], sessions })))).toEqual(['V2', 'V3']);
  expect(verifySessions(input({ history: [offline(40), offline(60)], sessions }))).toEqual([]);
});
