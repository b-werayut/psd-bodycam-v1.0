import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyPassword } from '../common/auth/password';
import * as migrationCheck from './migration-check';
import { applyPendingMigrations } from './migration-run';

// The integration setup has already loaded dotenv. Keep its fallback from
// reloading a developer's DATABASE_URL when testing a missing configuration.
vi.mock('dotenv/config', () => ({}));

const testUrl = process.env.DATABASE_URL;
if (!testUrl) throw new Error('The integration test database is required');
const name = `bwc_cli_${randomUUID().replaceAll('-', '')}_test`;
const cliUrl = new URL(testUrl);
cliUrl.pathname = `/${name}`;
const adminUrl = new URL(testUrl);
adminUrl.pathname = '/postgres';
const admin = postgres(adminUrl.toString(), { max: 1, onnotice: () => undefined });
const sql = postgres(cliUrl.toString(), { max: 1, onnotice: () => undefined });

const argv = process.argv;
const exitCode = process.exitCode;
const log = () => vi.spyOn(console, 'log').mockImplementation(() => undefined);
const errorLog = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);

beforeAll(async () => {
  await admin`CREATE DATABASE ${admin(name)}`;
  const folder = migrationCheck.resolveMigrationsFolder();
  if (!folder) throw new Error('The integration test needs real migrations');
  await applyPendingMigrations(sql, folder, () => undefined);
});

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('DATABASE_URL', cliUrl.toString());
  process.argv = argv.slice(0, 2);
  process.exitCode = undefined;
});

afterEach(() => {
  process.argv = argv;
  process.exitCode = exitCode;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await sql.end();
  await admin`DROP DATABASE IF EXISTS ${admin(name)} WITH (FORCE)`;
  await admin.end();
});

function adminInput(isTTY = false) {
  process.argv.push('--username', 'cli-admin', '--first-name', 'CLI Admin');
  const stdin = Object.assign(Readable.from([Buffer.from('test-cli-'), Buffer.from('password\r\n')]), { isTTY });
  vi.spyOn(process, 'stdin', 'get').mockReturnValue(stdin as typeof process.stdin);
}

function interceptExit() {
  // The CLI has already logged the failure by the time it terminates.
  return vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
}

describe('admin:create', () => {
  afterEach(async () => {
    await sql`delete from "Users" where "Username" = 'cli-admin'`;
  });

  it('creates the first admin with the password piped in multiple chunks', async () => {
    const stdout = log();
    adminInput();
    await import('./create-admin.entry');
    await vi.waitFor(() => expect(process.exitCode).toBe(0));

    const [user] = await sql<{ Id: string; PasswordHash: string; Code: string }[]>`
      select u."Id", u."PasswordHash", r."Code" from "Users" u join "Roles" r on r."Id" = u."RoleId"
      where u."Username" = 'cli-admin'`;
    expect(user?.Code).toBe('SUPER_ADMIN');
    expect(await verifyPassword(user?.PasswordHash, 'test-cli-password')).toBe(true);
    expect(stdout).toHaveBeenCalledWith(`created SUPER_ADMIN 'cli-admin' (user id ${user.Id})`);
    expect(stdout).toHaveBeenCalledWith(`database: ${cliUrl.toString().replace(/:\/\/([^:]+):[^@]+@/, '://$1:***@')}`);
  });

  it('returns exit code 1 when an active admin already exists', async () => {
    await sql`insert into "Users" ("Username", "FirstName", "LastName", "RoleId", "Status")
      select 'cli-admin', 'Existing', '', "Id", 1 from "Roles" where "Code" = 'SUPER_ADMIN'`;
    log();
    const stderr = errorLog();
    adminInput();
    await import('./create-admin.entry');
    await vi.waitFor(() => expect(process.exitCode).toBe(1));

    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('a SUPER_ADMIN account already exists'));
    const [user] = await sql`select "FirstName" from "Users" where "Username" = 'cli-admin'`;
    expect(user?.FirstName).toBe('Existing');
  });

  it('rejects terminal input with usage instructions and exit code 2', async () => {
    const stderr = errorLog();
    adminInput(true);
    await import('./create-admin.entry');
    await vi.waitFor(() => expect(process.exitCode).toBe(2));

    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('pipe the password into stdin'));
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('--first-name'));
  });

  it('reports missing database configuration with exit code 2', async () => {
    const stderr = errorLog();
    vi.stubEnv('DATABASE_URL', undefined);
    adminInput();
    await import('./create-admin.entry');
    await vi.waitFor(() => expect(process.exitCode).toBe(2));

    expect(stderr.mock.calls).toEqual([['DATABASE_URL is not set']]);
  });
});

describe('db:migrate:apply', () => {
  it('checks an up-to-date database selected by the URL argument and releases its advisory lock', async () => {
    const stdout = log();
    vi.stubEnv('DATABASE_URL', ' ');
    process.argv.push(cliUrl.toString());
    await import('./migrate.entry');
    await vi.waitFor(() => expect(stdout).toHaveBeenCalledWith(expect.stringContaining('already up to date')));

    await vi.waitFor(async () => {
      const [row] = await sql<{ got: boolean }[]>`select pg_try_advisory_lock(728401991) as got`;
      expect(row.got).toBe(true);
    });
    await sql`select pg_advisory_unlock(728401991)`;
  });

  it('times out with exit code 1 when another session keeps the lock', async () => {
    log();
    const stderr = errorLog();
    const exit = interceptExit();
    vi.stubEnv('DB_MIGRATE_LOCK_WAIT_SECONDS', '0.1');
    await sql`select pg_advisory_lock(728401991)`;
    try {
      await import('./migrate.entry');
      await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1), { timeout: 4_000 });
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('another process is applying migrations'));
      expect(stderr).toHaveBeenCalledWith(expect.stringContaining('Waited more than 0.1 seconds'));
    } finally {
      await sql`select pg_advisory_unlock(728401991)`;
    }
  });

  it('refuses to run with no database URL', async () => {
    const stderr = errorLog();
    const exit = interceptExit();
    vi.stubEnv('DATABASE_URL', undefined);
    await import('./migrate.entry');

    expect(exit).toHaveBeenCalledWith(1);
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('DATABASE_URL not found'));
  });

  it('reports a missing migration bundle before connecting to the database', async () => {
    const stderr = errorLog();
    const exit = interceptExit();
    vi.doMock('./migration-check', async (importOriginal) => ({
      ...await importOriginal<typeof migrationCheck>(),
      resolveMigrationsFolder: () => null,
    }));
    try {
      await import('./migrate.entry');
      expect(exit).toHaveBeenCalledWith(1);
      expect(stderr).toHaveBeenCalledWith(expect.stringContaining('Migrations folder not found'));
    } finally {
      vi.doUnmock('./migration-check');
    }
  });
});

describe('db:seed', () => {
  it('writes the demo accounts and prints the variables used to configure their passwords', async () => {
    const stdout = log();
    vi.stubEnv('SEED_DEMO_PASSWORD', 'test-seed-password');
    await import('./seed');
    await vi.waitFor(() => expect(stdout).toHaveBeenCalledWith(expect.stringContaining('seed done: 5 user accounts')));

    const [viewer] = await sql<{ PasswordHash: string }[]>`
      select "PasswordHash" from "Users" where "Username" = 'viewer1'`;
    expect(await verifyPassword(viewer?.PasswordHash, 'test-seed-password')).toBe(true);
    expect(stdout).toHaveBeenCalledWith(expect.stringMatching(/admin\s+SUPER_ADMIN\s+password: SEED_ADMIN_PASSWORD/));
    expect(stdout).toHaveBeenCalledWith(expect.stringMatching(/viewer1\s+VIEWER\s+password: SEED_DEMO_PASSWORD/));
    expect(stdout.mock.calls.flat().join('\n')).not.toContain('test-seed-password');
  });

  it.each([
    ['production', 'production', 'dev machines only'],
    ['no database URL', 'test', 'DATABASE_URL is not set'],
  ])('refuses to seed with %s', async (_name, nodeEnv, message) => {
    const stderr = errorLog();
    const exit = interceptExit();
    vi.stubEnv('NODE_ENV', nodeEnv);
    vi.stubEnv('DATABASE_URL', undefined);
    await import('./seed');

    expect(exit).toHaveBeenCalledWith(1);
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining(message));
  });
});
