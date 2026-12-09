import type postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { readAppliedMigrations, readLocalMigrations } from './migration-check';
import { compareMigrations, describeMigrationStatus } from './migration-status';

export type MigrationRunResult = { applied: string[]; total: number };

export async function applyPendingMigrations(
  sql: postgres.Sql,
  folder: string,
  log: (line: string) => void,
): Promise<MigrationRunResult> {
  const files = readLocalMigrations(folder);
  if (files.length === 0) throw new Error(`No migration files in ${folder}`);

  const before = compareMigrations(files, (await readAppliedMigrations(sql)) ?? []);
  if (before.verdict === 'skipped') {
    for (const line of describeMigrationStatus(before).lines) log(`  ${line}`);
    throw new Error('Some migrations were permanently skipped by the migrator. Fix them by hand first');
  }
  if (before.pending.length === 0) {
    log(`- already up to date (${before.appliedCount} migrations), nothing to apply`);
    return { applied: [], total: before.appliedCount };
  }

  log(`- ${before.pending.length} to apply:`);
  for (const ref of before.pending) log(`    ${ref.tag}`);

  await migrate(drizzle(sql), { migrationsFolder: folder });

  const after = compareMigrations(files, await readAppliedMigrations(sql));
  if (after.pending.length > 0 || after.skipped.length > 0) {
    for (const line of describeMigrationStatus(after).lines) log(`  ${line}`);
    throw new Error('Migrations applied but the set is still incomplete');
  }
  log(`- all applied (${after.appliedCount} migrations in total)`);
  return { applied: before.pending.map((ref) => ref.tag), total: after.appliedCount };
}
