import type { TransactionSql } from 'postgres';
import { describe, expect, it } from 'vitest';
import {
  InitialAdminInputError,
  describeRefusal,
  insertInitialAdmin,
  parseInitialAdminArgs,
  passwordFromStdin,
} from './initial-admin';

describe('parseInitialAdminArgs', () => {
  it('trims and lower-cases the username and keeps the names as typed', () => {
    expect(
      parseInitialAdminArgs([
        '--username',
        '  Ops.Admin ',
        '--first-name',
        ' ผู้ดูแลระบบ ',
        '--last-name',
        'ทีมพัฒนา',
        '--email',
        'ops@example.com',
      ]),
    ).toEqual({ username: 'ops.admin', firstName: 'ผู้ดูแลระบบ', lastName: 'ทีมพัฒนา', email: 'ops@example.com' });
  });

  it('defaults the last name to empty and the email to null', () => {
    expect(parseInitialAdminArgs(['--username', 'admin', '--first-name', 'Admin'])).toEqual({
      username: 'admin',
      firstName: 'Admin',
      lastName: '',
      email: null,
    });
  });

  it.each([
    [['--first-name', 'Admin']],
    [['--username', 'ab', '--first-name', 'Admin']],
    [['--username', 'has space', '--first-name', 'Admin']],
    [['--username', 'a'.repeat(51), '--first-name', 'Admin']],
  ])('rejects a missing or invalid username %#', (argv) => {
    expect(() => parseInitialAdminArgs(argv)).toThrow(InitialAdminInputError);
  });

  it('requires a first name', () => {
    expect(() => parseInitialAdminArgs(['--username', 'admin', '--first-name', '   '])).toThrow(/--first-name/);
    expect(() => parseInitialAdminArgs(['--username', 'admin'])).toThrow(/--first-name/);
  });

  it('rejects an invalid email', () => {
    expect(() =>
      parseInitialAdminArgs(['--username', 'admin', '--first-name', 'Admin', '--email', 'not-an-email']),
    ).toThrow(/--email/);
  });

  it('rejects unknown options and positionals, so a password is never taken from arguments', () => {
    expect(() =>
      parseInitialAdminArgs(['--username', 'admin', '--first-name', 'Admin', '--password', 'Secret-12345']),
    ).toThrow(InitialAdminInputError);
    expect(() => parseInitialAdminArgs(['--username', 'admin', '--first-name', 'Admin', 'extra'])).toThrow(
      InitialAdminInputError,
    );
  });
});

describe('passwordFromStdin', () => {
  it('drops one trailing LF or CRLF and keeps everything else', () => {
    expect(passwordFromStdin('Secret 12345\n')).toBe('Secret 12345');
    expect(passwordFromStdin('Secret 12345\r\n')).toBe('Secret 12345');
    expect(passwordFromStdin(' Secret-12345 ')).toBe(' Secret-12345 ');
  });

  it('enforces the 10-200 character rule of the users page', () => {
    expect(() => passwordFromStdin('short-pw\n')).toThrow(InitialAdminInputError);
    expect(() => passwordFromStdin('x'.repeat(201))).toThrow(InitialAdminInputError);
    expect(passwordFromStdin('x'.repeat(10))).toHaveLength(10);
    expect(passwordFromStdin('x'.repeat(200))).toHaveLength(200);
  });
});

describe('describeRefusal', () => {
  const input = { username: 'admin', firstName: 'Admin', lastName: '', email: 'ops@example.com' };

  it('names what blocked the creation', () => {
    expect(describeRefusal('SUPER_ADMIN_EXISTS', input)).toMatch(/SUPER_ADMIN account already exists/);
    expect(describeRefusal('USERNAME_TAKEN', input)).toMatch(/'admin'/);
    expect(describeRefusal('EMAIL_TAKEN', input)).toMatch(/'ops@example.com'/);
  });
});

it.each(['--first-name', '--last-name'])('rejects names longer than 200 characters in %s', (option) => {
  const names = option === '--first-name'
    ? ['--first-name', 'x'.repeat(201)]
    : ['--first-name', 'Admin', '--last-name', 'x'.repeat(201)];
  expect(() => parseInitialAdminArgs(['--username', 'admin', ...names])).toThrow(new RegExp(option));
});

describe('insertInitialAdmin', () => {
  it('refuses to run before the migrations have created the SUPER_ADMIN role', async () => {
    const queries: string[] = [];
    const tx = ((strings: TemplateStringsArray) => {
      queries.push(strings.join('?').replace(/\s+/g, ' ').trim());
      return Promise.resolve([]);
    }) as unknown as TransactionSql;
    const input = { username: 'admin', firstName: 'Admin', lastName: '', email: null };

    await expect(insertInitialAdmin(tx, input, 'password-hash')).rejects.toThrow(
      'role SUPER_ADMIN not found - apply the migrations first',
    );
    expect(queries).toEqual(['select pg_advisory_xact_lock(?)', 'select "Id" from "Roles" where "Code" = ?']);
  });
});
