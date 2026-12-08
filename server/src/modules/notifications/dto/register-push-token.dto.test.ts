import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { RegisterPushTokenDto } from './register-push-token.dto';

const body = { platform: 1, installationId: '05eded88-f1ee-4a02-8e74-0cd4a28e713e' };

describe('RegisterPushTokenDto', () => {
  it('trims the token', () => {
    const dto = plainToInstance(RegisterPushTokenDto, { ...body, token: '  fcm-registration-token-0001  ' });
    expect(dto.token).toBe('fcm-registration-token-0001');
    expect(validateSync(dto)).toEqual([]);
  });

  it('rejects a numeric token instead of coercing it', () => {
    const dto = plainToInstance(RegisterPushTokenDto, { ...body, token: 1234567890123456 });
    expect(dto.token).toBe(1234567890123456);
    expect(validateSync(dto).map((error) => error.property)).toEqual(['token']);
  });
});
