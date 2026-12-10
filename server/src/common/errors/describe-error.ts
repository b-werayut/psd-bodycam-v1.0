const MAX_CAUSES = 5;

type Detailed = { code?: unknown; cause?: unknown };

function describeOne(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const code = (error as Detailed).code;
  const prefix = typeof code === 'string' && code ? `[${code}] ` : '';
  const inner = error instanceof AggregateError && error.errors.length > 0
    ? `(${error.errors.map(describeOne).join('; ')})`
    : '';
  return `${prefix}${[error.message, inner].filter(Boolean).join(' ')}`;
}

function causeOf(error: unknown): unknown {
  return error !== null && typeof error === 'object' ? (error as Detailed).cause : undefined;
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
