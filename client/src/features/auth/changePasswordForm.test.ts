import { describe, expect, it } from 'vitest';

import { validateChangePassword } from './changePasswordForm';

describe('validateChangePassword', () => {
  it('requires every field', () => {
    expect(validateChangePassword({ currentPassword: '', newPassword: '', confirmPassword: '' })).toEqual({
      currentPassword: 'auth.setup.required',
      newPassword: 'auth.setup.required',
      confirmPassword: 'auth.setup.required',
    });
  });

  it('rejects a new password shorter than 10 characters', () => {
    expect(
      validateChangePassword({ currentPassword: 'old-password-1', newPassword: '123456789', confirmPassword: '123456789' }),
    ).toEqual({ newPassword: 'auth.change.lengthRequired' });
  });

  it('accepts a matching password of exactly 10 characters, the same minimum as the server', () => {
    expect(validateChangePassword({
      currentPassword: 'old-password-1', newPassword: '1234567890', confirmPassword: '1234567890',
    })).toEqual({});
  });

  it('rejects a new password equal to the current one', () => {
    expect(
      validateChangePassword({ currentPassword: 'Same-Password-1', newPassword: 'Same-Password-1', confirmPassword: 'Same-Password-1' }),
    ).toEqual({ newPassword: 'auth.change.sameAsCurrent' });
  });

  it('rejects a confirmation that differs', () => {
    expect(
      validateChangePassword({ currentPassword: 'old-password-1', newPassword: 'New-Password-1', confirmPassword: 'New-Password-2' }),
    ).toEqual({ confirmPassword: 'auth.setup.mismatch' });
  });

  it('does not trim any value', () => {
    expect(
      validateChangePassword({ currentPassword: 'old-password-1', newPassword: '  abcdefgh  ', confirmPassword: '  abcdefgh  ' }),
    ).toEqual({});
  });
});
