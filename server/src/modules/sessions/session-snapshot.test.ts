import { describe, expect, it } from 'vitest';
import { atBaseOf, isActiveDevice, offlineSpansFrom } from './session-snapshot';

const NOW = new Date('2026-11-30T12:00:00Z');
const MINUTE = 60_000;
const ONLINE = 1;
const OFFLINE = 2;

function ago(ms: number): Date {
  return new Date(NOW.getTime() - ms);
}

describe('atBaseOf', () => {
  const fresh = { lastFixAt: ago(5 * MINUTE), lastFixValid: true };

  it('fresh valid fix ⇒ IsAtDepot', () => {
    expect(atBaseOf({ ...fresh, isAtDepot: true }, NOW, 30)).toBe(true);
    expect(atBaseOf({ ...fresh, isAtDepot: false }, NOW, 30)).toBe(false);
  });

  it('fresh valid fix with IsAtDepot null ⇒ false', () => {
    expect(atBaseOf({ ...fresh, isAtDepot: null }, NOW, 30)).toBe(false);
  });

  it('a fix exactly depot.fix-max-age-minutes old is still fresh', () => {
    expect(atBaseOf({ isAtDepot: true, lastFixAt: ago(30 * MINUTE), lastFixValid: true }, NOW, 30)).toBe(true);
  });

  it('stale fix ⇒ null', () => {
    expect(atBaseOf({ isAtDepot: true, lastFixAt: ago(30 * MINUTE + 1), lastFixValid: true }, NOW, 30)).toBeNull();
  });

  it('invalid or missing fix ⇒ null', () => {
    expect(atBaseOf({ ...fresh, isAtDepot: true, lastFixValid: false }, NOW, 30)).toBeNull();
    expect(atBaseOf({ ...fresh, isAtDepot: true, lastFixValid: null }, NOW, 30)).toBeNull();
    expect(atBaseOf({ isAtDepot: true, lastFixAt: null, lastFixValid: true }, NOW, 30)).toBeNull();
    expect(atBaseOf({ isAtDepot: null, lastFixAt: null, lastFixValid: null }, NOW, 30)).toBeNull();
  });
});

describe('offlineSpansFrom', () => {
  const since = ago(3 * 60 * MINUTE);

  it('no history ⇒ no spans', () => {
    expect(offlineSpansFrom([], since)).toEqual([]);
  });

  it('OFFLINE then ONLINE ⇒ one finished span', () => {
    const history = [
      { toState: OFFLINE, observedAt: ago(60 * MINUTE) },
      { toState: ONLINE, observedAt: ago(30 * MINUTE) },
    ];
    expect(offlineSpansFrom(history, since)).toEqual([{ from: ago(60 * MINUTE), until: ago(30 * MINUTE) }]);
  });

  it('a trailing OFFLINE ⇒ an open span with until null', () => {
    const history = [
      { toState: OFFLINE, observedAt: ago(90 * MINUTE) },
      { toState: ONLINE, observedAt: ago(80 * MINUTE) },
      { toState: OFFLINE, observedAt: ago(10 * MINUTE) },
    ];
    expect(offlineSpansFrom(history, since)).toEqual([
      { from: ago(90 * MINUTE), until: ago(80 * MINUTE) },
      { from: ago(10 * MINUTE), until: null },
    ]);
  });

  it('Review Focus 4: repeated states are no-ops (two OFFLINE in a row, ONLINE → ONLINE)', () => {
    const history = [
      { toState: ONLINE, observedAt: ago(120 * MINUTE) },
      { toState: OFFLINE, observedAt: ago(100 * MINUTE) },
      { toState: OFFLINE, observedAt: ago(90 * MINUTE) },
      { toState: ONLINE, observedAt: ago(70 * MINUTE) },
      { toState: ONLINE, observedAt: ago(60 * MINUTE) },
    ];
    expect(offlineSpansFrom(history, since)).toEqual([{ from: ago(100 * MINUTE), until: ago(70 * MINUTE) }]);
  });

  it('Review Focus 4: transitions at or before since are ignored and a span open at since is not invented', () => {
    const history = [
      { toState: OFFLINE, observedAt: ago(4 * 60 * MINUTE) },
      { toState: OFFLINE, observedAt: since },
      { toState: ONLINE, observedAt: ago(2 * 60 * MINUTE) },
      { toState: OFFLINE, observedAt: ago(30 * MINUTE) },
      { toState: ONLINE, observedAt: ago(20 * MINUTE) },
    ];
    expect(offlineSpansFrom(history, since)).toEqual([{ from: ago(30 * MINUTE), until: ago(20 * MINUTE) }]);
  });

  it('Review Focus 4: unsorted history is sorted by observedAt', () => {
    const history = [
      { toState: ONLINE, observedAt: ago(20 * MINUTE) },
      { toState: OFFLINE, observedAt: ago(100 * MINUTE) },
      { toState: OFFLINE, observedAt: ago(30 * MINUTE) },
      { toState: ONLINE, observedAt: ago(80 * MINUTE) },
    ];
    expect(offlineSpansFrom(history, since)).toEqual([
      { from: ago(100 * MINUTE), until: ago(80 * MINUTE) },
      { from: ago(30 * MINUTE), until: ago(20 * MINUTE) },
    ]);
  });

  it('does not mutate the input history', () => {
    const history = [
      { toState: ONLINE, observedAt: ago(20 * MINUTE) },
      { toState: OFFLINE, observedAt: ago(40 * MINUTE) },
    ];
    const copy = history.map((row) => ({ ...row }));
    offlineSpansFrom(history, since);
    expect(history).toEqual(copy);
  });
});

describe('isActiveDevice', () => {
  it('Status 1 Active or 3 Maintenance ⇒ active', () => {
    expect(isActiveDevice({ status: 1, isDeleted: false })).toBe(true);
    expect(isActiveDevice({ status: 3, isDeleted: false })).toBe(true);
  });

  it('Status 2 Inactive or 4 Retired ⇒ not active', () => {
    expect(isActiveDevice({ status: 2, isDeleted: false })).toBe(false);
    expect(isActiveDevice({ status: 4, isDeleted: false })).toBe(false);
  });

  it('soft-deleted ⇒ not active whatever the status', () => {
    expect(isActiveDevice({ status: 1, isDeleted: true })).toBe(false);
    expect(isActiveDevice({ status: 3, isDeleted: true })).toBe(false);
  });
});
