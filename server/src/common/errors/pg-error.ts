import { isRecord } from '../validation/record';

const UNIQUE_VIOLATION = '23505';

export function uniqueViolationOf(error: unknown): { constraint: string | null } | null {
  for (const candidate of [error, isRecord(error) ? error.cause : null]) {
    if (isRecord(candidate) && candidate.code === UNIQUE_VIOLATION) {
      return { constraint: typeof candidate.constraint_name === 'string' ? candidate.constraint_name : null };
    }
  }
  return null;
}
