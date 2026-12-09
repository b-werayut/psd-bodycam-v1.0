import 'dotenv/config';
import postgres from 'postgres';
import { hashPassword } from '../common/auth/password';
import { redactUrl } from '../common/config/redact-url';
import {
  INITIAL_ADMIN_USAGE,
  InitialAdminInputError,
  describeRefusal,
  insertInitialAdmin,
  parseInitialAdminArgs,
  passwordFromStdin,
} from './initial-admin';

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) {
    throw new InitialAdminInputError('pipe the password into stdin because it is never read from arguments or a prompt');
  }
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

async function main(): Promise<number> {
  const input = parseInitialAdminArgs(process.argv.slice(2));
  const password = passwordFromStdin(await readStdin());

  const url = (process.env.DATABASE_URL ?? '').trim();
  if (!url) throw new Error('DATABASE_URL is not set');
  console.log(`database: ${redactUrl(url)}`);

  const passwordHash = await hashPassword(password);
  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    const result = await sql.begin((tx) => insertInitialAdmin(tx, input, passwordHash));
    if (!result.created) {
      console.error(describeRefusal(result.reason, input));
      return 1;
    }
    console.log(`created SUPER_ADMIN '${input.username}' (user id ${result.userId})`);
    return 0;
  } finally {
    await sql.end();
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    if (error instanceof InitialAdminInputError) console.error(INITIAL_ADMIN_USAGE);
    process.exitCode = 2;
  },
);
