import postgres from 'postgres';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../common/auth/password';
import { createTestUsers, dropTestUsers, type TestSql } from '../test/int-helpers';
import { createInitialAdminFromEnv } from './initial-admin-boot';

const sql = postgres(process.env.DATABASE_URL as string, {
  max: 1,
  onnotice: () => {},
  types: { bigint: postgres.BigInt },
}) as unknown as TestSql;

const BOOT_ADMIN = 'it-boot-admin';
const EXISTING_ADMIN = 'it-boot-existing-admin';

function bootEnv(): NodeJS.ProcessEnv {
  return {
    DATABASE_URL: process.env.DATABASE_URL,
    INITIAL_ADMIN_USERNAME: BOOT_ADMIN,
    INITIAL_ADMIN_FIRST_NAME: 'ผู้ดูแลระบบ',
    INITIAL_ADMIN_PASSWORD: 'Boot-admin-pw',
  };
}

async function activeSuperAdminIds(): Promise<bigint[]> {
  const rows = await sql`
    select u."Id" from "Users" u join "Roles" r on r."Id" = u."RoleId"
    where r."Code" = 'SUPER_ADMIN' and u."IsDeleted" = false`;
  return rows.map((row) => row.Id as bigint);
}

describe('createInitialAdminFromEnv', () => {
  afterEach(async () => {
    await dropTestUsers(sql, [BOOT_ADMIN, EXISTING_ADMIN]);
  });

  afterAll(async () => {
    await sql.end();
  });

  it('creates the SUPER_ADMIN from the environment when none exists, then removes the password variable', async () => {
    const hidden = await activeSuperAdminIds();
    if (hidden.length) await sql`update "Users" set "IsDeleted" = true, "DeletedAt" = now() where "Id" in ${sql(hidden)}`;
    try {
      const env = bootEnv();
      const outcome = await createInitialAdminFromEnv(env);

      expect(outcome?.result.created).toBe(true);
      expect(env).not.toHaveProperty('INITIAL_ADMIN_PASSWORD');
      const [row] = await sql`
        select u."FirstName", u."Status", u."PasswordHash", r."Code"
        from "Users" u join "Roles" r on r."Id" = u."RoleId"
        where u."Username" = ${BOOT_ADMIN} and u."IsDeleted" = false`;
      expect(row).toMatchObject({ FirstName: 'ผู้ดูแลระบบ', Status: 1, Code: 'SUPER_ADMIN' });
      expect(await verifyPassword(row!.PasswordHash as string, 'Boot-admin-pw')).toBe(true);
    } finally {
      if (hidden.length) await sql`update "Users" set "IsDeleted" = false, "DeletedAt" = null where "Id" in ${sql(hidden)}`;
    }
  });

  it('creates nothing while a SUPER_ADMIN exists', async () => {
    await createTestUsers(sql, [{ username: EXISTING_ADMIN, role: 'SUPER_ADMIN' }], await hashPassword('Existing-pw-1'));

    const outcome = await createInitialAdminFromEnv(bootEnv());

    expect(outcome?.result).toEqual({ created: false, reason: 'SUPER_ADMIN_EXISTS' });
    const rows = await sql`select 1 from "Users" where "Username" = ${BOOT_ADMIN}`;
    expect(rows).toHaveLength(0);
  });
});
