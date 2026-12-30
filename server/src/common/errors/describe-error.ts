import { isRecord } from '../validation/record';

const MAX_CAUSES = 5;
const QUERY_VALUES = '\nparams: ';

function withoutQueryValues(message: string): string {
  const values = message.indexOf(QUERY_VALUES);
  return values === -1 ? message : message.slice(0, values);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? withoutQueryValues(error.message) : String(error);
}

export function errorStack(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  return error.stack?.replace(error.message, () => errorMessage(error));
}

export function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'error';
}

export function errorCodeOf(error: unknown): string | null {
  return isRecord(error) && typeof error.code === 'string' && error.code ? error.code : null;
}

function describeOne(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const code = errorCodeOf(error);
  const prefix = code === null ? '' : `[${code}] `;
  const inner = error instanceof AggregateError && error.errors.length > 0
    ? `(${error.errors.map(describeOne).join('; ')})`
    : '';
  return `${prefix}${[errorMessage(error), inner].filter(Boolean).join(' ')}`;
}

function causeOf(error: unknown): unknown {
  return isRecord(error) ? error.cause : undefined;
}

export function describeError(error: unknown): string {
  const lines = [describeOne(error)];
  const seen = new Set<unknown>([error]);
  let cause = causeOf(error);
  while (cause !== undefined && cause !== null && !seen.has(cause) && lines.length <= MAX_CAUSES) {
    seen.add(cause);
    lines.push(`caused by: ${describeOne(cause)}`);
    cause = causeOf(cause);
  }
  return lines.join('\n');
}
