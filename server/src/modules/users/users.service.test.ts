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
  it.each([null, undefined])('rethrows a database rejection without details (%s) unchanged', async (reason) => {
    const tx = { update: () => ({ set: () => ({ where: () => Promise.reject(reason) }) }) };
    const db = { select: () => queryResult([target]), transaction: (run: (executor: unknown) => Promise<unknown>) => run(tx) };
    const notify = vi.fn();
    const [drizzle, tokens, setupCodes, notifier, devices] = [db, {}, {}, { notify }, {}] as unknown as ConstructorParameters<typeof UsersService>;

    await expect(new UsersService(drizzle, tokens, setupCodes, notifier, devices).update(superAdmin, 5n, { phone: '0812345678' })).rejects.toBe(reason);
    expect(notify).not.toHaveBeenCalled();
  });
});
