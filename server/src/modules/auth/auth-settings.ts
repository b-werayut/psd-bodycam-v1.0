import type { LockoutPolicy } from './lockout';

export const AUTH_SETTINGS = Symbol('AUTH_SETTINGS');

export interface AuthSettings {
  getLockoutPolicy(): Promise<LockoutPolicy>;
}
