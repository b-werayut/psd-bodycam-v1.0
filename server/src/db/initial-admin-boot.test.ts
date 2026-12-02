import { describe, expect, it } from 'vitest';
import { createInitialAdminFromEnv, describeInitialAdminOutcome } from './initial-admin-boot';

const input = { username: 'admin', firstName: 'Admin', lastName: '', email: 'ops@example.com' };
const request = { input, password: 'Secret 12345' };

describe('createInitialAdminFromEnv', () => {
  it('does nothing without INITIAL_ADMIN_PASSWORD', async () => {
    await expect(createInitialAdminFromEnv({ INITIAL_ADMIN_USERNAME: 'admin' })).resolves.toBeNull();
  });

  it('removes INITIAL_ADMIN_PASSWORD from the environment even when the values are rejected', async () => {
    const env: NodeJS.ProcessEnv = { INITIAL_ADMIN_USERNAME: 'a', INITIAL_ADMIN_PASSWORD: 'Secret 12345' };
    await expect(createInitialAdminFromEnv(env)).rejects.toThrow(/INITIAL_ADMIN_USERNAME/);
    expect(env).not.toHaveProperty('INITIAL_ADMIN_PASSWORD');
  });

  it('refuses to run without DATABASE_URL', async () => {
    const env: NodeJS.ProcessEnv = {
      INITIAL_ADMIN_USERNAME: 'admin',
      INITIAL_ADMIN_FIRST_NAME: 'Admin',
      INITIAL_ADMIN_PASSWORD: 'Secret 12345',
    };
    await expect(createInitialAdminFromEnv(env)).rejects.toThrow(/DATABASE_URL/);
    expect(env).not.toHaveProperty('INITIAL_ADMIN_PASSWORD');
  });
});

describe('describeInitialAdminOutcome', () => {
  it('logs a created account and asks to remove the password', () => {
    const { level, message } = describeInitialAdminOutcome({ request, result: { created: true, userId: 7n } });
    expect(level).toBe('log');
    expect(message).toMatch(/created SUPER_ADMIN 'admin' \(user id 7\)/);
    expect(message).toMatch(/remove INITIAL_ADMIN_PASSWORD/);
    expect(message).not.toContain('Secret 12345');
  });

  it('warns when nothing was created', () => {
    const { level, message } = describeInitialAdminOutcome({
      request,
      result: { created: false, reason: 'SUPER_ADMIN_EXISTS' },
    });
    expect(level).toBe('warn');
    expect(message).toMatch(/SUPER_ADMIN account already exists/);
    expect(message).toMatch(/remove INITIAL_ADMIN_PASSWORD/);
  });
});
