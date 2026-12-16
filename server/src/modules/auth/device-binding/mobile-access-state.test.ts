import { describe, expect, it } from 'vitest';
import { mobileAccessState } from './mobile-access-state';

describe('mobileAccessState', () => {
  it('is pending with no password, no Microsoft link and no bound device', () => {
    expect(mobileAccessState({ hasPassword: false, hasAzure: false, boundDeviceCount: 0 })).toBe('pending');
  });

  it('is unbound when the account can log in but has no bound device', () => {
    expect(mobileAccessState({ hasPassword: true, hasAzure: false, boundDeviceCount: 0 })).toBe('unbound');
    expect(mobileAccessState({ hasPassword: false, hasAzure: true, boundDeviceCount: 0 })).toBe('unbound');
  });

  it('is active with at least one bound device', () => {
    expect(mobileAccessState({ hasPassword: false, hasAzure: false, boundDeviceCount: 1 })).toBe('active');
    expect(mobileAccessState({ hasPassword: true, hasAzure: true, boundDeviceCount: 2 })).toBe('active');
  });
});
