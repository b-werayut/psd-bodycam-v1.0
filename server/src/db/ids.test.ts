import { describe, expect, it } from 'vitest';
import type { DeviceId, UserDeviceId, UserId } from './ids';

const startCall = (userId: UserId, deviceId: DeviceId) => `user ${userId} calls camera ${deviceId}`;

describe('ids of different tables', () => {
  const user: UserId = 1n;
  const camera: DeviceId = 2n;
  const phone: UserDeviceId = 3n;

  it('accepts each id in its own place, and a parsed number that has no table yet', () => {
    expect(startCall(user, camera)).toBe('user 1 calls camera 2');
    expect(startCall(BigInt('1'), BigInt('2'))).toBe('user 1 calls camera 2');
  });

  it('does not compile when a camera id and a user id are swapped', () => {
    // @ts-expect-error swapped ids
    expect(startCall(camera, user)).toBe('user 2 calls camera 1');
  });

  it('does not compile when a phone id is used as a camera id', () => {
    // @ts-expect-error id of another table
    expect(startCall(user, phone)).toBe('user 1 calls camera 3');
  });
});
