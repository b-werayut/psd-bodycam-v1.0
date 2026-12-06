import { isBigIntId } from '../pipes/bigint-id';
import { isRecord } from '../validation/record';

export function parseJobId(data: unknown, field: string): bigint {
  const raw = isRecord(data) ? data[field] : undefined;
  if (!isBigIntId(raw)) throw new Error(`Invalid queue job ${field}`);
  const id = BigInt(raw);
  if (id === 0n) throw new Error(`Invalid queue job ${field}`);
  return id;
}
