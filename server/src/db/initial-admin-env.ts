import {
  validateInitialAdmin,
  validatePassword,
  type InitialAdminFieldNames,
  type InitialAdminInput,
} from './initial-admin';

export const INITIAL_ADMIN_ENV = {
  username: 'INITIAL_ADMIN_USERNAME',
  firstName: 'INITIAL_ADMIN_FIRST_NAME',
  lastName: 'INITIAL_ADMIN_LAST_NAME',
  email: 'INITIAL_ADMIN_EMAIL',
  password: 'INITIAL_ADMIN_PASSWORD',
} as const satisfies InitialAdminFieldNames & { password: string };

export type InitialAdminRequest = { input: InitialAdminInput; password: string };

export function readInitialAdminEnv(env: NodeJS.ProcessEnv): InitialAdminRequest | null {
  const rawPassword = env[INITIAL_ADMIN_ENV.password] ?? '';
  if (!rawPassword) return null;

  const input = validateInitialAdmin(
    {
      username: env[INITIAL_ADMIN_ENV.username],
      firstName: env[INITIAL_ADMIN_ENV.firstName],
      lastName: env[INITIAL_ADMIN_ENV.lastName],
      email: env[INITIAL_ADMIN_ENV.email],
    },
    INITIAL_ADMIN_ENV,
  );
  return { input, password: validatePassword(rawPassword, INITIAL_ADMIN_ENV.password) };
}
