import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../../common/auth/auth-user';
import { UsersService } from './users.service';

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

const superAdmin = { id: 1n, username: 'admin', roleId: 1n, roleCode: 'SUPER_ADMIN', permissions: [] } as AuthUser;

const target = {
  Id: 5n,
  Username: 'somchai',
  FirstName: 'สมชาย',
  LastName: '',
  Email: null,
  Phone: null,
  RoleId: 3n,
  RoleCode: 'OPERATOR',
  RoleName: 'ผู้ปฏิบัติงาน',
  Status: 1,
  LastLoginAt: null,
  AzureObjectId: null,
  BookingEmployeeRef: null,
};

describe('UsersService.update', () => {
  it.each([
    { current: [] },
    { current: [{ enabled: true, version: 1, roleCode: 'SUPER_ADMIN' }] },
  ])('refuses an SSO change if the account became hidden or disappeared before locking ($current)', async ({ current }) => {
    const update = vi.fn();
    const tx = { select: () => queryResult(current), update };
    const db = { select: () => queryResult([target]), transaction: (run: (executor: unknown) => Promise<unknown>) => run(tx) };
    const notify = vi.fn();
    const actor = { ...superAdmin, roleCode: 'ADMIN' } as AuthUser;
    const args = [db, {}, {}, { notify }, {}, { bus: null }] as unknown as ConstructorParameters<typeof UsersService>;

    await expect(new UsersService(...args).update(actor, 5n, { ssoEnabled: false })).rejects.toMatchObject({
      response: { code: 'NOT_FOUND' },
    });

    expect(update).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('notifies user readers only after the account update commits', async () => {
    let committed = false;
    const emits: unknown[] = [];
    const tx = { update: () => ({ set: () => ({ where: () => Promise.resolve() }) }) };
    const db = {
      select: () => queryResult([target]),
      transaction: async (run: (executor: unknown) => Promise<unknown>) => {
        const result = await run(tx);
        committed = true;
        return result;
      },
    };
    const realtime = { bus: { to: (room: string) => ({ emit: (event: string, payload: unknown) => {
      emits.push({ room, event, payload, committed });
    } }) } };
    const args = [db, {}, {}, { notify: vi.fn() }, {}, realtime] as unknown as ConstructorParameters<typeof UsersService>;

    await new UsersService(...args).update(superAdmin, 5n, { phone: '0812345678' });

    expect(emits).toEqual([{ room: 'users', event: 'users:changed', payload: {}, committed: true }]);
  });
  it.each([null, undefined])('rethrows a database rejection without details (%s) unchanged', async (reason) => {
    const tx = { update: () => ({ set: () => ({ where: () => Promise.reject(reason) }) }) };
    const db = { select: () => queryResult([target]), transaction: (run: (executor: unknown) => Promise<unknown>) => run(tx) };
    const notify = vi.fn();
    const [drizzle, tokens, setupCodes, notifier, devices, realtime] = [db, {}, {}, { notify }, {}, { bus: null }] as unknown as ConstructorParameters<typeof UsersService>;

    await expect(new UsersService(drizzle, tokens, setupCodes, notifier, devices, realtime).update(superAdmin, 5n, { phone: '0812345678' })).rejects.toBe(reason);
    expect(notify).not.toHaveBeenCalled();
  });
});
