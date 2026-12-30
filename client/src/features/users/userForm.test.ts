import { describe, expect, it } from 'vitest';

import {
  emptyUserForm,
  hasUsablePhone,
  passwordApplies,
  toCreatePayload,
  toUpdatePayload,
  userFormFrom,
  userFormFromEntra,
  validateUserForm,
} from './userForm';
import type { UserRow } from './users.api';

const valid = {
  ...emptyUserForm(),
  username: 'somchai',
  firstName: 'สมชาย', lastName: 'ใจดี',
  roleCode: 'OPERATOR',
  employeeCode: 'EMP-1',
};

describe('validateUserForm', () => {
  it('accepts a complete form', () => {
    expect(validateUserForm(valid)).toEqual({});
  });

  it('requires a username of at most 50 characters', () => {
    expect(validateUserForm({ ...valid, username: '  ' }).username).toBe(
      'users.form.errorUsernameRequired',
    );
    expect(validateUserForm({ ...valid, username: 'a'.repeat(51) }).username).toBe(
      'users.form.errorUsernameLong',
    );
    expect(validateUserForm({ ...valid, username: 'a'.repeat(50) }).username).toBeUndefined();
  });

  it('requires a full name and a role', () => {
    const errors = validateUserForm({ ...valid, firstName: '', lastName: '', roleCode: '' });
    expect(errors.firstName).toBe('users.form.errorFirstNameRequired');
    expect(errors.roleCode).toBe('users.form.errorRoleRequired');
  });

  it('accepts every role with no extra field (single-department system)', () => {
    for (const roleCode of ['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'VIEWER', 'TEAM_LEADER']) {
      expect(validateUserForm({ ...valid, roleCode })).toEqual({});
    }
  });

  it('checks email format only when given', () => {
    expect(validateUserForm({ ...valid, email: '' }).email).toBeUndefined();
    expect(validateUserForm({ ...valid, email: 'nope' }).email).toBe('users.form.errorEmail');
    expect(validateUserForm({ ...valid, email: 'a@b.co' }).email).toBeUndefined();
  });

  it('requires a password only when asked and always enforces the minimum length', () => {
    const valid = { ...emptyUserForm(), username: 'root2', firstName: 'Root', lastName: '', roleCode: 'SUPER_ADMIN' };
    expect(validateUserForm(valid).password).toBeUndefined();
    expect(validateUserForm(valid, { requirePassword: true }).password).toBe(
      'users.form.errorPasswordRequired',
    );
    expect(validateUserForm({ ...valid, password: 'a'.repeat(9) }).password).toBe(
      'users.form.errorPasswordShort',
    );
    expect(
      validateUserForm({ ...valid, password: 'a'.repeat(9) }, { requirePassword: true }).password,
    ).toBe('users.form.errorPasswordShort');
    expect(
      validateUserForm({ ...valid, password: 'a'.repeat(10) }, { requirePassword: true }),
    ).toEqual({});
  });
});

describe('toCreatePayload', () => {
  it('trims an optional phone and sends changes or null when clearing it', () => {
    const values = { ...valid, phone: ' +66 81 234 5678 ' };
    expect(toCreatePayload(values)).toMatchObject({ phone: '+66 81 234 5678' });
    expect(toUpdatePayload({ ...values, phone: '' }, values)).toEqual({ phone: null });
  });
  it('trims and lowercases the username and omits an empty password', () => {
    const payload = toCreatePayload({ ...valid, username: '  SomChai ', password: '', email: ' ' });
    expect(payload).toEqual({
      username: 'somchai',
      firstName: 'สมชาย', lastName: 'ใจดี',
      roleCode: 'OPERATOR',
      employeeCode: 'EMP-1',
    });
  });

  it('keeps a given SUPER_ADMIN password and email', () => {
    const payload = toCreatePayload({ ...valid, roleCode: 'SUPER_ADMIN', password: 'secret-pass', email: 'a@b.co' });
    expect(payload.password).toBe('secret-pass');
    expect(payload.email).toBe('a@b.co');
  });

  it('sends azureObjectId only when the form has one', () => {
    expect('azureObjectId' in toCreatePayload(valid)).toBe(false);
    expect(toCreatePayload({ ...valid, azureObjectId: 'oid-1' }).azureObjectId).toBe('oid-1');
  });
});

describe('userFormFromEntra', () => {
  const source = { upn: 'Somchai.J@psd.co.th', displayName: 'สมชาย ใจดี', mail: null, oid: 'oid-1' };

  it('prefills the phone from mobilePhone, then a business phone', () => {
    expect(userFormFromEntra({ ...source, mobilePhone: ' 0812345678 ', businessPhones: ['029999999'] }).phone).toBe('0812345678');
    expect(userFormFromEntra({ ...source, mobilePhone: null, businessPhones: [' ', '029999999'] }).phone).toBe('029999999');
  });

  it('uses structured Entra names before the display name', () => {
    expect(userFormFromEntra({ ...source, givenName: ' Mary Jane ', surname: ' Watson ' })).toMatchObject({
      firstName: 'Mary Jane', lastName: 'Watson',
    });
  });

  it('splits an unstructured name once and supports a missing surname', () => {
    expect(userFormFromEntra({ ...source, displayName: '  Mary   van der Berg  ' })).toMatchObject({
      firstName: 'Mary', lastName: 'van der Berg',
    });
    expect(userFormFromEntra({ ...source, displayName: 'ผู้ดูแลระบบ' })).toMatchObject({
      firstName: 'ผู้ดูแลระบบ', lastName: '',
    });
  });

  it('prefills username from the UPN local part, the name, the UPN as email and the oid', () => {
    expect(userFormFromEntra(source)).toEqual({
      ...emptyUserForm(),
      username: 'somchai.j',
      firstName: 'สมชาย', lastName: 'ใจดี',
      email: 'Somchai.J@psd.co.th',
      azureObjectId: 'oid-1',
    });
  });

  it('never guesses a role or sets a password', () => {
    const values = userFormFromEntra(source);
    expect(values.roleCode).toBe('');
    expect(values.password).toBe('');
  });

  it('drops characters the server rejects and leaves a too-short username empty', () => {
    expect(userFormFromEntra({ ...source, upn: 'som chai+x@psd.co.th' }).username).toBe('somchaix');
    expect(userFormFromEntra({ ...source, upn: 'ก@psd.co.th' }).username).toBe('');
    expect(userFormFromEntra({ ...source, upn: 'ab@psd.co.th' }).username).toBe('');
  });

  it('falls back to the UPN local part when Entra has no display name', () => {
    expect(userFormFromEntra({ ...source, displayName: null }).firstName).toBe('Somchai.J');
  });

  it('uses mail when the UPN is not an email address', () => {
    const values = userFormFromEntra({ ...source, upn: 'somchai', mail: 'somchai@psd.co.th' });
    expect(values.email).toBe('somchai@psd.co.th');
  });

  it('has no azureObjectId without an oid', () => {
    expect('azureObjectId' in userFormFromEntra({ ...source, oid: undefined })).toBe(false);
  });

  it('produces a form that passes validation once a role is picked', () => {
    expect(validateUserForm({ ...userFormFromEntra(source), roleCode: 'OPERATOR' })).toEqual({});
  });
});

describe('toUpdatePayload', () => {
  it('normalizes changed usernames and omits case-only changes', () => {
    expect(toUpdatePayload({ ...valid, username: ' New.Name ' }, valid)).toEqual({ username: 'new.name' });
    expect(toUpdatePayload({ ...valid, username: ' SOMCHAI ' }, valid)).toEqual({});
  });
  it('sends only changed fields and clears optional ones with null', () => {
    const original = { ...valid, email: 'a@b.co' };
    expect(toUpdatePayload({ ...original, firstName: 'ใหม่', lastName: '', email: '' }, original)).toEqual({
      firstName: 'ใหม่', lastName: '',
      email: null,
    });
    expect(toUpdatePayload(original, original)).toEqual({});
    const root = { ...original, roleCode: 'SUPER_ADMIN' };
    expect(toUpdatePayload({ ...root, password: 'new-password' }, root)).toEqual({
      password: 'new-password',
    });
    expect(toUpdatePayload({ ...original, roleCode: 'VIEWER' }, original)).toEqual({
      roleCode: 'VIEWER',
    });
  });
});

describe('employee ref', () => {
  it('is empty on a new form and filled from the user row', () => {
    expect(emptyUserForm().employeeRef).toBe('');
    const user = {
      id: '9', username: 'lead', firstName: 'หัวหน้า', lastName: '', email: null, phone: null,
      roleId: '5', roleCode: 'TEAM_LEADER', roleName: 'หัวหน้าทีม', status: 1, lastLoginAt: null,
      azureLinked: false, ssoEnabled: true, bookingEmployeeRef: 'EMP-7', employeeCode: null, mobileAccess: null, passwordSetup: null, hasPassword: false, availableActions: [],
    } satisfies UserRow;
    expect(userFormFrom(user).employeeRef).toBe('EMP-7');
    expect(userFormFrom({ ...user, bookingEmployeeRef: null }).employeeRef).toBe('');
  });

  it('toCreatePayload sends a trimmed bookingEmployeeRef only when given', () => {
    expect(toCreatePayload({ ...valid, roleCode: 'TEAM_LEADER', employeeRef: '  EMP-1 ' }).bookingEmployeeRef).toBe('EMP-1');
    expect(toCreatePayload({ ...valid, employeeRef: '   ' })).not.toHaveProperty('bookingEmployeeRef');
  });

  it('toUpdatePayload sends the changed ref and null when cleared', () => {
    const original = { ...valid, roleCode: 'TEAM_LEADER', employeeRef: 'EMP-1' };
    expect(toUpdatePayload({ ...original, employeeRef: ' EMP-2 ' }, original)).toEqual({ bookingEmployeeRef: 'EMP-2' });
    expect(toUpdatePayload({ ...original, employeeRef: '' }, original)).toEqual({ bookingEmployeeRef: null });
    expect(toUpdatePayload({ ...original, employeeRef: 'EMP-1 ' }, original)).toEqual({});
  });

  it('never sends a ref typed for a team leader once another role is chosen', () => {
    expect(toCreatePayload({ ...valid, roleCode: 'OPERATOR', employeeRef: 'EMP-1' })).not.toHaveProperty('bookingEmployeeRef');
    const original = { ...valid, roleCode: 'OPERATOR', employeeRef: '' };
    expect(toUpdatePayload({ ...original, employeeRef: 'EMP-1' }, original)).toEqual({});
  });

  it.each([
    { from: 'TEAM_LEADER', to: 'OPERATOR' },
    { from: 'OPERATOR', to: 'VIEWER' },
  ])('sends only the role when it changes from $from to $to, whatever the ref field holds', ({ from, to }) => {
    const original = { ...valid, roleCode: from, employeeRef: 'EMP-1' };
    for (const employeeRef of ['EMP-1', 'EMP-2', '']) {
      expect(toUpdatePayload({ ...original, roleCode: to, employeeRef }, original)).toEqual({ roleCode: to });
    }
  });

  it('sends the ref together with a move to team leader', () => {
    const original = { ...valid, roleCode: 'OPERATOR', employeeRef: '' };
    expect(toUpdatePayload({ ...original, roleCode: 'TEAM_LEADER', employeeRef: 'EMP-1' }, original)).toEqual({
      roleCode: 'TEAM_LEADER', bookingEmployeeRef: 'EMP-1',
    });
  });

  it('lets a ref left on another role be cleared but not replaced', () => {
    const original = { ...valid, roleCode: 'OPERATOR', employeeRef: 'EMP-1' };
    expect(toUpdatePayload({ ...original, employeeRef: ' ' }, original)).toEqual({ bookingEmployeeRef: null });
    expect(validateUserForm({ ...original, employeeRef: 'EMP-2' }, { originalEmployeeRef: 'EMP-1' }).employeeRef).toBe('users.form.errorEmployeeRefRole');
    expect(validateUserForm(original, { originalEmployeeRef: 'EMP-1' }).employeeRef).toBeUndefined();
    expect(validateUserForm({ ...original, employeeRef: '' }, { originalEmployeeRef: 'EMP-1' }).employeeRef).toBeUndefined();
  });

  it('rejects a ref longer than 64 characters', () => {
    const leader = { ...valid, roleCode: 'TEAM_LEADER' };
    expect(validateUserForm({ ...leader, employeeRef: 'x'.repeat(65) }).employeeRef).toBe('users.form.errorEmployeeRefLong');
    expect(validateUserForm({ ...leader, employeeRef: 'x'.repeat(64) }).employeeRef).toBeUndefined();
  });
});

describe('validateUserForm length limits', () => {
  it('rejects names and phone numbers longer than the limits', () => {
    const errors = validateUserForm({
      ...valid,
      firstName: 'ก'.repeat(201),
      lastName: 'ข'.repeat(201),
      phone: '0'.repeat(31),
    });
    expect(errors).toMatchObject({
      firstName: 'users.form.errorNameLong',
      lastName: 'users.form.errorNameLong',
      phone: 'users.form.errorPhoneLong',
    });
  });
});

describe('userFormFromEntra with half a structured name', () => {
  const source = { upn: 'somchai.j@psd.co.th', displayName: 'สมชาย ใจดี', mail: null };

  it('falls back to the UPN local part when only a surname is given', () => {
    expect(userFormFromEntra({ ...source, givenName: ' ', surname: 'Watson' })).toMatchObject({
      firstName: 'somchai.j',
      lastName: 'Watson',
    });
  });

  it('leaves the last name empty when only a given name is given', () => {
    expect(userFormFromEntra({ ...source, givenName: 'Mary', surname: null })).toMatchObject({
      firstName: 'Mary',
      lastName: '',
    });
  });
});

describe('employee code and team leader passwords', () => {
  it('fills the employee code from the row and sends it trimmed', () => {
    const user = {
      id: '9', username: 'lead', firstName: 'หัวหน้า', lastName: '', email: null, phone: null,
      roleId: '5', roleCode: 'TEAM_LEADER', roleName: 'หัวหน้าทีม', status: 1, lastLoginAt: null,
      azureLinked: false, ssoEnabled: true, bookingEmployeeRef: null, employeeCode: 'EMP-0002', mobileAccess: null, passwordSetup: null, hasPassword: false, availableActions: [],
    } satisfies UserRow;
    expect(emptyUserForm().employeeCode).toBe('');
    expect(userFormFrom(user).employeeCode).toBe('EMP-0002');
    expect(toCreatePayload({ ...valid, employeeCode: ' EMP-1 ' }).employeeCode).toBe('EMP-1');
    const original = { ...valid, employeeCode: 'EMP-1' };
    expect(toUpdatePayload({ ...original, employeeCode: '' }, original)).toEqual({ employeeCode: null });
    expect(toUpdatePayload({ ...original, employeeCode: 'EMP-2' }, original)).toEqual({ employeeCode: 'EMP-2' });
  });

  it('rejects an employee code longer than 32 characters', () => {
    expect(validateUserForm({ ...valid, employeeCode: 'x'.repeat(33) }).employeeCode).toBe('users.form.errorEmployeeCodeLong');
    expect(validateUserForm({ ...valid, employeeCode: 'x'.repeat(32) }).employeeCode).toBeUndefined();
  });

  it('requires employee codes for creation and permits legacy accounts to be edited', () => {
    for (const roleCode of ['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'VIEWER', 'TEAM_LEADER']) {
      const values = { ...valid, roleCode, employeeCode: '   ' };
      expect(validateUserForm(values, { requireEmployeeCode: true }).employeeCode).toBe('users.form.errorEmployeeCodeRequired');
      expect(validateUserForm(values).employeeCode).toBeUndefined();
    }
  });

  it('never asks for or sends a password for a team leader', () => {
    const leader = { ...valid, roleCode: 'TEAM_LEADER', password: 'short' };
    expect(validateUserForm({ ...leader, password: '' }, { requirePassword: true })).toEqual({});
    expect(validateUserForm(leader)).toEqual({});
    expect(toCreatePayload(leader)).not.toHaveProperty('password');
    expect(toUpdatePayload(leader, { ...valid, password: '' })).toEqual({ roleCode: 'TEAM_LEADER' });
  });
});

describe('phone of a team leader', () => {
  const leader = { ...valid, roleCode: 'TEAM_LEADER' };

  it.each(['', '   ', '-', 'ไม่มี'])('is required to verify the owner in the app: "%s"', (phone) => {
    expect(validateUserForm({ ...leader, phone }, { requirePhone: true }).phone).toBe('users.form.errorPhoneRequired');
    expect(hasUsablePhone(phone)).toBe(false);
  });

  it('accepts any written form of a number and still limits its length', () => {
    expect(validateUserForm({ ...leader, phone: '081-234-5678' }, { requirePhone: true })).toEqual({});
    expect(validateUserForm({ ...leader, phone: '0'.repeat(31) }, { requirePhone: true }).phone).toBe('users.form.errorPhoneLong');
    expect(hasUsablePhone('081-234-5678')).toBe(true);
    expect(hasUsablePhone(null)).toBe(false);
  });

  it('stays optional for web roles and for a leader account that is not being changed', () => {
    for (const roleCode of ['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'VIEWER']) {
      expect(validateUserForm({ ...valid, roleCode, phone: '' }, { requirePhone: true }).phone).toBeUndefined();
    }
    expect(validateUserForm({ ...leader, phone: '' }).phone).toBeUndefined();
  });
});

describe('web accounts set their own password', () => {
  it('offers a password only for SUPER_ADMIN accounts', () => {
    expect(passwordApplies({ roleCode: 'SUPER_ADMIN' })).toBe(true);
    for (const roleCode of ['ADMIN', 'OPERATOR', 'VIEWER', 'TEAM_LEADER', '']) {
      expect(passwordApplies({ roleCode })).toBe(false);
    }
  });

  it('never asks for or sends a password for a web role', () => {
    const operator = { ...valid, roleCode: 'OPERATOR', password: 'typed-before' };
    expect(validateUserForm({ ...operator, password: '' }, { requirePassword: true })).toEqual({});
    expect(toCreatePayload(operator)).not.toHaveProperty('password');
    expect(toUpdatePayload(operator, { ...operator, password: '' })).toEqual({});
  });
});
