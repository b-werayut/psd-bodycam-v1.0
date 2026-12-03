import { describe, expect, it } from 'vitest';

import { downloadFileName, resolveDownloadUrl } from './evidenceDownload';
import { recordingDatesFromParams } from './evidenceRange';

const NOW = new Date('2026-11-26T08:00:00.000Z');

describe('evidence url and file name edges', () => {
  it('falls back to today when a legacy from/to range ends before it starts', () => {
    expect(recordingDatesFromParams(new URLSearchParams({ from: '2026-11-25T17:00:00Z', to: '2026-11-24T17:00:00Z' }), NOW))
      .toEqual({ fromDay: '2026-11-26', toDay: '2026-11-26' });
    expect(recordingDatesFromParams(new URLSearchParams({ from: '2026-11-25T01:00:00Z' }), NOW))
      .toEqual({ fromDay: '2026-11-25', toDay: '2026-11-25' });
  });

  it('keeps an absolute ticket url as it is', () => {
    expect(resolveDownloadUrl('https://files.example.com/a.mp4', '/api')).toBe('https://files.example.com/a.mp4');
  });

  it('cuts very long work-order prefixes at 240 bytes without splitting a character', () => {
    const name = downloadFileName({ workOrderNos: ['ก'.repeat(100)], startAt: '2026-11-30T18:00:00Z' });
    expect(name).toBe(`${'ก'.repeat(80)}_2026-12-01.mp4`);
  });
});
