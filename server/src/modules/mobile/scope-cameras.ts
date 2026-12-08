export const WORK_ORDER_OPEN = 1;
export const WORK_ORDER_PLANNED = 6;

export type ScopeCameraInput = { myOpen: bigint[]; myPlanned: bigint[]; othersOpen: bigint[] };

export type ScopeOwner = { userId: bigint; teamId: bigint | null };

export type ScopeJob = { status: number; teamId: bigint | null; leaderUserId: bigint | null; deviceIds: bigint[] };

export function scopedCameraIds({ myOpen, myPlanned, othersOpen }: ScopeCameraInput): bigint[] {
  const taken = new Set(othersOpen);
  const ids = new Set([...myOpen, ...myPlanned.filter((id) => !taken.has(id))]);
  return [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function camerasInScope(owner: ScopeOwner, jobs: readonly ScopeJob[]): bigint[] {
  const mine = (job: ScopeJob) =>
    job.leaderUserId === owner.userId || (owner.teamId !== null && job.teamId === owner.teamId);
  const deviceIdsOf = (pick: (job: ScopeJob) => boolean) => jobs.filter(pick).flatMap((job) => job.deviceIds);
  return scopedCameraIds({
    myOpen: deviceIdsOf((job) => mine(job) && job.status === WORK_ORDER_OPEN),
    myPlanned: deviceIdsOf((job) => mine(job) && job.status === WORK_ORDER_PLANNED),
    othersOpen: deviceIdsOf((job) => !mine(job) && job.status === WORK_ORDER_OPEN),
  });
}
