import { describe, expect, it } from 'vitest';
import { distanceText, durationText } from './workbook-text';

describe('distanceText', () => {
  it.each([
    [0, '0 ม.'],
    [50, '50 ม.'],
    [999, '999 ม.'],
    [1000, '1 กม.'],
    [1005, '1 กม. 5 ม.'],
    [12_345, '12 กม. 345 ม.'],
    [1_234_567, '1,234 กม. 567 ม.'],
  ])('%i m -> %s', (meters, text) => {
    expect(distanceText(meters)).toBe(text);
  });

  it('rounds to the nearest metre', () => {
    expect(distanceText(1999.6)).toBe('2 กม.');
    expect(distanceText(49.4)).toBe('49 ม.');
  });
});

describe('durationText', () => {
  it.each([
    [0, '0 วินาที'],
    [45, '45 วินาที'],
    [60, '1 นาที'],
    [90, '1 นาที 30 วินาที'],
    [150, '2 นาที 30 วินาที'],
  ])('%i s -> %s', (seconds, text) => {
    expect(durationText(seconds)).toBe(text);
  });
});
