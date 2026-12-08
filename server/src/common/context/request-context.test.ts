import { describe, expect, it } from 'vitest';
import { resolveCorrelationId } from './request-context';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('resolveCorrelationId', () => {
  it('reuses the id already assigned to the request', () => {
    expect(resolveCorrelationId({ id: 'assigned-1234', headers: { 'x-correlation-id': 'header-abcdef12' } })).toBe(
      'assigned-1234',
    );
  });

  it('ignores an empty or non-string request id and falls back to the header', () => {
    expect(resolveCorrelationId({ id: '', headers: { 'x-correlation-id': 'header-abcdef12' } })).toBe('header-abcdef12');
    expect(resolveCorrelationId({ id: 42, headers: { 'x-correlation-id': 'header-abcdef12' } })).toBe('header-abcdef12');
  });

  it('takes the first value of a repeated header', () => {
    expect(resolveCorrelationId({ headers: { 'x-correlation-id': ['first-abcdef12', 'second-abcdef12'] } })).toBe(
      'first-abcdef12',
    );
    expect(resolveCorrelationId({ headers: { 'x-correlation-id': ['bad id!', 'second-abcdef12'] } })).toMatch(UUID);
  });
});
