import { describe, expect, it, vi } from 'vitest';
import type { DrizzleTx } from '../../db/db.types';
import { RolePermissions, Users, WorkOrders } from '../../db/schema';
import type { WorkOrderChange } from '../work-orders/work-order-writer.service';
import { TeamJobNotifier } from './team-job-notifier';

const queryResult = (rows: unknown[]): unknown => {
  const chain: unknown = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === 'then' ? (resolve: (value: unknown[]) => unknown) => resolve(rows) : () => chain,
    },
  );
  return chain;
};

describe('TeamJobNotifier', () => {
  it('records nothing when the new work order can no longer be read', async () => {
    const rowsByTable = new Map<unknown, unknown[]>([
      [RolePermissions, [{ roleId: 5n }]],
      [Users, [{ id: 31n }]],
      [WorkOrders, []],
    ]);
    const insert = vi.fn();
    const tx = { select: () => ({ from: (table: unknown) => queryResult(rowsByTable.get(table)!) }), insert };
    const change: WorkOrderChange = {
      workOrderId: 404n,
      status: 6,
      needsReview: false,
      rowVersion: 1,
      teamId: null,
      leaderUserId: 31n,
      change: 'created',
    };

    await expect(new TeamJobNotifier().record(tx as unknown as DrizzleTx, change)).resolves.toEqual([]);
    expect(insert).not.toHaveBeenCalled();
  });
});
