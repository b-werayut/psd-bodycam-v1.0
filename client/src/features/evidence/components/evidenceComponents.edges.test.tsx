import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { translate } from '@/i18n/translate';
import { signIn, signOut } from '@/test/renderPage';
import type { RecordingFile } from '../../streaming/streaming.api';
import type { WorkOrderRow } from '../../work-orders/workOrders.api';
import type { EvidenceExportView } from '../evidenceExports.api';
import type { useEvidenceDownload } from '../useEvidenceDownload';
import { EvidenceDownloadStatus } from './EvidenceDownloadStatus';
import { EvidenceExportDialog } from './EvidenceExportDialog';
import { RecordingFileList } from './RecordingFileList';
import { RecordingSegmentsPanel } from './RecordingSegmentsPanel';

vi.mock('@/components/ui/date-time-picker', () => import('@/test/nativeDateTimePicker'));

const withLanguage = (ui: ReactElement) => render(<LanguageProvider>{ui}</LanguageProvider>);
const segment: RecordingFile = {
  startAt: '2026-11-25T03:00:00.000Z',
  endAt: '2026-11-25T04:00:00.000Z',
  durationSeconds: 3600,
  workOrder: null,
};

describe('EvidenceExportDialog', () => {
  const renderDialog = (onClose = vi.fn(), onConfirm = vi.fn()) => {
    withLanguage(
      <EvidenceExportDialog segment={segment} initialRange={null} policy={{ kind: 'loading' }}
        onClose={onClose} onConfirm={onConfirm} onRetryPolicy={vi.fn()} onRestoreFocus={vi.fn()} />,
    );
    return { onClose, onConfirm };
  };

  it('reports a reversed range while the policy is still loading and never confirms it', () => {
    const { onConfirm } = renderDialog();
    fireEvent.change(screen.getByLabelText(translate('th', 'evidence.range.to')), { target: { value: '2026-11-25T10:00' } });
    fireEvent.change(screen.getByLabelText(translate('th', 'evidence.range.from')), { target: { value: '2026-11-25T10:30' } });
    expect(screen.getByRole('alert')).toHaveTextContent(translate('th', 'evidence.errorRangeOrder', { n: 0 }));
    fireEvent.submit(screen.getByLabelText(translate('th', 'evidence.range.to')).closest('form')!);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('closes on Escape', () => {
    const { onClose } = renderDialog();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('EvidenceDownloadStatus', () => {
  afterEach(() => signOut());

  const readyDownload = (extra: Partial<EvidenceExportView> = {}) => ({
    state: 'ready', progress: 100, error: null, requesting: false, downloading: false,
    view: {
      id: '7', status: 3, progress: 100, fileName: 'a.mp4', fileSizeBytes: null, expiresAt: null, errorMessage: null,
      startAt: '2026-11-25T03:00:00.000Z', endAt: '2026-11-25T03:10:00.000Z', mediaSeconds: null, incomplete: false, ...extra,
    },
    request: vi.fn(), download: vi.fn(), reset: vi.fn(),
  } satisfies ReturnType<typeof useEvidenceDownload>);

  it('names a ready file without a size when the size is unknown', () => {
    signIn(['evidence:download']);
    withLanguage(<EvidenceDownloadStatus download={readyDownload()} name="a.mp4" blocked={false} onRequest={vi.fn()} />);
    expect(screen.getByRole('button', { name: translate('th', 'evidence.download.file', { name: 'a.mp4' }) })).toBeInTheDocument();
  });

  it('says how much of the chosen range a short file holds and offers another export', () => {
    signIn(['evidence:download']);
    const onRequest = vi.fn();
    const { rerender } = withLanguage(
      <EvidenceDownloadStatus download={readyDownload({ mediaSeconds: 125.6, incomplete: true })} name="a.mp4" blocked={false} onRequest={onRequest} />,
    );
    expect(screen.getByText(translate('th', 'evidence.download.incomplete', { got: '2:05', asked: '10:00' }))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: translate('th', 'evidence.download.file', { name: 'a.mp4' }) })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: translate('th', 'evidence.download.again') }));
    expect(onRequest).toHaveBeenCalledTimes(1);
    rerender(
      <LanguageProvider>
        <EvidenceDownloadStatus download={readyDownload({ mediaSeconds: 125.6, incomplete: true })} name="a.mp4" blocked onRequest={onRequest} />
      </LanguageProvider>,
    );
    expect(screen.getByRole('button', { name: translate('th', 'evidence.download.again') })).toBeDisabled();
  });

  it('says nothing about the length of a file that covers the chosen range', () => {
    signIn(['evidence:download']);
    withLanguage(<EvidenceDownloadStatus download={readyDownload({ mediaSeconds: 598 })} name="a.mp4" blocked={false} onRequest={vi.fn()} />);
    expect(screen.queryByText(/10:00/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: translate('th', 'evidence.download.again') })).not.toBeInTheDocument();
  });
});

describe('RecordingFileList', () => {
  it('labels a work order without a title as untitled', () => {
    const order = {
      id: '11', workOrderNo: 'WO-1', title: '   ',
      workWindow: { from: segment.startAt, to: segment.endAt },
    } as WorkOrderRow;
    withLanguage(
      <RecordingFileList state={{ kind: 'ready', files: [segment] }} activeKey={null} workOrders={[order]}
        selectedWorkOrderId={null} onSelect={vi.fn()} onSelectWorkOrder={vi.fn()} onRetry={vi.fn()} />,
    );
    const list = screen.getByRole('list');
    const button = within(list).getByRole('button', { name: /WO-1/ });
    expect(button.getAttribute('title')).toMatch(new RegExp(`^${translate('th', 'evidence.workOrder.untitled')} · `));
  });
});

describe('RecordingSegmentsPanel', () => {
  it('offers adjacent clips separately on touch and restores direct buttons when the track expands', async () => {
    let resize: ResizeObserverCallback;
    vi.stubGlobal('ResizeObserver', class {
      constructor(private callback: ResizeObserverCallback) {}
      observe(element: Element) {
        if (element.getAttribute('role') === 'group') resize = this.callback;
      }
      disconnect() {}
      unobserve() {}
    });
    const measure = (width: number, height: number) => act(() => {
      resize([{ contentRect: { width, height } } as ResizeObserverEntry], {} as ResizeObserver);
    });
    try {
      const next = { ...segment, startAt: segment.endAt, endAt: '2026-11-25T05:00:00.000Z' };
      const select = vi.fn();
      const { unmount } = withLanguage(
        <RecordingSegmentsPanel state={{ kind: 'ready', files: [segment, next] }}
          range={{ from: '2026-11-25T00:00:00Z', to: '2026-11-26T00:00:00Z' }}
          activeKey={`${segment.startAt}|${segment.endAt}`} selectedRange={segment} onSelect={select} />,
      );
      const track = within(screen.getByRole('group'));
      measure(320, 44);
      fireEvent.click(track.getByRole('button', { name: /เลือกจากวิดีโอ 2 ช่วง/ }));
      const options = within(await screen.findByRole('dialog')).getAllByRole('button');
      expect(options[0]).toHaveAttribute('aria-pressed', 'true');
      expect(options[1]).toHaveAttribute('aria-pressed', 'false');
      expect(select).not.toHaveBeenCalled();
      fireEvent.click(options[1]!);
      expect(select).toHaveBeenCalledWith(next);
      expect(screen.queryByRole('dialog')).toBeNull();
      measure(1200, 44);
      expect(track.getAllByRole('button')).toHaveLength(2);
      measure(320, 32);
      expect(track.getAllByRole('button')).toHaveLength(2);
      unmount();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('draws no bars for an empty time window and keeps ticks at the start', () => {
    const at = '2026-11-25T05:00:00.000Z';
    withLanguage(
      <RecordingSegmentsPanel state={{ kind: 'ready', files: [segment] }} range={{ from: at, to: at }}
        activeKey={null} selectedRange={null} onSelect={vi.fn()} />,
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: translate('th', 'evidence.timeline.label') })).toBeInTheDocument();
  });

  describe('a range longer than a day', () => {
    const range = { from: '2026-11-24T17:00:00.000Z', to: '2026-11-26T17:00:00.000Z' };
    const hourAt = (startAt: string): RecordingFile => ({
      ...segment, startAt, endAt: new Date(Date.parse(startAt) + 3_600_000).toISOString(),
    });
    const panel = (selectedRange: RecordingFile | null) => (
      <LanguageProvider>
        <RecordingSegmentsPanel state={{ kind: 'ready', files: [] }} range={range}
          activeKey={null} selectedRange={selectedRange} onSelect={vi.fn()} />
      </LanguageProvider>
    );
    const renderScrollable = () => {
      const view = render(panel(null));
      const timeline = screen.getByRole('region', { name: translate('th', 'evidence.timeline.scrollHint') });
      const scrollBy = vi.fn();
      Object.defineProperties(timeline, {
        clientWidth: { value: 600 }, scrollWidth: { value: 1440 }, scrollBy: { value: scrollBy },
      });
      return { timeline, scrollBy, select: (file: RecordingFile) => view.rerender(panel(file)) };
    };
    const press = (key: 'evidence.before' | 'evidence.after') =>
      fireEvent.click(screen.getByRole('button', { name: translate('th', key) }));

    afterEach(() => vi.restoreAllMocks());

    it('pages the timeline back and forth, jumping at once for reduced motion', () => {
      const { scrollBy } = renderScrollable();
      press('evidence.after');
      expect(scrollBy).toHaveBeenLastCalledWith({ left: 480, behavior: 'instant' });
      const base = window.matchMedia('');
      vi.spyOn(window, 'matchMedia').mockReturnValue({ ...base, matches: false });
      press('evidence.before');
      expect(scrollBy).toHaveBeenLastCalledWith({ left: -480, behavior: 'smooth' });
    });

    it('scrolls to a selection only when it is out of view', () => {
      const { timeline, select } = renderScrollable();
      select(hourAt('2026-11-25T05:00:00.000Z'));
      expect(timeline.scrollLeft).toBe(0);
      select(hourAt('2026-11-26T05:00:00.000Z'));
      expect(timeline.scrollLeft).toBe(880);
    });
  });
});
