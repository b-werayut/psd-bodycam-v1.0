import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { payloadHash } from './payload-hash';

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

describe('payloadHash', () => {
  it('ignores key order at every depth but not array order', () => {
    const job = { jobId: 'J1', site: { name: 'อาคาร B', lat: 13.7 }, deviceRefs: ['A', 'B'] };
    const reordered = { deviceRefs: ['A', 'B'], site: { lat: 13.7, name: 'อาคาร B' }, jobId: 'J1' };
    expect(payloadHash(reordered)).toBe(payloadHash(job));
    expect(payloadHash({ ...job, deviceRefs: ['B', 'A'] })).not.toBe(payloadHash(job));
  });

  it('orders keys by code unit, so a job stored earlier keeps its hash', () => {
    const job = { ทีม: 5, b: 4, a: 3, _x: 2, B: 1 };
    expect(payloadHash(job)).toBe(sha256('{"B":1,"_x":2,"a":3,"b":4,"ทีม":5}'));
  });

  it('hashes a missing job the same as null', () => {
    expect(payloadHash(undefined)).toBe(payloadHash(null));
    expect(payloadHash(undefined)).toMatch(/^[0-9a-f]{64}$/);
  });
});
