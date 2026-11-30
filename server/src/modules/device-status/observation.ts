export const PLATFORM_STATE = { ONLINE: 1, OFFLINE: 2 } as const;

export const STATE_SOURCE = { DSS_LOCATION: 2, MANUAL: 5 } as const;

export type PlatformState = 1 | 2;

export type DisplayState = 'online' | 'offline' | 'unknown';

export function decideObservation(
  prev: { platformState: PlatformState | null },
  next: PlatformState,
): { changed: boolean; from: PlatformState | null; to: PlatformState } {
  return { changed: prev.platformState !== next, from: prev.platformState, to: next };
}

export function displayStateOf(
  row: { platformState: number | null; lastObservedAt: Date | null },
  now: Date,
  unknownAfterSeconds: number,
): DisplayState {
  if (row.lastObservedAt === null || row.platformState === null) return 'unknown';
  if (now.getTime() - row.lastObservedAt.getTime() > unknownAfterSeconds * 1000) return 'unknown';
  if (row.platformState === PLATFORM_STATE.ONLINE) return 'online';
  if (row.platformState === PLATFORM_STATE.OFFLINE) return 'offline';
  return 'unknown';
}
