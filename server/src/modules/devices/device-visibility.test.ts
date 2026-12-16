import { describe, expect, it } from 'vitest';
import { hiddenFrom, isMissingDevice, seesMissingDevices, visibleDeviceCondition } from './device-visibility';

const missing = { vendorMissingSince: new Date('2026-12-12T02:10:00Z') };
const present = { vendorMissingSince: null };

describe('seesMissingDevices', () => {
  it('sees missing cameras as SUPER_ADMIN without any permission', () => {
    expect(seesMissingDevices({ roleCode: 'SUPER_ADMIN', permissions: [] })).toBe(true);
  });

  it('sees missing cameras with org:manage in an all-scope role', () => {
    expect(seesMissingDevices({ roleCode: 'ADMIN', permissions: ['org:manage'] })).toBe(true);
    expect(seesMissingDevices({ roleCode: 'OPERATOR', permissions: ['devices:read', 'org:manage'] })).toBe(true);
  });

  it('hides missing cameras from an all-scope role without org:manage', () => {
    expect(seesMissingDevices({ roleCode: 'ADMIN', permissions: ['devices:read'] })).toBe(false);
    expect(seesMissingDevices({ roleCode: 'VIEWER', permissions: [] })).toBe(false);
  });

  it('hides missing cameras from team scope even with org:manage', () => {
    expect(seesMissingDevices({ roleCode: 'TEAM_LEADER', permissions: ['org:manage'] })).toBe(false);
  });

  it('hides missing cameras from an unknown role', () => {
    expect(seesMissingDevices({ roleCode: 'GHOST', permissions: ['org:manage'] })).toBe(false);
  });
});

describe('visibleDeviceCondition', () => {
  it('adds no condition for a viewer who sees missing cameras', () => {
    expect(visibleDeviceCondition({ roleCode: 'ADMIN', permissions: ['org:manage'] })).toBeUndefined();
  });

  it('adds a condition for everyone else', () => {
    expect(visibleDeviceCondition({ roleCode: 'OPERATOR', permissions: ['devices:read'] })).toBeDefined();
  });
});

describe('isMissingDevice', () => {
  it('is missing only once DSS no longer lists the camera', () => {
    expect(isMissingDevice(missing)).toBe(true);
    expect(isMissingDevice(present)).toBe(false);
  });
});

describe('hiddenFrom', () => {
  const operator = { roleCode: 'OPERATOR', permissions: ['devices:read'] };
  const admin = { roleCode: 'ADMIN', permissions: ['org:manage'] };

  it('hides only a missing camera and only from a viewer who cannot see missing cameras', () => {
    expect(hiddenFrom(operator, missing)).toBe(true);
    expect(hiddenFrom(operator, present)).toBe(false);
    expect(hiddenFrom(admin, missing)).toBe(false);
  });
});
