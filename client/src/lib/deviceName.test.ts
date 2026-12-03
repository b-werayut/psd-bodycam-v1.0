import { describe, expect, it } from 'vitest';

import { normalizedDeviceName } from './deviceName';

describe('normalizedDeviceName', () => {
  it('trims a name', () => {
    expect(normalizedDeviceName('  CAM-1 ')).toBe('CAM-1');
  });

  it('is null for blank, null or missing names', () => {
    expect(normalizedDeviceName('   ')).toBeNull();
    expect(normalizedDeviceName(null)).toBeNull();
    expect(normalizedDeviceName()).toBeNull();
  });
});
