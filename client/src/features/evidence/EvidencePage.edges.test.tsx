import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { deviceCodeSchema, deviceIdSchema } from '@/lib/deviceIdentity';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bangkokDateOf, shiftDay } from '@/features/tracking-history/historyRange';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { translate } from '@/i18n/translate';
import { apiError, signIn, signOut } from '@/test/renderPage';
import { streamingApi, type RecordingFile, type RecordingsResult, type WallDevice } from '../streaming/streaming.api';
import { EvidencePage } from './EvidencePage';

vi.mock('../streaming/components/StreamPlayer', () => ({ StreamPlayer: () => <div data-testid="player" /> }));
vi.mock('../streaming/streaming.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../streaming/streaming.api')>();
  return { ...actual, streamingApi: { ...actual.streamingApi, devices: vi.fn(), recordings: vi.fn() } };
});

const DAY = shiftDay(bangkokDateOf(new Date()), -1);
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00+07:00`).toISOString();
const file = (from: string, to: string): RecordingFile => ({
  startAt: at(from), endAt: at(to), durationSeconds: (Date.parse(at(to)) - Date.parse(at(from))) / 1000, workOrder: null,
});
const CAMERA: WallDevice = { id: deviceIdSchema.parse('1'), deviceCode: deviceCodeSchema.parse('CAM-1'), name: 'CAM-1', platformState: 'online', status: 1, streamingEnabled: true };
const LIST_NAME = translate('th', 'evidence.segments.title');

function LocationProbe() {
  return <output data-testid="location">{useLocation().search}</output>;
}

const renderAt = (search: string) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <LanguageProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/evidence${search}`]}>
          <Routes>
            <Route path="/evidence" element={<><EvidencePage /><LocationProbe /></>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </LanguageProvider>,
  );
  return client;
};

describe('EvidencePage edges', () => {
  beforeEach(() => {
    signIn(['playback:view', 'devices:read']);
    vi.mocked(streamingApi.devices).mockResolvedValue([CAMERA]);
  });
  afterEach(() => {
    signOut();
    vi.clearAllMocks();
  });

  it('shows the server message when the camera list fails to load', async () => {
    vi.mocked(streamingApi.devices).mockRejectedValue(apiError(503, { message: 'DSS ไม่ตอบสนอง' }));
    renderAt('');
    expect(await screen.findByText('DSS ไม่ตอบสนอง')).toBeInTheDocument();
  });

  it('loads the cameras again from the error message', async () => {
    vi.mocked(streamingApi.devices).mockRejectedValueOnce(apiError(503, { message: 'DSS ไม่ตอบสนอง' }));
    renderAt('');
    const alert = (await screen.findByText('DSS ไม่ตอบสนอง')).closest<HTMLElement>('[role="alert"]')!;
    await userEvent.click(within(alert).getByRole('button', { name: translate('th', 'evidence.error.retry') }));
    await waitFor(() => expect(screen.queryByText('DSS ไม่ตอบสนอง')).not.toBeInTheDocument());
    expect(streamingApi.devices).toHaveBeenCalledTimes(2);
  });

  describe('moving between the filters and the video', () => {
    const matchQueries = (matches: (query: string) => boolean) => {
      const base = window.matchMedia('');
      vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({ ...base, media: query, matches: matches(query) }));
    };
    const rect = (top: number, height: number) => ({ top, height }) as DOMRect;
    const animated = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector)!;
      const cancel = vi.fn();
      const animate = vi.fn(() => ({ cancel }) as unknown as Animation);
      element.animate = animate;
      return { element, animate, cancel };
    };
    const toggle = (key: 'evidence.collapse' | 'evidence.expand') =>
      userEvent.click(screen.getByRole('button', { name: translate('th', key) }));

    afterEach(() => vi.restoreAllMocks());

    it('slides and resizes the video on a small screen and cancels the motion on the next toggle', async () => {
      matchQueries((query) => query.includes('max-width: 1023px'));
      renderAt('');
      const media = animated('.evidence-media');
      const player = animated('.evidence-player');
      vi.spyOn(player.element, 'getBoundingClientRect')
        .mockReturnValueOnce(rect(300, 200)).mockReturnValueOnce(rect(60, 440))
        .mockReturnValueOnce(rect(60, 440)).mockReturnValueOnce(rect(300, 200));

      await toggle('evidence.collapse');
      expect(media.animate).toHaveBeenLastCalledWith(
        [{ transform: 'translateY(240px)' }, { transform: 'translateY(0)' }], expect.objectContaining({ duration: 280 }),
      );
      expect(player.animate).toHaveBeenLastCalledWith(
        [{ flexBasis: '200px', flexGrow: 0 }, { flexBasis: '440px', flexGrow: 0 }], expect.objectContaining({ duration: 280 }),
      );
      expect(media.cancel).not.toHaveBeenCalled();

      await toggle('evidence.expand');
      expect(media.cancel).toHaveBeenCalledOnce();
      expect(player.cancel).toHaveBeenCalledOnce();
      expect(media.animate).toHaveBeenCalledTimes(2);
    });

    it('switches the filters without motion on a wide screen', async () => {
      matchQueries(() => false);
      renderAt('');
      const media = animated('.evidence-media');
      await toggle('evidence.collapse');
      expect(screen.getByRole('button', { name: translate('th', 'evidence.expand') })).toHaveAttribute('aria-expanded', 'false');
      expect(media.animate).not.toHaveBeenCalled();
    });

    it('brings the video into view when it starts playing on a small screen', async () => {
      matchQueries((query) => query.includes('max-width: 1023px'));
      vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [file('10:00', '10:30')], from: at('00:00'), to: at('23:59') });
      renderAt(`?deviceId=1&date=${DAY}`);
      const list = await screen.findByRole('list', { name: LIST_NAME });
      const scrollIntoView = vi.fn();
      document.querySelector('.evidence-media')!.scrollIntoView = scrollIntoView;
      await userEvent.click(within(list).getAllByRole('button', { name: /^เลือกวิดีโอ/ })[0]!);
      expect(scrollIntoView).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole('button', { name: translate('th', 'evidence.play') }));
      expect(await screen.findByTestId('player')).toBeInTheDocument();
      expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'start' });
    });
  });

  it('clearing the camera drops it from the address and returns to the idle list', async () => {
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [file('10:00', '10:30')], from: at('00:00'), to: at('23:59') });
    renderAt(`?deviceId=1&date=${DAY}`);
    await screen.findByRole('list', { name: LIST_NAME });
    await userEvent.click(screen.getAllByRole('button', { name: translate('th', 'common.pickerClear') })[0]!);
    await waitFor(() => expect(screen.getByTestId('location').textContent).not.toContain('deviceId'));
    expect(screen.getByTestId('location')).toHaveTextContent(`fromDate=${DAY}&toDate=${DAY}`);
    expect(screen.getByRole('button', { name: translate('th', 'evidence.play') })).toBeDisabled();
    expect(screen.queryByRole('list', { name: LIST_NAME })).not.toBeInTheDocument();
  });

  it('treats a recording answer without a payload as not loaded yet', async () => {
    vi.mocked(streamingApi.recordings).mockResolvedValue(null as unknown as RecordingsResult);
    renderAt(`?deviceId=1&date=${DAY}`);
    await waitFor(() => expect(streamingApi.recordings).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: translate('th', 'evidence.play') })).toBeDisabled();
    expect(screen.queryByRole('list', { name: LIST_NAME })).not.toBeInTheDocument();
  });

  it('drops the chosen segment when a refreshed list no longer contains it', async () => {
    vi.mocked(streamingApi.recordings)
      .mockResolvedValueOnce({ data: [file('10:00', '10:30')], from: at('00:00'), to: at('23:59') })
      .mockResolvedValueOnce({ data: [file('11:00', '11:30')], from: at('00:00'), to: at('23:59') });
    const client = renderAt(`?deviceId=1&date=${DAY}`);
    const list = await screen.findByRole('list', { name: LIST_NAME });
    await userEvent.click(within(list).getAllByRole('button', { name: /^เลือกวิดีโอ/ })[0]!);
    expect(screen.getByText(translate('th', 'evidence.player.readyTitle'))).toBeInTheDocument();
    await act(() => client.refetchQueries({ queryKey: ['evidence', 'recordings'] }));
    await waitFor(() => expect(streamingApi.recordings).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(translate('th', 'evidence.player.empty'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: translate('th', 'evidence.play') })).toBeDisabled();
  });
});
