import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { en } from '@/i18n/locales/en';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { th } from '@/i18n/locales/th';
import { shouldRetryQuery } from '@/lib/queryClient';
import { apiError, renderWithProviders } from '@/test/renderPage';
import { CameraGuidePage } from './CameraGuidePage';
import { cameraGuideApi } from './cameraGuide.api';

vi.mock('./cameraGuide.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./cameraGuide.api')>()),
  cameraGuideApi: { open: vi.fn() },
}));

const frame = () => screen.queryByTitle(th['cameraGuide.frameTitle']);
const loading = () => screen.queryByRole('status', { name: th['cameraGuide.loading'] });

describe('CameraGuidePage', () => {
  beforeEach(() => {
    vi.mocked(cameraGuideApi.open).mockReset().mockResolvedValue('/nwl-mpt230/');
  });
  afterEach(() => window.localStorage.clear());

  it('loads the guide only once its cookie is there', async () => {
    let allow: (path: string) => void = () => undefined;
    vi.mocked(cameraGuideApi.open).mockReturnValue(new Promise((resolve) => { allow = resolve; }));
    renderWithProviders(<CameraGuidePage />);

    expect(screen.getByRole('heading', { level: 1, name: th['cameraGuide.title'] })).toBeInTheDocument();
    expect(loading()).toBeInTheDocument();
    expect(frame()).not.toBeInTheDocument();

    allow('/nwl-mpt230/');
    await waitFor(() => expect(frame()).toHaveAttribute('src', '/nwl-mpt230/'));
  });

  it('keeps the loading state until the guide itself has loaded', async () => {
    renderWithProviders(<CameraGuidePage />);
    const guide = await screen.findByTitle(th['cameraGuide.frameTitle']);
    expect(loading()).toBeInTheDocument();

    fireEvent.load(guide);
    expect(loading()).not.toBeInTheDocument();
    expect(frame()).toBe(guide);
  });

  it('says why it did not open and tries again on request', async () => {
    vi.mocked(cameraGuideApi.open).mockRejectedValueOnce(apiError(503, { message: 'ระบบยังไม่พร้อม' }));
    renderWithProviders(<CameraGuidePage />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(th['cameraGuide.loadFailed']);
    expect(alert).toHaveTextContent('ระบบยังไม่พร้อม');
    expect(frame()).not.toBeInTheDocument();
    expect(loading()).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: th['common.retry'] }));
    expect(await screen.findByTitle(th['cameraGuide.frameTitle'])).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks only once per click, because every try is written to the audit log', async () => {
    vi.mocked(cameraGuideApi.open).mockRejectedValue(apiError(503, { message: 'ระบบยังไม่พร้อม' }));
    const appClient = new QueryClient({ defaultOptions: { queries: { retry: shouldRetryQuery, retryDelay: 0 } } });
    render(<LanguageProvider><QueryClientProvider client={appClient}><CameraGuidePage /></QueryClientProvider></LanguageProvider>);

    await screen.findByRole('alert');
    expect(cameraGuideApi.open).toHaveBeenCalledTimes(1);
  });

  it('opens the whole guide in a new tab', () => {
    renderWithProviders(<CameraGuidePage />);
    const link = screen.getByRole('link', { name: `${th['cameraGuide.openFull']} ${th['cameraGuide.newTab']}` });
    expect(link).toHaveAttribute('href', '/nwl-mpt230/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener');
  });

  it('asks for a fresh cookie every time the page is opened', async () => {
    const first = renderWithProviders(<CameraGuidePage />);
    await screen.findByTitle(th['cameraGuide.frameTitle']);
    first.unmount();
    renderWithProviders(<CameraGuidePage />);
    await screen.findByTitle(th['cameraGuide.frameTitle']);
    expect(cameraGuideApi.open).toHaveBeenCalledTimes(2);
  });

  it.each([['th', th], ['en', en]] as const)('is named in the chosen language: %s', async (language, copy) => {
    window.localStorage.setItem('bodycam.language', language);
    renderWithProviders(<CameraGuidePage />);
    expect(screen.getByRole('heading', { level: 1, name: copy['cameraGuide.title'] })).toBeInTheDocument();
    expect(await screen.findByTitle(copy['cameraGuide.frameTitle'])).toBeInTheDocument();
    expect(document.title).toBe(`${copy['cameraGuide.title']} · PSD Body Worn Camera`);
  });
});
