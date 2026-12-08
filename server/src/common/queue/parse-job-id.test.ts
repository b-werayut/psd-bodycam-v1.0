import { describe, expect, it } from 'vitest';
import { parseJobId } from './parse-job-id';

describe('parseJobId', () => {
  it('reads a positive bigint id from the named field of the job data', () => {
    expect(parseJobId({ exportId: '9223372036854775807' }, 'exportId')).toBe(9223372036854775807n);
  });

  it.each([
    ['job data that is not an object', 'exportId=42'],
    ['job data that is an array', ['42']],
    ['a missing field', {}],
    ['a numeric value instead of a string', { exportId: 42 }],
    ['an id beyond the bigint range', { exportId: '9223372036854775808' }],
    ['the zero id', { exportId: '0' }],
    ['a zero id with leading zeros', { exportId: '000' }],
  ])('rejects %s', (_name, data) => {
    expect(() => parseJobId(data, 'exportId')).toThrow('Invalid queue job exportId');
  });
});
