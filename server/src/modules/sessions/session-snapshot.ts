import { PLATFORM_STATE } from '../device-status/observation';

const DEVICE_STATUS_INACTIVE = 2;
const DEVICE_STATUS_RETIRED = 4;
const MINUTE_MS = 60_000;

export function atBaseOf(
  row: { isAtDepot: boolean | null; lastFixAt: Date | null; lastFixValid: boolean | null },
  now: Date,
  fixMaxAgeMinutes: number,
): boolean | null {
  if (row.lastFixValid !== true || row.lastFixAt === null) return null;
  if (now.getTime() - row.lastFixAt.getTime() > fixMaxAgeMinutes * MINUTE_MS) return null;
  return row.isAtDepot ?? false;
}

export function offlineSpansFrom(
  history: { toState: number; observedAt: Date }[],
  since: Date,
): { from: Date; until: Date | null }[] {
  const transitions = history
    .filter((row) => row.observedAt.getTime() > since.getTime())
    .sort((a, b) => a.observedAt.getTime() - b.observedAt.getTime());

  const spans: { from: Date; until: Date | null }[] = [];
  let openFrom: Date | null = null;
  for (const row of transitions) {
    if (row.toState === PLATFORM_STATE.OFFLINE && openFrom === null) openFrom = row.observedAt;
    if (row.toState === PLATFORM_STATE.ONLINE && openFrom !== null) {
      spans.push({ from: openFrom, until: row.observedAt });
      openFrom = null;
    }
  }
  if (openFrom !== null) spans.push({ from: openFrom, until: null });
  return spans;
}

export function isActiveDevice(row: { status: number; isDeleted: boolean }): boolean {
  if (row.isDeleted) return false;
  return row.status !== DEVICE_STATUS_INACTIVE && row.status !== DEVICE_STATUS_RETIRED;
}
