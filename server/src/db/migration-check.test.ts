import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import type { Sql } from 'postgres';
import { expect, it, vi } from 'vitest';
import { checkMigrations, readAppliedMigrations, readLocalMigrations, resolveMigrationsFolder } from './migration-check';

vi.mock('node:fs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs')>()),
  existsSync: vi.fn(),
}));

vi.mock('drizzle-orm/migrator', () => ({ readMigrationFiles: vi.fn() }));

function migrationsFolder(journal: object): string {
  const folder = mkdtempSync(join(tmpdir(), 'migrations-'));
  mkdirSync(join(folder, 'meta'));
  writeFileSync(join(folder, 'meta', '_journal.json'), JSON.stringify(journal), 'utf8');
  return folder;
}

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

it('labels each migration file with the tag of its journal entry', () => {
  const folder = migrationsFolder({ entries: [{ idx: 0, when: 1_000, tag: '0000_baseline' }] });
  vi.mocked(readMigrationFiles).mockReturnValueOnce([{ sql: [], bps: true, folderMillis: 1_000, hash: 'h0' }]);

  expect(readLocalMigrations(folder)).toEqual([{ hash: 'h0', folderMillis: 1_000, tag: '0000_baseline' }]);
  expect(readMigrationFiles).toHaveBeenCalledWith({ migrationsFolder: folder });
});

it('labels a migration file by its position when the journal does not list it', () => {
  const folder = migrationsFolder({});
  vi.mocked(readMigrationFiles).mockReturnValueOnce([{ sql: [], bps: true, folderMillis: 1_000, hash: 'h0' }]);

  expect(readLocalMigrations(folder)).toEqual([{ hash: 'h0', folderMillis: 1_000, tag: '(index 0)' }]);
});
