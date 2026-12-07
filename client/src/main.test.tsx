import { act, screen } from '@testing-library/react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-dom/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-dom/client')>();
  return { ...actual, createRoot: vi.fn(actual.createRoot) };
});

vi.mock('./app/router', async () => {
  const { createMemoryRouter } = await import('react-router-dom');
  const { createElement } = await import('react');
  return { router: createMemoryRouter([{ path: '/', element: createElement('h1', null, 'Bodycam') }]) };
});

describe('application bootstrap', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.mocked(createRoot).mockClear();
  });

  it('mounts the application in the root provided by the document', async () => {
    const element = document.createElement('div');
    element.id = 'root';
    document.body.append(element);
    try {
      await act(async () => { await import('./main'); });
      expect(screen.getByRole('heading', { name: 'Bodycam' })).toBeInTheDocument();
    } finally {
      const mountedRoot = vi.mocked(createRoot).mock.results[0]?.value;
      await act(async () => mountedRoot?.unmount());
      element.remove();
    }
  });

  it('reports a missing application root before mounting', async () => {
    await expect(import('./main')).rejects.toThrow('Missing application root element');
    expect(createRoot).not.toHaveBeenCalled();
  });
});
