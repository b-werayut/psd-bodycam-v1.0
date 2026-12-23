import 'dotenv/config';
import postgres from 'postgres';
import { redactUrl } from '../common/config/redact-url';
import { resolveMigrationsFolder } from './migration-check';
import { applyPendingMigrations } from './migration-run';
import { errorMessage } from '../common/errors/describe-error';

const LOCK_KEY = 728_401_991;
const LOCK_POLL_MS = 1_000;

function waitSeconds(env: NodeJS.ProcessEnv): number {
  const raw = Number(env.DB_MIGRATE_LOCK_WAIT_SECONDS);
  return Number.isFinite(raw) && raw > 0 ? raw : 120;
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function acquireLock(
  sql: postgres.Sql,
  maxWaitSeconds: number,
): Promise<boolean> {
  const deadline = Date.now() + maxWaitSeconds * 1000;
  let waited = false;
  for (;;) {
    const [row] = await sql<{ got: boolean }[]>`
      select pg_try_advisory_lock(${LOCK_KEY}) as got`;
    if (row?.got) return true;
    if (Date.now() >= deadline) return false;
    if (!waited) {
      console.log('- waiting because another process is applying migrations');
      waited = true;
    }
    await sleep(LOCK_POLL_MS);
  }
}

async function main(): Promise<void> {
  const url = (process.argv[2] ?? process.env.DATABASE_URL ?? '').trim();
  if (!url) throw new Error('DATABASE_URL not found. Set it or pass the URL as an argument');

  const folder = resolveMigrationsFolder();
  if (folder === null) {
    throw new Error(
      'Migrations folder not found: drizzle/meta/_journal.json is required. ' +
        'The image must include the drizzle/ folder, or DB_MIGRATIONS_DIR must point to it',
    );
  }

  console.log(`database: ${redactUrl(url)}`);
  console.log(`migrations: ${folder}`);

  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  let locked = false;
  try {
    locked = await acquireLock(sql, waitSeconds(process.env));
    if (!locked) {
      throw new Error(
        `Waited more than ${waitSeconds(process.env)} seconds for the advisory lock because ` +
          'another process is stuck applying migrations. Check that none is left hanging',
      );
    }

    await applyPendingMigrations(sql, folder, (line) => console.log(line));
  } finally {
    if (locked) await sql`select pg_advisory_unlock(${LOCK_KEY})`;
    await sql.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  console.error(errorMessage(error));
  process.exit(1);
});
