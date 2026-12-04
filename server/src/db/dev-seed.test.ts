import type { Sql } from 'postgres';
import { describe, expect, it, vi } from 'vitest';
import { assertSeedAllowed, runDevSeed, seedPassword } from './dev-seed';

describe('dev seed guards', () => {
  it('refuses NODE_ENV=production', () => {
    expect(() => assertSeedAllowed({ NODE_ENV: 'production' })).toThrow(/production/);
  });

  it('allows development, test and unset NODE_ENV', () => {
    expect(() => assertSeedAllowed({ NODE_ENV: 'development' })).not.toThrow();
    expect(() => assertSeedAllowed({ NODE_ENV: 'test' })).not.toThrow();
    expect(() => assertSeedAllowed({})).not.toThrow();
  });

  it('uses SEED_ADMIN_PASSWORD for admin and SEED_DEMO_PASSWORD for the rest, with fallbacks', () => {
    expect(seedPassword('SUPER_ADMIN', {})).toBe('Admin@12345');
    expect(seedPassword('OPERATOR', {})).toBe('Demo@12345');
    const env = { SEED_ADMIN_PASSWORD: 'a-secret', SEED_DEMO_PASSWORD: 'd-secret' };
    expect(seedPassword('SUPER_ADMIN', env)).toBe('a-secret');
    expect(seedPassword('ADMIN', env)).toBe('d-secret');
    expect(seedPassword('VIEWER', { SEED_DEMO_PASSWORD: '  ' })).toBe('Demo@12345');
  });
});

it('refuses to create demo users when the database has no seeded roles', async () => {
  const tx = vi.fn((query: TemplateStringsArray | string[]) =>
    'raw' in query ? Promise.resolve([]) : query,
  );
  const connection = { begin: (callback: (sql: typeof tx) => Promise<void>) => callback(tx) } as unknown as Sql;

  await expect(runDevSeed(connection, { NODE_ENV: 'test' })).rejects.toThrow(/Role not found:.*SUPER_ADMIN.*db:migrate/);
  const statements = tx.mock.calls.filter(([query]) => 'raw' in query);
  expect(statements).toHaveLength(1);
  expect(statements[0][0].join('')).toContain('from "Roles"');
});
