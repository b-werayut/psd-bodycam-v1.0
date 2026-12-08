import { describe, expect, it } from 'vitest';
import { camerasInScope, scopedCameraIds, WORK_ORDER_OPEN, WORK_ORDER_PLANNED, type ScopeJob } from './scope-cameras';

describe('scopedCameraIds', () => {
  it('open cameras are always in scope', () => {
    expect(scopedCameraIds({ myOpen: [7n, 3n], myPlanned: [], othersOpen: [3n] })).toEqual([3n, 7n]);
  });

  it('planned camera dropped when another team has it open', () => {
    expect(scopedCameraIds({ myOpen: [], myPlanned: [5n, 6n], othersOpen: [6n] })).toEqual([5n]);
  });

  it('no duplicates', () => {
    expect(scopedCameraIds({ myOpen: [3n], myPlanned: [3n], othersOpen: [] })).toEqual([3n]);
  });
});

describe('camerasInScope', () => {
  const job = (status: number, teamId: bigint | null, leaderUserId: bigint | null, deviceIds: bigint[]): ScopeJob => ({
    status,
    teamId,
    leaderUserId,
    deviceIds,
  });

  it('jobs of my team and jobs naming me as leader are mine', () => {
    const jobs = [
      job(WORK_ORDER_OPEN, 10n, null, [1n]),
      job(WORK_ORDER_PLANNED, null, 7n, [2n]),
      job(WORK_ORDER_OPEN, 11n, 8n, [3n]),
    ];
    expect(camerasInScope({ userId: 7n, teamId: 10n }, jobs)).toEqual([1n, 2n]);
  });

  it('without a team only jobs naming me as leader count', () => {
    const jobs = [job(WORK_ORDER_OPEN, 10n, null, [1n]), job(WORK_ORDER_OPEN, 10n, 7n, [2n])];
    expect(camerasInScope({ userId: 7n, teamId: null }, jobs)).toEqual([2n]);
  });

  it('a planned camera that another scope has open is not mine', () => {
    const jobs = [job(WORK_ORDER_PLANNED, 10n, null, [1n, 2n]), job(WORK_ORDER_OPEN, 11n, null, [2n])];
    expect(camerasInScope({ userId: 7n, teamId: 10n }, jobs)).toEqual([1n]);
  });

  it('my own open camera stays mine even when another scope also has it open', () => {
    const jobs = [job(WORK_ORDER_OPEN, 10n, null, [2n]), job(WORK_ORDER_OPEN, 11n, null, [2n])];
    expect(camerasInScope({ userId: 7n, teamId: 10n }, jobs)).toEqual([2n]);
  });

  it('a job with no team and no leader belongs to nobody', () => {
    const jobs = [job(WORK_ORDER_OPEN, null, null, [4n]), job(WORK_ORDER_PLANNED, 10n, null, [4n])];
    expect(camerasInScope({ userId: 7n, teamId: 10n }, jobs)).toEqual([]);
  });
});
