import { describe, expect, it } from 'vitest';
import { firstRow, itemAt, present } from './present';

describe('present', () => {
  it.each([0, '', false, 0n])('returns the falsy value %s as it is', (value) => {
    expect(present(value, 'value')).toBe(value);
  });

  it.each([null, undefined])('refuses %s and names what is missing', (value) => {
    expect(() => present(value, 'team code')).toThrow('team code is missing');
  });
});

describe('itemAt / firstRow', () => {
  it('returns the item at the index', () => {
    expect(itemAt(['a', 'b'], 1)).toBe('b');
    expect(firstRow(['a', 'b'])).toBe('a');
  });

  it('refuses an index outside the list', () => {
    expect(() => itemAt(['a'], 1)).toThrow('item 1 of 1 is missing');
    expect(() => itemAt(['a'], -1)).toThrow('item -1 of 1 is missing');
    expect(() => firstRow([])).toThrow('item 0 of 0 is missing');
  });
});
