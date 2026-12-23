import { describe, expect, it } from 'vitest';
import { tokenIds } from './token-ids';

describe('tokenIds', () => {
  it('reads the user id and the device id of a mobile token', () => {
    expect(tokenIds({ sub: '7', did: '9' })).toEqual({ userId: 7n, userDeviceId: 9n });
  });

  it('has no device id for a web token', () => {
    expect(tokenIds({ sub: '7' })).toEqual({ userId: 7n, userDeviceId: null });
  });
});
