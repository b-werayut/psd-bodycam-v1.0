import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Sql } from 'postgres';
import { expect, it, vi } from 'vitest';
import { checkMigrations, readAppliedMigrations, resolveMigrationsFolder } from './migration-check';

vi.mock('node:fs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs')>()),
  existsSync: vi.fn(),
}));

it('returns no directory when none of the candidates has a migration journal', () => {
  vi.mocked(existsSync).mockReturnValue(false);
  const override = resolve('missing-migrations');

  expect(resolveMigrationsFolder({ DB_MIGRATIONS_DIR: override })).toBeNull();
  expect(existsSync).toHaveBeenCalledWith(resolve(override, 'meta', '_journal.json'));
  expect(existsSync).toHaveBeenCalledWith(resolve('drizzle', 'meta', '_journal.json'));
});

it('does not access the database when the migration bundle is absent', async () => {
  vi.mocked(existsSync).mockReturnValue(false);
  const sql = vi.fn();
  await expect(checkMigrations(sql as unknown as Sql, {})).resolves.toMatchObject({ verdict: 'no-files' });
  expect(sql).not.toHaveBeenCalled();
});

it('reads migration timestamps and normalizes a missing legacy timestamp to zero', async () => {
  const sql = vi.fn().mockResolvedValueOnce([{ present: true }]).mockResolvedValueOnce([
    { hash: 'legacy', created_at: null },
    { hash: 'new', created_at: '1500' },
  ]);
  await expect(readAppliedMigrations(sql as unknown as Sql)).resolves.toEqual([
    { hash: 'legacy', createdAt: 0 }, { hash: 'new', createdAt: 1500 },
  ]);
});
