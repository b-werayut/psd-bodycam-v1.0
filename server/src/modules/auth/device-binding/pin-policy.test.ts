import { describe, expect, it } from 'vitest';
import { isPinFormat, isWeakPin } from './pin-policy';

describe('isPinFormat', () => {
  it('accepts exactly six digits', () => {
    expect(isPinFormat('258147')).toBe(true);
  });

  it.each(['12345', '1234567', '12345a', ' 25814', '２５８１４７'])('rejects %j', (pin) => {
    expect(isPinFormat(pin)).toBe(false);
  });
});

describe('isWeakPin', () => {
  it.each(['111111', '000000', '123456', '654321', '890123', '210987'])('%s is weak', (pin) => {
    expect(isWeakPin(pin)).toBe(true);
  });

  it.each(['258147', '112233', '135790'])('%s is not weak', (pin) => {
    expect(isWeakPin(pin)).toBe(false);
  });
});
