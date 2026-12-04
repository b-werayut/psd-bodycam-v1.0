import { describe, expect, it } from 'vitest';
import { redactUrl } from './redact-url';

describe('redactUrl', () => {
  it.each([
    ['postgres://tester:p%40ss@localhost:5432/demo?sslmode=require', 'postgres://tester:***@localhost:5432/demo?sslmode=require'],
    ['postgres://tester@localhost/demo', 'postgres://tester@localhost/demo'],
    ['not a URL with a password', '(malformed URL)'],
  ])('produces a safe log value for %s', (input, output) => {
    expect(redactUrl(input)).toBe(output);
  });
});
