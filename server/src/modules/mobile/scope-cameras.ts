import type { DeviceId, TeamId, UserId } from '../../db/ids';

export const WORK_ORDER_OPEN = 1;
export const WORK_ORDER_PLANNED = 6;

export type ScopeCameraInput = { myOpen: DeviceId[]; myPlanned: DeviceId[]; othersOpen: DeviceId[] };

export type ScopeOwner = { userId: UserId; teamId: TeamId | null };

export type ScopeJob = { status: number; teamId: TeamId | null; leaderUserId: UserId | null; deviceIds: DeviceId[] };

export function scopedCameraIds({ myOpen, myPlanned, othersOpen }: ScopeCameraInput): DeviceId[] {
  const taken = new Set(othersOpen);
  const ids = new Set([...myOpen, ...myPlanned.filter((id) => !taken.has(id))]);
  return [...ids].sort((a, b) => Number(a - b));
}

export function camerasInScope(owner: ScopeOwner, jobs: readonly ScopeJob[]): DeviceId[] {
  const mine = (job: ScopeJob) =>
    job.leaderUserId === owner.userId || (owner.teamId !== null && job.teamId === owner.teamId);
  const deviceIdsOf = (pick: (job: ScopeJob) => boolean) => jobs.filter(pick).flatMap((job) => job.deviceIds);
  return scopedCameraIds({
    myOpen: deviceIdsOf((job) => mine(job) && job.status === WORK_ORDER_OPEN),
    myPlanned: deviceIdsOf((job) => mine(job) && job.status === WORK_ORDER_PLANNED),
    othersOpen: deviceIdsOf((job) => !mine(job) && job.status === WORK_ORDER_OPEN),
  });
}
