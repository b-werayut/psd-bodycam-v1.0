import { describe, expect, it } from 'vitest';
import { excelDateTimeCells } from './excel-cells';

describe('excelDateTimeCells', () => {
  it('moves a time after 17:00 UTC to the next Bangkok day', () => {
    const cells = excelDateTimeCells(new Date('2026-12-03T17:30:15Z'));
    expect(cells.date.toISOString()).toBe('2026-12-04T00:00:00.000Z');
    expect(cells.time).toBe((30 * 60 + 15) / 86400);
  });

  it('keeps the last second before Bangkok midnight on the same day', () => {
    const cells = excelDateTimeCells(new Date('2026-12-03T16:59:59Z'));
    expect(cells.date.toISOString()).toBe('2026-12-03T00:00:00.000Z');
    expect(cells.time).toBe(86399 / 86400);
  });

  it('drops milliseconds so the time never rounds up to the next second', () => {
    const cells = excelDateTimeCells(new Date('2026-12-03T05:00:00.999Z'));
    expect(cells.date.toISOString()).toBe('2026-12-03T00:00:00.000Z');
    expect(cells.time).toBe((12 * 3600) / 86400);
  });
});
