import { describe, expect, it } from 'vitest';
import { payloadHash } from './payload-hash';

describe('payloadHash', () => {
  it('ignores key order at every depth but not array order', () => {
    const job = { jobId: 'J1', site: { name: 'อาคาร B', lat: 13.7 }, deviceRefs: ['A', 'B'] };
    const reordered = { deviceRefs: ['A', 'B'], site: { lat: 13.7, name: 'อาคาร B' }, jobId: 'J1' };
    expect(payloadHash(reordered)).toBe(payloadHash(job));
    expect(payloadHash({ ...job, deviceRefs: ['B', 'A'] })).not.toBe(payloadHash(job));
  });

  it('hashes a missing job the same as null', () => {
    expect(payloadHash(undefined)).toBe(payloadHash(null));
    expect(payloadHash(undefined)).toMatch(/^[0-9a-f]{64}$/);
  });
});
