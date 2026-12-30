import { createHash } from 'node:crypto';
import { isRecord } from '../../../common/validation/record';

function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : 1;
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort(byCodeUnit)) out[key] = stable(value[key]);
    return out;
  }
  return value;
}

export function payloadHash(job: unknown): string {
  return createHash('sha256').update(JSON.stringify(stable(job)) ?? 'null').digest('hex');
}
