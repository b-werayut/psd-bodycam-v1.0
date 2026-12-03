import { fireEvent, render, screen } from '@testing-library/react';
import { Outlet, RouterProvider, createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { th } from '@/i18n/locales/th';
import { RouteErrorPage } from './RouteErrorPage';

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
      { path: '/broken', element: <Boom />, errorElement: <RouteErrorPage /> },
      {
        path: '/',
        element: <Shell />,
        errorElement: <RouteErrorPage />,
        children: [{ path: 'page', element: <Boom />, errorElement: <RouteErrorPage nested /> }],
      },
    ],
    { initialEntries: [path] },
  );
  return render(
    <LanguageProvider>
      <RouterProvider router={router} />
    </LanguageProvider>,
  );
}

describe('RouteErrorPage', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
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
    const reload = vi.fn();
    const realLocation = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, reload } });
    try {
      renderAt('/broken');
      fireEvent.click(await screen.findByRole('button', { name: th['common.routeError.reload'] }));
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
    }
  });
});
