import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readLocalMigrations, resolveMigrationsFolder } from './migration-check';
import { applyPendingMigrations } from './migration-run';

const FRESH_DATABASE = `bwc_fresh_migrate_${process.pid}_test`;

function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

const testUrl = process.env.DATABASE_URL as string;
const admin = postgres(withDatabase(testUrl, 'postgres'), { max: 1, onnotice: () => {} });
const folder = resolveMigrationsFolder() as string;
const tags = readLocalMigrations(folder).map((ref) => ref.tag);

describe('applyPendingMigrations on a database that was never migrated', () => {
  let sql: postgres.Sql;
  const log: string[] = [];

  beforeAll(async () => {
    await admin.unsafe(`DROP DATABASE IF EXISTS "${FRESH_DATABASE}" WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE "${FRESH_DATABASE}"`);
    sql = postgres(withDatabase(testUrl, FRESH_DATABASE), { max: 1, onnotice: () => {} });
  });

  afterAll(async () => {
    await sql?.end();
    await admin.unsafe(`DROP DATABASE IF EXISTS "${FRESH_DATABASE}" WITH (FORCE)`);
    await admin.end();
  });

  it('applies every migration, so the reference data exists', { timeout: 120_000 }, async () => {
    expect(tags.length).toBeGreaterThan(0);

    const result = await applyPendingMigrations(sql, folder, (line) => log.push(line));

    expect(result).toEqual({ applied: tags, total: tags.length });
    const [role] = await sql`select "Code" from "Roles" where "Code" = 'SUPER_ADMIN'`;
    expect(role).toEqual({ Code: 'SUPER_ADMIN' });
    expect(log.at(-1)).toBe(`- all applied (${tags.length} migrations in total)`);
  });

  it('applies nothing on the next run', async () => {
    expect(await applyPendingMigrations(sql, folder, (line) => log.push(line))).toEqual({
      applied: [],
      total: tags.length,
    });
  });
});
