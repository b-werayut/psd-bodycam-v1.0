import { describe, expect, it } from 'vitest';
import { exportLocalInput, validateExportRange } from './evidenceExportRange';

const segment = { startAt: '2026-11-26T03:00:00.000Z', endAt: '2026-11-26T06:00:00.000Z' };

describe('download interval within a recording segment', () => {
  it('converts a chosen subrange from Bangkok time to exact ISO bounds', () => {
    expect(validateExportRange({ from: '2026-11-26T10:05:12', to: '2026-11-26T10:06:48' }, segment, 120))
      .toEqual({ kind: 'valid', range: { from: '2026-11-26T03:05:12.000Z', to: '2026-11-26T03:06:48.000Z' }, durationSeconds: 96 });
  });

  it('allows the exact export cap and segment boundary, but never a longer range', () => {
    expect(validateExportRange({ from: '2026-11-26T11:00', to: '2026-11-26T13:00' }, segment, 120).kind).toBe('valid');
    expect(validateExportRange({ from: '2026-11-26T10:59:59', to: '2026-11-26T13:00' }, segment, 120))
      .toEqual({ kind: 'invalid', error: 'evidence.download.rangeTooLong' });
    expect(validateExportRange({ from: '2026-11-26T11:00', to: '2026-11-26T13:00' }, segment, 60))
      .toEqual({ kind: 'invalid', error: 'evidence.download.rangeTooLong' });
  });

  it.each([
    ['', '2026-11-26T11:00', 'evidence.errorRangeRequired'],
    ['2026-11-26T11:00', '', 'evidence.errorRangeRequired'],
    ['invalid', '2026-11-26T11:00', 'evidence.errorRangeInvalid'],
    ['2026-02-30T10:00', '2026-11-26T11:00', 'evidence.errorRangeInvalid'],
    ['2026-11-26T25:00', '2026-11-26T11:00', 'evidence.errorRangeInvalid'],
    ['2026-11-26T11:00', '2026-11-26T11:00', 'evidence.errorRangeOrder'],
    ['2026-11-26T12:00', '2026-11-26T11:00', 'evidence.errorRangeOrder'],
    ['2026-11-26T09:59:59', '2026-11-26T11:00', 'evidence.download.outsideSegment'],
    ['2026-11-26T12:00', '2026-11-26T13:00:01', 'evidence.download.outsideSegment'],
  ])('blocks invalid bounds %s -> %s', (from, to, error) => {
    expect(validateExportRange({ from, to }, segment, 120)).toEqual({ kind: 'invalid', error });
  });

  it('allows a recording to end at the next Bangkok midnight', () => {
    const midnight = { startAt: '2026-11-26T16:00:00.000Z', endAt: '2026-11-26T17:00:00.000Z' };
    expect(validateExportRange({ from: '2026-11-26T23:50', to: '2026-11-27T00:00' }, midnight, 120))
      .toEqual({ kind: 'valid', range: { from: '2026-11-26T16:50:00.000Z', to: midnight.endAt }, durationSeconds: 600 });
  });

  it('preserves fractional seconds rather than defaulting outside a segment', () => {
    const precise = { startAt: '2026-11-26T03:00:00.125Z', endAt: '2026-11-26T03:00:00.875Z' };
    const inputs = { from: exportLocalInput(precise.startAt), to: exportLocalInput(precise.endAt) };
    expect(inputs).toEqual({ from: '2026-11-26T10:00:00.125', to: '2026-11-26T10:00:00.875' });
    expect(validateExportRange(inputs, precise, 120))
      .toEqual({ kind: 'valid', range: { from: precise.startAt, to: precise.endAt }, durationSeconds: 0.75 });
  });
});
