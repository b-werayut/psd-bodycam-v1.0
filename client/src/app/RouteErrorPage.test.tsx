import { act, fireEvent, render, screen } from '@testing-library/react';
import { Outlet, RouterProvider, createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { th } from '@/i18n/locales/th';
import { shouldReloadForUpdate } from '@/lib/appUpdate';
import { RouteErrorPage } from './RouteErrorPage';

vi.mock('@/lib/appUpdate', () => ({ shouldReloadForUpdate: vi.fn() }));

const realLocation = window.location;
const reload = vi.fn();

function Boom(): never {
  throw new Error('render failed');
}

function Shell() {
  return (
    <main>
      <Outlet />
    </main>
  );
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/broken', element: <Boom />, errorElement: <RouteErrorPage loading={<p>opening</p>} /> },
      {
        path: '/',
        element: <Shell />,
        errorElement: <RouteErrorPage loading={null} />,
        children: [
          { path: 'page', element: <Boom />, errorElement: <RouteErrorPage nested loading={<p>opening</p>} /> },
          { path: 'other', element: <p>another page</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(
    <LanguageProvider>
      <RouterProvider router={router} />
    </LanguageProvider>,
  );
  return router;
}

describe('RouteErrorPage', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(shouldReloadForUpdate).mockReset().mockResolvedValue(false);
    reload.mockReset();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, reload } });
  });
  afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
    vi.restoreAllMocks();
  });

  function answerLater() {
    let answer: (updated: boolean) => void = () => undefined;
    vi.mocked(shouldReloadForUpdate).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    return (updated: boolean) => act(async () => { answer(updated); await Promise.resolve(); });
  }

  it.each(['/broken', '/page'])('%s opens the newer version behind the loading view, without an error', async (path) => {
    const answer = answerLater();
    renderAt(path);
    expect(reload).not.toHaveBeenCalled();
    await answer(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.getByText('opening')).toBeInTheDocument();
    expect(screen.queryByText(th['common.routeError.title'])).not.toBeInTheDocument();
  });

  it('shows the error only after it knows that there is no newer version', async () => {
    const answer = answerLater();
    renderAt('/page');
    expect(screen.getByText('opening')).toBeInTheDocument();
    expect(screen.queryByText(th['common.routeError.title'])).not.toBeInTheDocument();
    await answer(false);
    expect(screen.getByText(th['common.routeError.title'])).toBeInTheDocument();
    expect(screen.queryByText('opening')).not.toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });

  it('leaves the next page alone when the answer comes after the user has moved on', async () => {
    const answer = answerLater();
    const router = renderAt('/page');
    await act(() => router.navigate('/other'));
    await answer(true);
    expect(screen.getByText('another page')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });

  it('root-level error owns the page: a full-height main', async () => {
    renderAt('/broken');
    const title = await screen.findByText(th['common.routeError.title']);
    expect(screen.getByRole('main')).toContainElement(title);
  });

  it('child-route error inside the shell adds no second main, only a labelled section', async () => {
    renderAt('/page');
    const title = await screen.findByText(th['common.routeError.title']);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const region = screen.getByRole('region', { name: th['common.routeError.title'] });
    expect(region.tagName).toBe('SECTION');
    expect(region).toContainElement(title);
    expect(region).not.toHaveClass('min-h-screen');
  });

  it('logs the route error in development', async () => {
    renderAt('/broken');
    await screen.findByText(th['common.routeError.title']);
    expect(console.error).toHaveBeenCalledWith(expect.objectContaining({ message: 'render failed' }));
  });

  it('does not log the route error outside development', async () => {
    vi.stubEnv('DEV', false);
    try {
      renderAt('/broken');
      await screen.findByText(th['common.routeError.title']);
      expect(console.error).not.toHaveBeenCalledWith(expect.objectContaining({ message: 'render failed' }));
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('the reload button asks the browser to reload the page', async () => {
    renderAt('/broken');
    fireEvent.click(await screen.findByRole('button', { name: th['common.routeError.reload'] }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
