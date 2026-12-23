import { expect, it } from 'vitest';
import { textOf } from './text';

it.each([
  [' BWC-01 ', 'BWC-01'],
  [789, '789'],
  [0, '0'],
])('reads %j as text', (value, text) => {
  expect(textOf(value)).toBe(text);
});

it.each([['  '], [''], [null], [undefined], [true], [{ a: 1 }], [['x']]])('reads %j as missing', (value) => {
  expect(textOf(value)).toBeNull();
});
