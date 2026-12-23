import { parseArgs } from 'node:util';
import { isEmail } from 'class-validator';
import type { TransactionSql } from 'postgres';
import type { RoleCode } from '../common/auth/permission-catalog';
import { normalizeUsername } from '../common/auth/username';
import { errorMessage } from '../common/errors/describe-error';
import { firstRow } from '../common/validation/present';

export type InitialAdminInput = {
  username: string;
  firstName: string;
  lastName: string;
  email: string | null;
};

export type InitialAdminRefusal = 'SUPER_ADMIN_EXISTS' | 'USERNAME_TAKEN' | 'EMAIL_TAKEN';

export type InitialAdminResult =
  | { created: true; userId: bigint }
  | { created: false; reason: InitialAdminRefusal };

export class InitialAdminInputError extends Error {}

export const INITIAL_ADMIN_USAGE =
  'usage: create-admin --username <name> --first-name <text> [--last-name <text>] [--email <address>] < password-file';

type IdRow = { Id: string };

const SUPER_ADMIN: RoleCode = 'SUPER_ADMIN';
const USERNAME_PATTERN = /^[A-Za-z0-9._@-]{3,50}$/;
const NAME_MAX = 200;
const EMAIL_MAX = 200;
const PASSWORD_MIN = 10;
const PASSWORD_MAX = 200;
const INITIAL_ADMIN_LOCK_KEY = 728_401_992;

function readOptions(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      options: {
        username: { type: 'string' },
        'first-name': { type: 'string' },
        'last-name': { type: 'string' },
        email: { type: 'string' },
      },
      strict: true,
      allowPositionals: false,
    }).values;
  } catch (error) {
    throw new InitialAdminInputError(errorMessage(error));
  }
}

export type InitialAdminFields = Partial<Record<keyof InitialAdminInput, string>>;

export type InitialAdminFieldNames = Record<keyof InitialAdminInput, string>;

const CLI_FIELD_NAMES: InitialAdminFieldNames = {
  username: '--username',
  firstName: '--first-name',
  lastName: '--last-name',
  email: '--email',
};

export function validateInitialAdmin(fields: InitialAdminFields, names: InitialAdminFieldNames): InitialAdminInput {
  const username = (fields.username ?? '').trim();
  if (!USERNAME_PATTERN.test(username)) {
    throw new InitialAdminInputError(`${names.username} must be 3-50 characters of a-z, 0-9 and . _ @ -`);
  }

  const firstName = (fields.firstName ?? '').trim();
  if (!firstName || firstName.length > NAME_MAX) {
    throw new InitialAdminInputError(`${names.firstName} is required (at most ${NAME_MAX} characters)`);
  }

  const lastName = (fields.lastName ?? '').trim();
  if (lastName.length > NAME_MAX) {
    throw new InitialAdminInputError(`${names.lastName} must be at most ${NAME_MAX} characters`);
  }

  const email = (fields.email ?? '').trim();
  if (email && (email.length > EMAIL_MAX || !isEmail(email))) {
    throw new InitialAdminInputError(`${names.email} is not a valid email address`);
  }

  return { username: normalizeUsername(username), firstName, lastName, email: email || null };
}

export function parseInitialAdminArgs(argv: string[]): InitialAdminInput {
  const values = readOptions(argv);
  return validateInitialAdmin(
    {
      username: values.username,
      firstName: values['first-name'],
      lastName: values['last-name'],
      email: values.email,
    },
    CLI_FIELD_NAMES,
  );
}

export function validatePassword(raw: string, source: string): string {
  const password = raw.replace(/\r?\n$/, '');
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
    throw new InitialAdminInputError(`${source} must be ${PASSWORD_MIN}-${PASSWORD_MAX} characters`);
  }
  return password;
}

export function passwordFromStdin(raw: string): string {
  return validatePassword(raw, 'the password from stdin');
}

export function describeRefusal(reason: InitialAdminRefusal, input: InitialAdminInput): string {
  switch (reason) {
    case 'SUPER_ADMIN_EXISTS':
      return 'A SUPER_ADMIN account already exists, nothing created. Manage accounts on the users page';
    case 'USERNAME_TAKEN':
      return `Username '${input.username}' is already in use, nothing created`;
    case 'EMAIL_TAKEN':
      return `Email '${input.email}' is already in use, nothing created`;
  }
}

export async function insertInitialAdmin(
  tx: TransactionSql,
  input: InitialAdminInput,
  passwordHash: string,
): Promise<InitialAdminResult> {
  await tx`select pg_advisory_xact_lock(${INITIAL_ADMIN_LOCK_KEY})`;

  const [role] = await tx<IdRow[]>`select "Id" from "Roles" where "Code" = ${SUPER_ADMIN}`;
  if (!role) throw new Error(`Role ${SUPER_ADMIN} not found. Apply the migrations first`);

  const [admin] = await tx`
    select 1 from "Users" where "RoleId" = ${role.Id} and "IsDeleted" = false limit 1`;
  if (admin) return { created: false, reason: 'SUPER_ADMIN_EXISTS' };

  const [username] = await tx`
    select 1 from "Users" where lower("Username") = ${input.username} and "IsDeleted" = false`;
  if (username) return { created: false, reason: 'USERNAME_TAKEN' };

  if (input.email) {
    const [email] = await tx`
      select 1 from "Users" where lower("Email") = ${input.email.toLowerCase()} and "IsDeleted" = false`;
    if (email) return { created: false, reason: 'EMAIL_TAKEN' };
  }

  const row = firstRow(await tx<IdRow[]>`
    insert into "Users" ("Username", "FirstName", "LastName", "Email", "RoleId", "PasswordHash", "Status")
    values (${input.username}, ${input.firstName}, ${input.lastName}, ${input.email}, ${role.Id}, ${passwordHash}, 1)
    returning "Id"`);
  return { created: true, userId: BigInt(row.Id) };
}
