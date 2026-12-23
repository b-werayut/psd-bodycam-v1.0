import { Logger } from '@nestjs/common';
import postgres from 'postgres';
import { hashPassword } from '../common/auth/password';
import { describeRefusal, insertInitialAdmin, type InitialAdminResult } from './initial-admin';
import { INITIAL_ADMIN_ENV, readInitialAdminEnv, type InitialAdminRequest } from './initial-admin-env';
import { errorMessage } from '../common/errors/describe-error';

const CONTEXT = 'InitialAdmin';
const CONNECT_TIMEOUT_SECONDS = 10;

export type InitialAdminBootOutcome = { request: InitialAdminRequest; result: InitialAdminResult } | null;

export async function createInitialAdminFromEnv(env: NodeJS.ProcessEnv = process.env): Promise<InitialAdminBootOutcome> {
  let request: InitialAdminRequest | null;
  try {
    request = readInitialAdminEnv(env);
  } finally {
    delete env[INITIAL_ADMIN_ENV.password];
  }
  if (!request) return null;

  const url = (env.DATABASE_URL ?? '').trim();
  if (!url) throw new Error('DATABASE_URL is not set');

  const passwordHash = await hashPassword(request.password);
  const sql = postgres(url, { max: 1, connect_timeout: CONNECT_TIMEOUT_SECONDS, onnotice: () => undefined });
  try {
    const result = await sql.begin((tx) => insertInitialAdmin(tx, request.input, passwordHash));
    return { request, result };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

export function describeInitialAdminOutcome(outcome: NonNullable<InitialAdminBootOutcome>): {
  level: 'log' | 'warn';
  message: string;
} {
  const { request, result } = outcome;
  const remove = `Remove ${INITIAL_ADMIN_ENV.password} from the environment`;
  if (result.created) {
    return {
      level: 'log',
      message: `Created SUPER_ADMIN '${request.input.username}' (user id ${result.userId}) from ${INITIAL_ADMIN_ENV.password}. ${remove} now`,
    };
  }
  return { level: 'warn', message: `${describeRefusal(result.reason, request.input)}. ${remove}` };
}

export async function createInitialAdminFromEnvOrExit(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  let outcome: InitialAdminBootOutcome;
  try {
    outcome = await createInitialAdminFromEnv(env);
  } catch (error) {
    Logger.error(
      `Not starting the process because the first SUPER_ADMIN cannot be created from ${INITIAL_ADMIN_ENV.password}: ${errorMessage(error)}`,
      CONTEXT,
    );
    process.exit(1);
  }
  if (!outcome) return;

  const { level, message } = describeInitialAdminOutcome(outcome);
  if (level === 'warn') Logger.warn(message, CONTEXT);
  else Logger.log(message, CONTEXT);
}
