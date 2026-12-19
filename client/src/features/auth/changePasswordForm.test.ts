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

  it.each(['123456789', '1234567890'])('rejects a new password of 10 or fewer characters: %s', (password) => {
    expect(
      validateChangePassword({ currentPassword: 'old-password-1', newPassword: password, confirmPassword: password }),
    ).toEqual({ newPassword: 'auth.change.lengthRequired' });
  });

  it('accepts a matching password of exactly 11 characters', () => {
    expect(validateChangePassword({
      currentPassword: 'old-password-1', newPassword: '12345678901', confirmPassword: '12345678901',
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
