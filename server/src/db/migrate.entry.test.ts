import postgres from 'postgres';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('dotenv/config', () => ({}));
vi.mock('postgres', () => ({ default: vi.fn() }));

const argv = process.argv;
const query = vi.fn();
const end = vi.fn<postgres.Sql['end']>().mockResolvedValue(undefined);

beforeEach(() => {
  vi.resetModules();
  query.mockReset();
  end.mockClear();
  vi.mocked(postgres).mockReset().mockReturnValue(Object.assign(query, { end }) as unknown as postgres.Sql);
  vi.stubEnv('DATABASE_URL', 'postgres://tester:test-only-password@localhost/migrate_test');
  process.argv = argv.slice(0, 2);
});

afterEach(() => {
  process.argv = argv;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('db:migrate:apply', () => {
  it('reports a lock query rejected with a non-Error value and exits 1 after closing the connection', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    query.mockRejectedValueOnce('advisory lock unavailable');

    await import('./migrate.entry');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));

    expect(stderr).toHaveBeenCalledWith('advisory lock unavailable');
    expect(end).toHaveBeenCalledWith({ timeout: 5 });
    expect(query).toHaveBeenCalledOnce();
  });

  it('opens one connection that discards server notices', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    query.mockRejectedValueOnce(new Error('connection refused'));

    await import('./migrate.entry');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));

    const options = vi.mocked(postgres).mock.calls[0]?.[1] as postgres.Options<Record<string, never>> | undefined;
    expect(options).toMatchObject({ max: 1 });
    expect(options?.onnotice?.({ severity: 'NOTICE', message: 'schema "drizzle" already exists, skipping' })).toBeUndefined();
  });
});
