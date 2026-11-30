import { USER_STATUS } from '../auth/lockout';

export type UserAccessBlocker = 'self' | null;

export function userAccessBlockerOf(targetId: bigint, actorId: bigint, enabled: boolean): UserAccessBlocker {
  return !enabled && targetId === actorId ? 'self' : null;
}

export type UserAccessPlan = { changed: boolean; status: number; cutSessions: boolean };

export function planUserAccessChange(current: number, enabled: boolean): UserAccessPlan {
  const status = enabled ? USER_STATUS.ACTIVE : USER_STATUS.INACTIVE;
  return { changed: current !== status, status, cutSessions: !enabled };
}
