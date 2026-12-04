import { expect, it, vi } from 'vitest';
import type { AuthUser } from '../../common/auth/auth-user';
import type { DrizzleDB } from '../../db/db.types';
import { EntraUserSyncService } from './entra-user-sync.service';
import * as graph from './graph-users.client';

it('propagates an unexpected configuration error without fetching the directory or using the database', async () => {
  const select = vi.fn();
  const db = { select } as unknown as DrizzleDB;
  const service = new EntraUserSyncService(db);
  const error = new Error('configuration reader failed');
  const config = vi.spyOn(graph, 'readGraphConfig').mockImplementationOnce(() => { throw error; });
  const fetchUsers = vi.spyOn(graph, 'fetchEntraUsers');

  try {
    await expect(service.sync({ id: 1n, roleCode: 'SUPER_ADMIN' } as AuthUser, {})).rejects.toBe(error);
    expect(select).not.toHaveBeenCalled();
    expect(fetchUsers).not.toHaveBeenCalled();
  } finally {
    config.mockRestore();
    fetchUsers.mockRestore();
  }
});
