import { describe, expect, it, vi } from 'vitest';

import { downloadFileName, formatFileSize, isPending, resolveDownloadUrl, stateOfStatus, triggerBrowserDownload } from './evidenceDownload';

describe('evidenceDownload helpers', () => {
  it('names files with work-order numbers and the Bangkok calendar date', () => {
    expect(downloadFileName({ workOrderNos: ['WO-202611-00002'], startAt: '2026-11-30T18:00:00Z' }))
      .toBe('WO-202611-00002_2026-12-01.mp4');
    expect(downloadFileName({ workOrderNos: [], startAt: '2026-11-30T18:00:00Z' }))
      .toBe('2026-12-01.mp4');
    expect(downloadFileName({ workOrderNos: ['WO/202611:00002'], startAt: '2026-11-30T18:00:00Z' }))
      .toBe('WO-202611-00002_2026-12-01.mp4');
  });

  it('treats an unsupported status as failed so the export stops polling', () => {
    expect([1, 2, 3, 4, 5].map(stateOfStatus)).toEqual(['queued', 'processing', 'ready', 'failed', 'expired']);
    expect(stateOfStatus(99)).toBe('failed');
    expect(isPending('processing')).toBe(true);
    expect(isPending('ready')).toBe(false);
  });

  it('formats file sizes', () => {
    expect(formatFileSize(null)).toBeNull();
    expect(formatFileSize('abc')).toBeNull();
    expect(formatFileSize('2048')).toBe('2 KB');
    expect(formatFileSize(String(310 * 1024 ** 2))).toBe('310 MB');
    expect(formatFileSize(String(2 * 1024 ** 3))).toBe('2.00 GB');
  });

  it('resolves the ticket url against an absolute API base only', () => {
    expect(resolveDownloadUrl('/api/evidence-exports/download?ticket=a', '/api')).toBe('/api/evidence-exports/download?ticket=a');
    expect(resolveDownloadUrl('/api/evidence-exports/download?ticket=a', 'https://api.example.com/api')).toBe(
      'https://api.example.com/api/evidence-exports/download?ticket=a',
    );
  });

  it('clicks a temporary anchor with download', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    triggerBrowserDownload('/api/x?ticket=1', 'a.mp4');
    expect(click).toHaveBeenCalledTimes(1);
    expect(document.querySelector('a[download]')).toBeNull();
    click.mockRestore();
  });
});
