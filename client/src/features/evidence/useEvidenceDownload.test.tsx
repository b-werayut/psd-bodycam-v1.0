import { act, renderHook } from '@testing-library/react';
import { AxiosError } from 'axios';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { translate } from '@/i18n/translate';
import { apiError } from '@/test/renderPage';
import { deferred } from '@/test/deferred';
import { evidenceExportsApi, type DownloadTicket, type EvidenceExportView } from './evidenceExports.api';
import { POLL_MS, useEvidenceDownload } from './useEvidenceDownload';

vi.mock('./evidenceExports.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./evidenceExports.api')>();
  return { ...actual, evidenceExportsApi: { policy: vi.fn(), request: vi.fn(), get: vi.fn(), ticket: vi.fn() } };
});

const api = vi.mocked(evidenceExportsApi);
const RANGE = { deviceCode: 'CAM-1', startAt: '2026-11-25T03:00:00.000Z', endAt: '2026-11-25T03:10:00.000Z' };
const REQUEST_FAILED = translate('th', 'evidence.download.requestFailed');
const TICKET_FAILED = translate('th', 'evidence.download.ticketFailed');
const view = (status: number, extra: Partial<EvidenceExportView> = {}): EvidenceExportView => ({
  id: '7', status, progress: 0, fileName: null, fileSizeBytes: null,
  startAt: RANGE.startAt, endAt: RANGE.endAt, expiresAt: null, errorMessage: null, mediaSeconds: null, incomplete: false, ...extra,
});
const wrapper = ({ children }: { children: ReactNode }) => <LanguageProvider>{children}</LanguageProvider>;
const renderDownload = () => renderHook(() => useEvidenceDownload('a.mp4'), { wrapper });
const flush = () => act(() => vi.advanceTimersByTimeAsync(0));
const poll = () => act(() => vi.advanceTimersByTimeAsync(POLL_MS));

describe('useEvidenceDownload', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Object.values(api).forEach((fn) => fn.mockReset());
  });

  it('does nothing when download is pressed before any export exists', () => {
    const { result } = renderDownload();
    act(() => result.current.download());
    expect(api.ticket).not.toHaveBeenCalled();
    expect(result.current.downloading).toBe(false);
  });

  it('falls back to the generic request message for a failure without a server message', async () => {
    api.request.mockRejectedValue(new Error('offline'));
    const { result } = renderDownload();
    act(() => result.current.request(RANGE));
    await flush();
    expect(result.current.state).toBe('failed');
    expect(result.current.error).toBe(REQUEST_FAILED);
    expect(result.current.requesting).toBe(false);
  });

  it('ignores an older request that settles after a newer one', async () => {
    const first = deferred<EvidenceExportView>();
    const second = deferred<EvidenceExportView>();
    api.request.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = renderDownload();
    act(() => result.current.request(RANGE));
    act(() => result.current.request(RANGE));
    await act(async () => first.resolve(view(3, { id: '1' })));
    expect(result.current.view).toBeNull();
    expect(result.current.requesting).toBe(true);
    await act(async () => second.resolve(view(3, { id: '2' })));
    expect(result.current.view?.id).toBe('2');
    expect(result.current.requesting).toBe(false);
  });

  it('ignores a request failure that arrives after a reset', async () => {
    const pending = deferred<EvidenceExportView>();
    api.request.mockReturnValue(pending.promise);
    const { result } = renderDownload();
    act(() => result.current.request(RANGE));
    act(() => result.current.reset());
    await act(async () => pending.reject(apiError(500, { message: 'boom' })));
    expect(result.current.state).toBe('idle');
    expect(result.current.error).toBeNull();
  });

  it('ignores poll answers and poll failures that arrive after a reset', async () => {
    api.request.mockResolvedValue(view(1));
    const answer = deferred<EvidenceExportView>();
    const failure = deferred<EvidenceExportView>();
    api.get.mockReturnValueOnce(answer.promise).mockReturnValueOnce(failure.promise);
    const { result } = renderDownload();
    act(() => result.current.request(RANGE));
    await flush();
    await poll();
    act(() => result.current.reset());
    await act(async () => answer.resolve(view(3)));
    expect(result.current.state).toBe('idle');
    act(() => result.current.request(RANGE));
    await flush();
    await poll();
    act(() => result.current.reset());
    await act(async () => failure.reject(apiError(403, {})));
    expect(result.current.state).toBe('idle');
    expect(result.current.error).toBeNull();
  });

  it('keeps polling after a transient error and shows the generic message for a 401 without one', async () => {
    api.request.mockResolvedValue(view(2, { progress: 150 }));
    api.get.mockRejectedValueOnce(apiError(500, {})).mockRejectedValueOnce(apiError(401, {}));
    const { result } = renderDownload();
    act(() => result.current.request(RANGE));
    await flush();
    expect(result.current.progress).toBe(100);
    await poll();
    expect(result.current.state).toBe('processing');
    await poll();
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(result.current.state).toBe('failed');
    expect(result.current.error).toBe(REQUEST_FAILED);
  });

  it('moves a still-queued export to processing when its ticket says EXPORT_NOT_READY', async () => {
    api.request.mockResolvedValue(view(1, { progress: -5 }));
    api.get.mockReturnValue(new Promise(() => undefined));
    api.ticket.mockRejectedValue(apiError(409, { code: 'EXPORT_NOT_READY' }));
    const { result } = renderDownload();
    act(() => result.current.request(RANGE));
    await flush();
    expect(result.current.progress).toBe(0);
    act(() => result.current.download());
    await flush();
    expect(result.current.state).toBe('processing');
    expect(result.current.error).toBeNull();
    expect(result.current.downloading).toBe(false);
  });

  it('keeps a ready export when an earlier ticket request says it was not ready', async () => {
    const ticket = deferred<DownloadTicket>();
    api.request.mockResolvedValue(view(1));
    api.get.mockResolvedValue(view(3));
    api.ticket.mockReturnValue(ticket.promise);
    const { result } = renderDownload();
    act(() => result.current.request(RANGE));
    await flush();
    act(() => result.current.download());
    await poll();
    expect(result.current.state).toBe('ready');

    await act(async () => ticket.reject(apiError(409, { code: 'EXPORT_NOT_READY' })));
    expect(result.current).toMatchObject({ state: 'ready', progress: 100, downloading: false });
  });

  it('shows the generic ticket message for errors without a response or not from the API', async () => {
    api.request.mockResolvedValue(view(3));
    api.ticket
      .mockRejectedValueOnce(new AxiosError('network'))
      .mockRejectedValueOnce(new Error('offline'));
    const { result } = renderDownload();
    act(() => result.current.request(RANGE));
    await flush();
    act(() => result.current.download());
    await flush();
    expect(result.current.error).toBe(TICKET_FAILED);
    expect(result.current.state).toBe('ready');
    act(() => result.current.download());
    await flush();
    expect(result.current.error).toBe(TICKET_FAILED);
    expect(result.current.state).toBe('ready');
  });

  it('ignores a ticket answer or failure that arrives after a reset', async () => {
    api.request.mockResolvedValue(view(3));
    const ticket = deferred<DownloadTicket>();
    const refused = deferred<DownloadTicket>();
    api.ticket.mockReturnValueOnce(ticket.promise).mockReturnValueOnce(refused.promise);
    const { result } = renderDownload();
    act(() => result.current.request(RANGE));
    await flush();
    act(() => result.current.download());
    act(() => result.current.reset());
    await act(async () => ticket.resolve({ url: '/api/x', fileName: 'a.mp4' }));
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    act(() => result.current.request(RANGE));
    await flush();
    act(() => result.current.download());
    act(() => result.current.reset());
    await act(async () => refused.reject(apiError(404, { code: 'EXPORT_EXPIRED' })));
    expect(result.current.state).toBe('idle');
    expect(result.current.error).toBeNull();
  });
});
