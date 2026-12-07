import { describe, expect, it } from 'vitest';

import { deviceIdSchema } from './deviceIdentity';

describe('device IDs on the wire', () => {
  it('preserves the largest bigint ID as a string and rejects overflow', () => {
    expect(deviceIdSchema.parse('9223372036854775807')).toBe('9223372036854775807');
    expect(deviceIdSchema.safeParse('9223372036854775808').success).toBe(false);
  });
});
