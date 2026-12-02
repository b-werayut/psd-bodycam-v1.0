import postgres, { type TransactionSql } from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../common/auth/password';
import { insertInitialAdmin, type InitialAdminInput } from './initial-admin';

const sql = postgres(process.env.DATABASE_URL as string, { max: 1, onnotice: () => {} });

const ROLLBACK = new Error('rollback');

const input: InitialAdminInput = {
  username: 'it-initial-admin',
  firstName: 'ผู้ดูแลระบบ',
  lastName: 'ทดสอบ',
  email: 'it-initial-admin@example.com',
};

async function inRolledBackTransaction(body: (tx: TransactionSql) => Promise<void>): Promise<void> {
  await expect(
    sql.begin(async (tx) => {
      await body(tx);
      throw ROLLBACK;
    }),
  ).rejects.toBe(ROLLBACK);
}

async function withoutSuperAdmins(tx: TransactionSql): Promise<void> {
  await tx`
    update "Users" set "IsDeleted" = true, "DeletedAt" = now()
    where "RoleId" = (select "Id" from "Roles" where "Code" = 'SUPER_ADMIN') and "IsDeleted" = false`;
}

describe('insertInitialAdmin', () => {
  afterAll(async () => {
    await sql.end();
  });

  it('creates an active SUPER_ADMIN with the hashed password when there is none, and refuses a second one', async () => {
    const passwordHash = await hashPassword('First-admin-pw');

    await inRolledBackTransaction(async (tx) => {
      await withoutSuperAdmins(tx);

      const result = await insertInitialAdmin(tx, input, passwordHash);
      expect(result.created).toBe(true);

      const [row] = await tx`
        select u."Username", u."FirstName", u."LastName", u."Email", u."Status", u."PasswordHash", r."Code"
        from "Users" u join "Roles" r on r."Id" = u."RoleId"
        where u."Username" = ${input.username} and u."IsDeleted" = false`;
      expect(row).toMatchObject({
        Username: 'it-initial-admin',
        FirstName: 'ผู้ดูแลระบบ',
        LastName: 'ทดสอบ',
        Email: 'it-initial-admin@example.com',
        Status: 1,
        Code: 'SUPER_ADMIN',
      });
      expect(await verifyPassword(row!.PasswordHash as string, 'First-admin-pw')).toBe(true);

      const again = await insertInitialAdmin(tx, { ...input, username: 'it-initial-admin-2', email: null }, passwordHash);
      expect(again).toEqual({ created: false, reason: 'SUPER_ADMIN_EXISTS' });
    });
  });

  it('refuses a username or email that another account already uses', async () => {
    const passwordHash = await hashPassword('First-admin-pw');

    await inRolledBackTransaction(async (tx) => {
      await withoutSuperAdmins(tx);
      await tx`
        insert into "Users" ("Username", "FirstName", "LastName", "Email", "RoleId", "PasswordHash", "Status")
        select 'it-initial-admin', 'Other', '', 'IT-Initial-Admin@example.com', r."Id", ${passwordHash}, 1
        from "Roles" r where r."Code" = 'VIEWER'`;

      expect(await insertInitialAdmin(tx, input, passwordHash)).toEqual({ created: false, reason: 'USERNAME_TAKEN' });
      expect(await insertInitialAdmin(tx, { ...input, username: 'it-initial-admin-2' }, passwordHash)).toEqual({
        created: false,
        reason: 'EMAIL_TAKEN',
      });
    });
  });
});
