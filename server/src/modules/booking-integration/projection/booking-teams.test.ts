import { describe, expect, it, vi } from 'vitest';
import type { DrizzleTx } from '../../../db/db.types';
import { upsertTeamByRef } from './booking-teams';

describe('upsertTeamByRef after concurrent creation', () => {
  function conflictedInsert(secondRead: { id: bigint }[]) {
    const where = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce(secondRead);
    const returning = vi.fn().mockResolvedValue([]);
    const tx = {
      select: () => ({ from: () => ({ where }) }),
      insert: () => ({ values: () => ({ onConflictDoNothing: () => ({ returning }) }) }),
    } as unknown as DrizzleTx;
    return { tx, where, returning };
  }

  it('uses the ID of the team created by the competing transaction', async () => {
    const { tx, where, returning } = conflictedInsert([{ id: 25n }]);
    await expect(upsertTeamByRef(tx, 'TEAM-CONCURRENT')).resolves.toBe(25n);
    expect(returning).toHaveBeenCalledOnce();
    expect(where).toHaveBeenCalledTimes(2);
  });

  it('reports that the team no longer exists when the next read is also empty', async () => {
    const { tx } = conflictedInsert([]);
    await expect(upsertTeamByRef(tx, 'TEAM-REMOVED')).rejects.toThrow('TEAM-REMOVED vanished after a conflict');
  });
});
