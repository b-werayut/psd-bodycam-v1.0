import { PASSWORD_MIN } from '@/features/auth/passwordRules';
import type { TranslationKey } from '@/i18n/locales/th';
import type { CreateUserPayload, UpdateUserPayload, UserRow } from './users.api';

export const USERNAME_MAX = 50;
const ENTRA_USERNAME_MIN = 3;
export const NAME_MAX = 200;
export const PHONE_MAX = 30;
export const PASSWORD_MAX = 200;
export const EMPLOYEE_REF_MAX = 64;
export const EMPLOYEE_CODE_MAX = 32;
export const TEAM_LEADER_ROLE = 'TEAM_LEADER';
export const SUPER_ADMIN_ROLE = 'SUPER_ADMIN';
const EMAIL_MAX = 200;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type UserFormValues = {
  username: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  password: string;
  roleCode: string;
  employeeRef: string;
  employeeCode: string;
  azureObjectId?: string;
};

export type UserFormErrors = Partial<Record<keyof UserFormValues, TranslationKey>>;

export function emptyUserForm(): UserFormValues {
  return { username: '', firstName: '', lastName: '', email: '', phone: '', password: '', roleCode: '', employeeRef: '', employeeCode: '' };
}

export function userFormFrom(user: UserRow): UserFormValues {
  return {
    username: user.username,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email ?? '',
    phone: user.phone ?? '',
    password: '',
    roleCode: user.roleCode,
    employeeRef: user.bookingEmployeeRef ?? '',
    employeeCode: user.employeeCode ?? '',
  };
}

export type EntraPrefillSource = {
  upn: string;
  displayName: string | null;
  givenName?: string | null | undefined;
  surname?: string | null | undefined;
  mobilePhone?: string | null;
  businessPhones?: string[] | undefined;
  employeeId?: string | null | undefined;
  mail: string | null;
  oid?: string | null;
};

export function userFormFromEntra(source: EntraPrefillSource): UserFormValues {
  const upn = source.upn.trim();
  const at = upn.indexOf('@');
  const localPart = at >= 0 ? upn.slice(0, at) : upn;
  const username = localPart
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, USERNAME_MAX);
  const email =
    [upn, source.mail?.trim() ?? ''].find(
      (value) => value.length <= EMAIL_MAX && EMAIL_RE.test(value),
    ) ?? '';
  const oid = source.oid?.trim();
  const [fallbackFirstName = '', ...rest] = (source.displayName?.trim() || localPart).split(/\s+/);
  const givenName = source.givenName?.trim();
  const surname = source.surname?.trim();
  const structured = Boolean(givenName || surname);
  return {
    ...emptyUserForm(),
    username: username.length >= ENTRA_USERNAME_MIN ? username : '',
    firstName: (structured ? givenName || localPart : fallbackFirstName).slice(0, NAME_MAX),
    lastName: (structured ? surname || '' : rest.join(' ')).slice(0, NAME_MAX),
    email,
    employeeCode: source.employeeId?.trim() ?? '',
    phone: [source.mobilePhone, ...(source.businessPhones ?? [])]
      .map((value) => value?.trim() ?? '')
      .find((value) => value.length > 0 && value.length <= PHONE_MAX) ?? '',
    ...(oid ? { azureObjectId: oid } : {}),
  };
}

export function hasUsablePhone(phone: string | null): boolean {
  return /\d/.test(phone ?? '');
}

export function passwordApplies(values: Pick<UserFormValues, 'roleCode'>): boolean {
  return values.roleCode === SUPER_ADMIN_ROLE;
}

export function employeeRefApplies(
  values: Pick<UserFormValues, 'roleCode'>,
  original: Pick<UserFormValues, 'roleCode' | 'employeeRef'>,
): boolean {
  if (values.roleCode === TEAM_LEADER_ROLE) return true;
  return values.roleCode === original.roleCode && original.employeeRef.trim() !== '';
}

export function validateUserForm(
  values: UserFormValues,
  options: { requirePassword?: boolean; requireEmployeeCode?: boolean; requirePhone?: boolean; originalEmployeeRef?: string } = {},
): UserFormErrors {
  const errors: UserFormErrors = {};
  const username = values.username.trim();
  if (!username) errors.username = 'users.form.errorUsernameRequired';
  else if (username.length > USERNAME_MAX) errors.username = 'users.form.errorUsernameLong';

  if (!values.firstName.trim()) errors.firstName = 'users.form.errorFirstNameRequired';
  else if (values.firstName.trim().length > NAME_MAX) errors.firstName = 'users.form.errorNameLong';
  if (values.lastName.trim().length > NAME_MAX) errors.lastName = 'users.form.errorNameLong';
  if (values.phone.trim().length > PHONE_MAX) errors.phone = 'users.form.errorPhoneLong';
  else if (options.requirePhone && values.roleCode === TEAM_LEADER_ROLE && !hasUsablePhone(values.phone)) {
    errors.phone = 'users.form.errorPhoneRequired';
  }
  const employeeRef = values.employeeRef.trim();
  if (values.roleCode === TEAM_LEADER_ROLE) {
    if (employeeRef.length > EMPLOYEE_REF_MAX) errors.employeeRef = 'users.form.errorEmployeeRefLong';
  } else if (options.originalEmployeeRef && employeeRef && employeeRef !== options.originalEmployeeRef.trim()) {
    errors.employeeRef = 'users.form.errorEmployeeRefRole';
  }
  const employeeCode = values.employeeCode.trim();
  if (!employeeCode && options.requireEmployeeCode) errors.employeeCode = 'users.form.errorEmployeeCodeRequired';
  else if (employeeCode.length > EMPLOYEE_CODE_MAX) errors.employeeCode = 'users.form.errorEmployeeCodeLong';

  if (!values.roleCode) errors.roleCode = 'users.form.errorRoleRequired';

  const email = values.email.trim();
  if (email && !EMAIL_RE.test(email)) errors.email = 'users.form.errorEmail';

  if (!passwordApplies(values)) return errors;
  if (!values.password) {
    if (options.requirePassword) errors.password = 'users.form.errorPasswordRequired';
  } else if (values.password.length < PASSWORD_MIN) {
    errors.password = 'users.form.errorPasswordShort';
  }
  return errors;
}

export function toCreatePayload(values: UserFormValues): CreateUserPayload {
  const email = values.email.trim();
  const phone = values.phone.trim();
  const employeeRef = values.employeeRef.trim();
  const employeeCode = values.employeeCode.trim();
  return {
    username: values.username.trim().toLowerCase(),
    firstName: values.firstName.trim(),
    lastName: values.lastName.trim(),
    roleCode: values.roleCode,
    ...(email ? { email } : {}),
    ...(phone ? { phone } : {}),
    ...(values.password && passwordApplies(values) ? { password: values.password } : {}),
    ...(values.azureObjectId ? { azureObjectId: values.azureObjectId } : {}),
    ...(employeeRef && values.roleCode === TEAM_LEADER_ROLE ? { bookingEmployeeRef: employeeRef } : {}),
    employeeCode,
  };
}

export function toUpdatePayload(
  values: UserFormValues,
  original: UserFormValues,
): UpdateUserPayload {
  const payload: UpdateUserPayload = {};
  const username = values.username.trim().toLowerCase();
  if (username !== original.username.trim().toLowerCase()) payload.username = username;
  if (values.firstName.trim() !== original.firstName.trim()) payload.firstName = values.firstName.trim();
  if (values.lastName.trim() !== original.lastName.trim()) payload.lastName = values.lastName.trim();
  if (values.roleCode !== original.roleCode) payload.roleCode = values.roleCode;
  if (values.password && passwordApplies(values)) payload.password = values.password;
  if (values.email.trim() !== original.email.trim()) payload.email = values.email.trim() || null;
  if (values.phone.trim() !== original.phone.trim()) payload.phone = values.phone.trim() || null;
  const employeeRef = values.employeeRef.trim();
  if (employeeRef !== original.employeeRef.trim() && employeeRefApplies(values, original)) {
    payload.bookingEmployeeRef = employeeRef || null;
  }
  if (values.employeeCode.trim() !== original.employeeCode.trim()) {
    payload.employeeCode = values.employeeCode.trim() || null;
  }
  return payload;
}
