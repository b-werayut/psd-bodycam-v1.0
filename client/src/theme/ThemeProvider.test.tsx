import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ThemeProvider } from './ThemeProvider';
import { THEME_STORAGE_KEY } from './theme-storage';
import { useTheme } from './useTheme';

function Probe() {
  const { theme, toggleTheme } = useTheme();
  return (
    <div>
      <output aria-label="theme">{theme}</output>
      <button type="button" onClick={toggleTheme}>
        toggle
      </button>
    </div>
  );
}

function mockSystem(dark: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: dark,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
        onchange: null,
      }) as unknown as MediaQueryList,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.classList.remove('dark');
});

describe('ThemeProvider', () => {
  it('stored dark wins over system light and sets .dark', () => {
    mockSystem(false);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );

    expect(screen.getByLabelText('theme').textContent).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('toggle switches class and persists', () => {
    mockSystem(false);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'toggle' }));

    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('follows system when nothing is stored', () => {
    mockSystem(true);
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByLabelText('theme').textContent).toBe('dark');
  });

  it('follows system theme changes and stops listening on unmount', () => {
    let listener: ((event: MediaQueryListEvent) => void) | undefined;
    const removeEventListener = vi.fn();
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: false,
          media: query,
          addEventListener: (_: string, fn: (event: MediaQueryListEvent) => void) => {
            listener = fn;
          },
          removeEventListener,
        }) as unknown as MediaQueryList,
    );
    const { unmount } = render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByLabelText('theme').textContent).toBe('light');

    act(() => listener?.({ matches: true } as MediaQueryListEvent));
    expect(screen.getByLabelText('theme').textContent).toBe('dark');
    act(() => listener?.({ matches: false } as MediaQueryListEvent));
    expect(screen.getByLabelText('theme').textContent).toBe('light');

    unmount();
    expect(removeEventListener).toHaveBeenCalledWith('change', listener);
  });

  it('works without matchMedia', () => {
    const realMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: undefined });
    try {
      render(
        <ThemeProvider>
          <Probe />
        </ThemeProvider>,
      );
      expect(screen.getByLabelText('theme').textContent).toBe('light');
    } finally {
      Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: realMatchMedia });
    }
  });

  it('toggles from light to dark', () => {
    mockSystem(false);
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'toggle' }));
    expect(screen.getByLabelText('theme').textContent).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('syncs with theme changes from other tabs', () => {
    mockSystem(true);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByLabelText('theme').textContent).toBe('light');

    const fire = (key: string, newValue: string | null) =>
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
      });

    fire('other.key', 'dark');
    expect(screen.getByLabelText('theme').textContent).toBe('light');
    fire(THEME_STORAGE_KEY, 'sepia');
    expect(screen.getByLabelText('theme').textContent).toBe('light');
    fire(THEME_STORAGE_KEY, 'dark');
    expect(screen.getByLabelText('theme').textContent).toBe('dark');
    fire(THEME_STORAGE_KEY, 'light');
    expect(screen.getByLabelText('theme').textContent).toBe('light');
    fire(THEME_STORAGE_KEY, null);
    expect(screen.getByLabelText('theme').textContent).toBe('dark');
  });

  it('useTheme throws outside ThemeProvider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useTheme())).toThrow('useTheme must be used within ThemeProvider');
  });
});
