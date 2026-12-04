import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type postgres from 'postgres';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyPendingMigrations } from './migration-run';

vi.mock('drizzle-orm/postgres-js/migrator', () => ({ migrate: vi.fn() }));
vi.mock('drizzle-orm/postgres-js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('drizzle-orm/postgres-js')>();
  return { ...actual, drizzle: () => actual.drizzle.mock() };
});

let folder: string;
const timestamp = 1_700_000_000_000;

beforeEach(() => {
  vi.mocked(migrate).mockReset().mockResolvedValue(undefined);
  folder = mkdtempSync(join(tmpdir(), 'migration-run-test-'));
  mkdirSync(join(folder, 'meta'));
});

afterEach(() => rmSync(folder, { recursive: true, force: true }));

function writeFixture(tags: string[]) {
  const entries = tags.map((tag, idx) => ({ idx, tag, when: timestamp + idx, breakpoints: false }));
  writeFileSync(join(folder, 'meta', '_journal.json'), JSON.stringify({ version: '7', dialect: 'postgresql', entries }));
  for (const tag of tags) writeFileSync(join(folder, `${tag}.sql`), 'SELECT 1;');
}

describe('applyPendingMigrations validation', () => {
  it('rejects an empty bundle before contacting the database', async () => {
    writeFixture([]);
    const query = vi.fn();
    await expect(applyPendingMigrations(query as unknown as postgres.Sql, folder, vi.fn())).rejects.toThrow('No migration files');
    expect(query).not.toHaveBeenCalled();
    expect(migrate).not.toHaveBeenCalled();
  });

  it('refuses to run SQL when an older migration is missing from the applied journal', async () => {
    writeFixture(['older_missing']);
    const query = vi.fn()
      .mockResolvedValueOnce([{ present: true }])
      .mockResolvedValueOnce([{ hash: 'different-later-migration', created_at: timestamp + 1 }]);
    const log = vi.fn();

    await expect(applyPendingMigrations(query as unknown as postgres.Sql, folder, log)).rejects.toThrow('permanently skipped');

    expect(log).toHaveBeenCalledWith(expect.stringContaining('older_missing'));
    expect(migrate).not.toHaveBeenCalled();
  });

  it('reports an incomplete journal if the migrator returns without recording the pending migration', async () => {
    writeFixture(['pending']);
    const query = vi.fn()
      .mockResolvedValueOnce([{ present: false }])
      .mockResolvedValueOnce([{ present: true }])
      .mockResolvedValueOnce([]);
    const log = vi.fn();

    await expect(applyPendingMigrations(query as unknown as postgres.Sql, folder, log)).rejects.toThrow('the set is still incomplete');

    expect(log).toHaveBeenCalledWith(expect.stringContaining('database is missing 1 migrations: pending'));
    expect(migrate).toHaveBeenCalledOnce();
  });
});
