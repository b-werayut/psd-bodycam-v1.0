import { describe, expect, it } from 'vitest';
import { maskPhone, normalizePhone, phonesMatch } from './phone';

describe('normalizePhone', () => {
  it.each(['081-234-5678', '081 234 5678', '+66812345678', '66812345678', '0812345678'])('%s becomes 0812345678', (raw) => {
    expect(normalizePhone(raw)).toBe('0812345678');
  });

  it('keeps a landline with its area code', () => {
    expect(normalizePhone('02-123-4567')).toBe('021234567');
  });

  it.each(['', '   ', '---', null])('%j has no digits so it is null', (raw) => {
    expect(normalizePhone(raw)).toBeNull();
  });
});

describe('phonesMatch', () => {
  it('matches the same number written differently', () => {
    expect(phonesMatch('081-234-5678', '+66 81 234 5678')).toBe(true);
  });

  it('does not match a different number', () => {
    expect(phonesMatch('081-234-5678', '0812345679')).toBe(false);
  });

  it('never matches when the stored number is missing', () => {
    expect(phonesMatch(null, '')).toBe(false);
    expect(phonesMatch('', '')).toBe(false);
  });
});

describe('maskPhone', () => {
  it('keeps the first and last three digits', () => {
    expect(maskPhone('081-234-5678')).toBe('081xxxx678');
    expect(maskPhone('+66812345678')).toBe('081xxxx678');
  });

  it('hides a short or missing number completely', () => {
    expect(maskPhone('12345')).toBe('xxxx');
    expect(maskPhone(null)).toBeNull();
  });
});
