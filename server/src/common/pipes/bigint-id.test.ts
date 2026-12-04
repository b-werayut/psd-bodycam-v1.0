import { describe, expect, it } from 'vitest';
import { MAX_BIGINT, isBigIntId } from './bigint-id';

describe('isBigIntId', () => {
  it('accepts ids up to the bigint maximum', () => {
    expect(isBigIntId('1')).toBe(true);
    expect(isBigIntId(MAX_BIGINT.toString())).toBe(true);
  });

  it('rejects out-of-range, malformed and non-string values', () => {
    expect(isBigIntId('9223372036854775808')).toBe(false);
    expect(isBigIntId('9999999999999999999')).toBe(false);
    expect(isBigIntId('-1')).toBe(false);
    expect(isBigIntId('')).toBe(false);
    expect(isBigIntId(5)).toBe(false);
  });
});
