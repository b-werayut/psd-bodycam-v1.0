import { Logger } from '@nestjs/common';
import postgres from 'postgres';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkMigrationsForBoot, guardMigrationsOrExit } from './assert-migrations';
import { readLocalMigrations, resolveMigrationsFolder } from './migration-check';

vi.mock('postgres', () => ({ default: vi.fn() }));

const url = 'postgres://tester:test-only-password@localhost/schema_test';
const exitSignal = new Error('process exit');
const end = vi.fn<postgres.Sql['end']>().mockResolvedValue(undefined);
const query = vi.fn();
const consoleLog = (level: 'log' | 'warn' | 'error') => vi.spyOn(Logger, level).mockImplementation(() => undefined);

beforeEach(() => {
  query.mockReset();
  end.mockClear();
  vi.mocked(postgres).mockReset().mockReturnValue(Object.assign(query, { end }) as unknown as postgres.Sql);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('guardMigrationsOrExit', () => {
  it('honors the off mode without opening a database connection', async () => {
    const warn = consoleLog('warn');
    vi.stubEnv('DB_MIGRATION_CHECK', 'off');
    await guardMigrationsOrExit();

    expect(postgres).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('schema check is skipped'), 'MigrationCheck');
  });

  it('reports invalid mode and missing URL without opening a connection', async () => {
    const error = consoleLog('error');
    await expect(checkMigrationsForBoot({ DB_MIGRATION_CHECK: 'invalid' })).resolves.toBeNull();

    expect(postgres).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(expect.stringContaining("falling back to 'enforce'"), 'MigrationCheck');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('DATABASE_URL is not set'), 'MigrationCheck');
  });

  it.each(['enforce', 'warn'])('logs a missing DB journal in %s mode and applies its boot policy', async (mode) => {
    const error = consoleLog('error');
    const warn = consoleLog('warn');
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => { throw exitSignal; });
    query.mockResolvedValueOnce([{ present: false }]);
    const boot = guardMigrationsOrExit({ DATABASE_URL: url, DB_MIGRATION_CHECK: mode });

    if (mode === 'enforce') {
      await expect(boot).rejects.toBe(exitSignal);
      expect(exit).toHaveBeenCalledWith(1);
      expect(error).toHaveBeenCalledWith(expect.stringContaining('Not starting the process'), 'MigrationCheck');
    } else {
      await expect(boot).resolves.toBeUndefined();
      expect(exit).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Starting even though'), 'MigrationCheck');
    }
    expect(error).toHaveBeenCalledWith(expect.stringContaining('has never been through the migrator'), 'MigrationCheck');
    expect(end).toHaveBeenCalledWith({ timeout: 5 });
  });

  it.each([false, true])('allows startup with a current schema (database has a newer migration: %s)', async (ahead) => {
    const log = consoleLog('log');
    const warn = consoleLog('warn');
    const files = readLocalMigrations(resolveMigrationsFolder({}));
    const records = files.map(({ hash, folderMillis }) => ({ hash, created_at: folderMillis }));
    if (ahead) records.push({ hash: 'migration-from-newer-image', created_at: Date.now() });
    query.mockResolvedValueOnce([{ present: true }]).mockResolvedValueOnce(records);

    await expect(guardMigrationsOrExit({ DATABASE_URL: url })).resolves.toBeUndefined();

    if (ahead) expect(warn).toHaveBeenCalledWith(expect.stringContaining('this image does not contain'), 'MigrationCheck');
    else expect(log).toHaveBeenCalledWith(expect.stringContaining('schema matches the image'), 'MigrationCheck');
  });

  it.each([new Error('DB offline'), 'DB offline'])('allows startup and redacts the URL when schema inspection fails', async (cause) => {
    const warn = consoleLog('warn');
    query.mockRejectedValueOnce(cause);

    await expect(checkMigrationsForBoot({ DATABASE_URL: url })).resolves.toBeNull();

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('postgres://tester:***@localhost/schema_test'), 'MigrationCheck');
    const warning: unknown = warn.mock.calls[0]?.[0];
    expect(warning).toEqual(expect.stringContaining('DB offline'));
    expect(warning).not.toEqual(expect.stringContaining('test-only-password'));
    expect(end).toHaveBeenCalledWith({ timeout: 5 });
  });
});

describe('checkMigrationsForBoot', () => {
  it('checks over one short-lived connection that discards server notices', async () => {
    consoleLog('error');
    const warn = consoleLog('warn');
    query.mockResolvedValueOnce([{ present: false }]);

    await expect(checkMigrationsForBoot({ DATABASE_URL: url })).resolves.toMatchObject({ blocked: true });

    const options = vi.mocked(postgres).mock.calls[0]?.[1] as postgres.Options<Record<string, never>> | undefined;
    expect(options).toMatchObject({ max: 1, connect_timeout: 10 });
    expect(options?.onnotice?.({ severity: 'NOTICE', message: 'relation already exists, skipping' })).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });
});
