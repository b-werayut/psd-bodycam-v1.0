import type { Sql } from 'postgres';
import { hashPassword } from '../common/auth/password';
import type { RoleCode } from '../common/auth/permission-catalog';
import { normalizeUsername } from '../common/auth/username';
import { present } from '../common/validation/present';

type Env = Record<string, string | undefined>;

export type SeedUser = {
  username: string;
  firstName: string;
  lastName: string;
  role: RoleCode;
  bookingEmployeeRef?: string;
  employeeCode?: string;
  phone?: string;
};
export const SEED_USERS: readonly SeedUser[] = [
  { username: 'admin', firstName: 'ผู้ดูแลระบบ', lastName: '', role: 'SUPER_ADMIN' },
  { username: 'companyadmin1', firstName: 'ผู้ดูแลบริษัท', lastName: 'ทดสอบ', role: 'ADMIN' },
  { username: 'operator1', firstName: 'สมชาย', lastName: 'ใจดี', role: 'OPERATOR' },
  { username: 'viewer1', firstName: 'ผู้ดูข้อมูล', lastName: 'ทดสอบ', role: 'VIEWER' },
  {
    username: 'teamleader1',
    firstName: 'สมหญิง',
    lastName: 'รักงาน',
    role: 'TEAM_LEADER',
    bookingEmployeeRef: 'BK-EMP-0002',
    employeeCode: 'EMP-0002',
    phone: '0812345678',
  },
];

export const DEFAULT_ADMIN_PASSWORD = 'Admin@12345';
export const DEFAULT_DEMO_PASSWORD = 'Demo@12345';

export function assertSeedAllowed(env: Env): void {
  if ((env.NODE_ENV ?? '').trim() === 'production') {
    throw new Error('db:seed is for dev machines only and refuses to run when NODE_ENV=production');
  }
}

export function seedPassword(role: RoleCode, env: Env): string {
  const value = role === 'SUPER_ADMIN' ? env.SEED_ADMIN_PASSWORD : env.SEED_DEMO_PASSWORD;
  if (value && value.trim()) return value;
  return role === 'SUPER_ADMIN' ? DEFAULT_ADMIN_PASSWORD : DEFAULT_DEMO_PASSWORD;
}

export async function runDevSeed(
  sql: Sql,
  env: Env,
): Promise<{ users: number }> {
  assertSeedAllowed(env);

  const users = await Promise.all(
    SEED_USERS.map(async (u) => ({
      ...u,
      username: normalizeUsername(u.username),
      passwordHash: await hashPassword(seedPassword(u.role, env)),
    })),
  );

  await sql.begin(async (tx) => {
    const roleCodes = [...new Set(users.map((u) => u.role))];
    const roles = await tx<{ Id: string; Code: string }[]>`select "Id", "Code" from "Roles" where "Code" in ${tx(roleCodes)}`;
    const roleId = new Map(roles.map((r) => [r.Code, r.Id]));
    const missing = roleCodes.filter((c) => !roleId.has(c));
    if (missing.length) {
      throw new Error(`Role not found: ${missing.join(', ')}. Run npm run db:migrate before db:seed`);
    }

    for (const u of users) {
      const [existing] = await tx<{ Id: string }[]>`
        select "Id" from "Users" where lower("Username") = ${u.username} and "IsDeleted" = false`;
      if (existing) {
        await tx`
          update "Users" set "FirstName" = ${u.firstName}, "LastName" = ${u.lastName},
            "BookingEmployeeRef" = ${u.bookingEmployeeRef ?? null},
            "EmployeeCode" = ${u.employeeCode ?? null}, "Phone" = ${u.phone ?? null},
            "RoleId" = ${present(roleId.get(u.role), `role ${u.role}`)}, "PasswordHash" = ${u.passwordHash},
            "Status" = 1, "FailedLoginCount" = 0, "LockedUntil" = null,
            "SelfServiceFailedCount" = 0, "SelfServiceLockedAt" = null, "UpdatedAt" = now()
          where "Id" = ${existing.Id}`;
      } else {
        await tx`
          insert into "Users" ("Username", "FirstName", "LastName", "BookingEmployeeRef", "EmployeeCode", "Phone", "RoleId", "PasswordHash", "Status")
          values (${u.username}, ${u.firstName}, ${u.lastName}, ${u.bookingEmployeeRef ?? null}, ${u.employeeCode ?? null},
            ${u.phone ?? null}, ${present(roleId.get(u.role), `role ${u.role}`)}, ${u.passwordHash}, 1)`;
      }
    }
  });

  return { users: users.length };
}
