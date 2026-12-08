import postgres from 'postgres';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runDevSeed } from './dev-seed';

vi.mock('dotenv/config', () => ({}));
vi.mock('postgres', () => ({ default: vi.fn() }));
vi.mock('./dev-seed', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./dev-seed')>()),
  runDevSeed: vi.fn(),
}));

const end = vi.fn<postgres.Sql['end']>().mockResolvedValue(undefined);

beforeEach(() => {
  vi.resetModules();
  end.mockClear();
  vi.mocked(postgres).mockReset().mockReturnValue({ end } as unknown as postgres.Sql);
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('DATABASE_URL', 'postgres://tester:test-only-password@localhost/seed_test');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('db:seed', () => {
  it('reports a seed failure thrown as a non-Error value and exits 1 after closing the connection', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    vi.mocked(runDevSeed).mockRejectedValueOnce('seed rows conflict');

    await import('./seed');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));

    expect(stderr).toHaveBeenCalledWith('seed rows conflict');
    expect(end).toHaveBeenCalledOnce();
  });

  it('opens one connection that discards server notices', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.mocked(runDevSeed).mockResolvedValueOnce({ users: 5, depots: 0 });

    await import('./seed');
    await vi.waitFor(() => expect(end).toHaveBeenCalledOnce());

    const options = vi.mocked(postgres).mock.calls[0]?.[1] as postgres.Options<Record<string, never>> | undefined;
    expect(options).toMatchObject({ max: 1 });
    expect(options?.onnotice?.({ severity: 'NOTICE', message: 'relation already exists, skipping' })).toBeUndefined();
  });
});
