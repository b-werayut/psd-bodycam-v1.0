import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { RATE_LIMIT_KEY } from '../../../common/rate-limit/rate-limit.decorator';
import { DeviceBindingController } from './device-binding.controller';

const limitOf = (handler: keyof DeviceBindingController) =>
  Reflect.getMetadata(RATE_LIMIT_KEY, DeviceBindingController.prototype[handler]) as string | undefined;

describe('DeviceBindingController rate limits', () => {
  it('binds on its own per-minute quota, apart from the hourly self-service quota', () => {
    expect(limitOf('bind')).toBe('auth-binding');
  });

  it('keeps pin reset on the hourly self-service quota and the signed calls on the pin quota', () => {
    expect(limitOf('pinReset')).toBe('auth-self-service');
    for (const handler of ['challenge', 'pinLogin', 'revokeDevice', 'biometricChallenge', 'biometricLogin', 'enableBiometric'] as const) {
      expect(limitOf(handler)).toBe('auth-pin');
    }
  });
});
