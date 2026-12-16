import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { RATE_LIMIT_KEY } from '../../../common/rate-limit/rate-limit.decorator';
import { SelfServiceController } from './self-service.controller';

const limitOf = (handler: keyof SelfServiceController) =>
  Reflect.getMetadata(RATE_LIMIT_KEY, SelfServiceController.prototype[handler]) as string | undefined;

describe('SelfServiceController rate limits', () => {
  it('polls activation status on the per-minute quota, not the hourly self-service quota', () => {
    expect(limitOf('activationStatus')).toBe('auth-pin');
  });

  it('keeps every action that sends or checks a code on the hourly self-service quota', () => {
    for (const handler of ['requestPasswordReset', 'verifyPasswordReset', 'requestActivation', 'verifyActivation', 'resendActivation'] as const) {
      expect(limitOf(handler)).toBe('auth-self-service');
    }
  });
});
