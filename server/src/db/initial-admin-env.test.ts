import { describe, expect, it } from 'vitest';
import { InitialAdminInputError } from './initial-admin';
import { readInitialAdminEnv } from './initial-admin-env';

const env = {
  INITIAL_ADMIN_USERNAME: ' Ops.Admin ',
  INITIAL_ADMIN_FIRST_NAME: 'ผู้ดูแลระบบ',
  INITIAL_ADMIN_PASSWORD: 'Secret 12345',
};

describe('readInitialAdminEnv', () => {
  it('returns null while INITIAL_ADMIN_PASSWORD is unset or empty, whatever else is set', () => {
    expect(readInitialAdminEnv({})).toBeNull();
    expect(readInitialAdminEnv({ ...env, INITIAL_ADMIN_PASSWORD: undefined })).toBeNull();
    expect(readInitialAdminEnv({ ...env, INITIAL_ADMIN_PASSWORD: '' })).toBeNull();
  });

  it('reads the account with the same rules as create-admin', () => {
    expect(readInitialAdminEnv(env)).toEqual({
      input: { username: 'ops.admin', firstName: 'ผู้ดูแลระบบ', lastName: '', email: null },
      password: 'Secret 12345',
    });
    expect(
      readInitialAdminEnv({
        ...env,
        INITIAL_ADMIN_LAST_NAME: 'ทีมพัฒนา',
        INITIAL_ADMIN_EMAIL: 'ops@example.com',
        INITIAL_ADMIN_PASSWORD: 'Secret 12345\n',
      }),
    ).toEqual({
      input: { username: 'ops.admin', firstName: 'ผู้ดูแลระบบ', lastName: 'ทีมพัฒนา', email: 'ops@example.com' },
      password: 'Secret 12345',
    });
  });

  it.each([
    [{ INITIAL_ADMIN_USERNAME: undefined }, /INITIAL_ADMIN_USERNAME/],
    [{ INITIAL_ADMIN_USERNAME: 'has space' }, /INITIAL_ADMIN_USERNAME/],
    [{ INITIAL_ADMIN_FIRST_NAME: '  ' }, /INITIAL_ADMIN_FIRST_NAME/],
    [{ INITIAL_ADMIN_EMAIL: 'not-an-email' }, /INITIAL_ADMIN_EMAIL/],
    [{ INITIAL_ADMIN_PASSWORD: 'short-pw' }, /INITIAL_ADMIN_PASSWORD must be 10-200/],
    [{ INITIAL_ADMIN_PASSWORD: 'x'.repeat(201) }, /INITIAL_ADMIN_PASSWORD must be 10-200/],
  ])('names the env variable that is wrong %#', (override, message) => {
    expect(() => readInitialAdminEnv({ ...env, ...override })).toThrow(InitialAdminInputError);
    expect(() => readInitialAdminEnv({ ...env, ...override })).toThrow(message);
  });
});
