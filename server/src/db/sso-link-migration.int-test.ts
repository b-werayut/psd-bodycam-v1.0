import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { expect, it } from 'vitest';

it('migrates legacy SSO settings before requiring a Microsoft link', async () => {
  const sql = postgres(process.env.DATABASE_URL as string, { max: 1 });
  try {
    await sql.begin(async (tx) => {
      await tx`create temporary table "Users" (
        "Id" integer primary key,
        "AzureObjectId" varchar(64),
        "SsoEnabled" boolean not null default true,
        "SsoVersion" integer not null default 1,
        "IsDeleted" boolean not null default false
      ) on commit drop`;
      await tx`insert into "Users" ("Id", "AzureObjectId", "SsoEnabled", "SsoVersion", "IsDeleted") values
        (1, null, true, 1, false),
        (2, 'linked-enabled', true, 3, false),
        (3, null, false, 4, false),
        (4, 'linked-disabled', false, 5, false),
        (5, null, true, 7, true)`;

      const migration = readFileSync('drizzle/0029_sso_requires_microsoft_link.sql', 'utf8');
      for (const statement of migration.split('--> statement-breakpoint')) await tx.unsafe(statement);

      expect(await tx`select * from "Users" order by "Id"`).toEqual([
        { Id: 1, AzureObjectId: null, SsoEnabled: false, SsoVersion: 2, IsDeleted: false },
        { Id: 2, AzureObjectId: 'linked-enabled', SsoEnabled: true, SsoVersion: 3, IsDeleted: false },
        { Id: 3, AzureObjectId: null, SsoEnabled: false, SsoVersion: 4, IsDeleted: false },
        { Id: 4, AzureObjectId: 'linked-disabled', SsoEnabled: false, SsoVersion: 5, IsDeleted: false },
        { Id: 5, AzureObjectId: null, SsoEnabled: false, SsoVersion: 8, IsDeleted: true },
      ]);

      const [created] = await tx`insert into "Users" ("Id") values (6) returning "SsoEnabled"`;
      expect(created.SsoEnabled).toBe(false);
      await expect(tx.savepoint(async (savepoint) => {
        await savepoint`update "Users" set "SsoEnabled" = true where "Id" = 1`;
      })).rejects.toMatchObject({ code: '23514', constraint_name: 'CK_Users_SsoRequiresAzure' });
      await tx`update "Users" set "AzureObjectId" = 'new-link', "SsoEnabled" = true where "Id" = 1`;
      const [linked] = await tx`select "SsoEnabled", "SsoVersion" from "Users" where "Id" = 1`;
      expect(linked).toEqual({ SsoEnabled: true, SsoVersion: 2 });
    });
  } finally {
    await sql.end();
  }
});
