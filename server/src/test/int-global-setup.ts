import 'dotenv/config';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { ensureMonthlyPartitions, type PartitionEnsureResult } from '../db/partition-ensure';
import * as schema from '../db/schema';
import { redact, resolveTestDbTarget } from './test-db-url';
import { errorMessage } from '../common/errors/describe-error';

async function ensureOn(url: string): Promise<PartitionEnsureResult> {
  const client = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    return await ensureMonthlyPartitions(drizzle(client, { schema }), new Date(), console);
  } catch (error) {
    const reason = errorMessage(error);
    throw new Error(`Test database not ready: ${reason}. Run npm run db:prepare:test`);
  } finally {
    await client.end();
  }
}

export default async function ensureTestDbPartitions(): Promise<void> {
  const target = resolveTestDbTarget();
  const result = await ensureOn(target.url);
  if (result.created.length > 0) {
    console.log(`[int-test] created partitions ahead in ${redact(target.url)}: ${result.created.join(', ')}`);
  }
  if (result.blocked.length > 0) {
    throw new Error(`partitions blocked by rows in a _default partition: ${result.blocked.join(', ')}`);
  }
}
