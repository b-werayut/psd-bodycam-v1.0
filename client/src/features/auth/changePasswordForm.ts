import type { TranslationKey } from '@/i18n/locales/th';
import { PASSWORD_MIN } from './passwordRules';

export type ChangePasswordValues = { currentPassword: string; newPassword: string; confirmPassword: string };

export function validateChangePassword(
  values: ChangePasswordValues,
): Partial<Record<keyof ChangePasswordValues, TranslationKey>> {
  const errors: Partial<Record<keyof ChangePasswordValues, TranslationKey>> = {};
  if (!values.currentPassword) errors.currentPassword = 'auth.setup.required';
  if (!values.newPassword) errors.newPassword = 'auth.setup.required';
  else if (values.newPassword.length < PASSWORD_MIN) errors.newPassword = 'auth.change.lengthRequired';
  else if (values.currentPassword && values.newPassword === values.currentPassword)
    errors.newPassword = 'auth.change.sameAsCurrent';
  if (!values.confirmPassword) errors.confirmPassword = 'auth.setup.required';
  else if (values.confirmPassword !== values.newPassword) errors.confirmPassword = 'auth.setup.mismatch';
  return errors;
}
