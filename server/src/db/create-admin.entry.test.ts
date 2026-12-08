import { Readable } from 'node:stream';
import postgres from 'postgres';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InitialAdminResult } from './initial-admin';

vi.mock('dotenv/config', () => ({}));
vi.mock('postgres', () => ({ default: vi.fn() }));

const argv = process.argv;
const exitCode = process.exitCode;
const begin = vi.fn<() => Promise<InitialAdminResult>>();
const end = vi.fn<postgres.Sql['end']>().mockResolvedValue(undefined);

beforeEach(() => {
  vi.resetModules();
  begin.mockReset();
  end.mockClear();
  vi.mocked(postgres).mockReset().mockReturnValue({ begin, end } as unknown as postgres.Sql);
  vi.stubEnv('DATABASE_URL', 'postgres://tester:test-only-password@localhost/cli_test');
  process.argv = [...argv.slice(0, 2), '--username', 'cli-admin', '--first-name', 'CLI Admin'];
  process.exitCode = undefined;
  const stdin = Object.assign(Readable.from([Buffer.from('test-cli-password\n')]), { isTTY: false });
  vi.spyOn(process, 'stdin', 'get').mockReturnValue(stdin as typeof process.stdin);
});

afterEach(() => {
  process.argv = argv;
  process.exitCode = exitCode;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('admin:create', () => {
  it('creates the admin over one connection that discards server notices', async () => {
    const stdout = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    begin.mockResolvedValueOnce({ created: true, userId: 41n });

    await import('./create-admin.entry');
    await vi.waitFor(() => expect(process.exitCode).toBe(0));

    expect(stdout).toHaveBeenCalledWith("created SUPER_ADMIN 'cli-admin' (user id 41)");
    const options = vi.mocked(postgres).mock.calls[0]?.[1] as postgres.Options<Record<string, never>> | undefined;
    expect(options).toMatchObject({ max: 1 });
    expect(options?.onnotice?.({ severity: 'NOTICE', message: 'advisory lock taken' })).toBeUndefined();
    expect(end).toHaveBeenCalledOnce();
  });

  it('reports a database failure thrown as a non-Error value with exit code 2 and no usage text', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    begin.mockRejectedValueOnce('connection terminated');

    await import('./create-admin.entry');
    await vi.waitFor(() => expect(process.exitCode).toBe(2));

    expect(stderr.mock.calls).toEqual([['connection terminated']]);
    expect(end).toHaveBeenCalledOnce();
  });
});
