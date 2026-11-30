import { describe, expect, it } from 'vitest';
import { recordingClock } from './recordingPresentation';

describe('recordingClock', () => {
  it('keeps seconds when an overlap starts and ends within the same minute', () => {
    expect(recordingClock({ startAt: '2026-11-29T17:35:12Z', endAt: '2026-11-29T17:35:48Z' }, 'en'))
      .toBe('00:35:12 – 00:35:48');
  });

  it('always includes seconds even at whole-minute boundaries', () => {
    expect(recordingClock({ startAt: '2026-11-29T17:35:00Z', endAt: '2026-11-29T17:40:00Z' }, 'th'))
      .toBe('00:35:00 – 00:40:00');
  });
});
