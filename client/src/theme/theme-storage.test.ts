import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  applyTheme,
  getSystemTheme,
  readStoredTheme,
  THEME_STORAGE_KEY,
  writeStoredTheme,
} from './theme-storage';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('theme-storage', () => {
  it('reads a stored theme and ignores unknown values', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    expect(readStoredTheme()).toBe('dark');
    window.localStorage.setItem(THEME_STORAGE_KEY, 'sepia');
    expect(readStoredTheme()).toBeNull();
  });

  it('treats unreadable storage as no stored theme', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(readStoredTheme()).toBeNull();
  });

  it('swallows a storage write failure', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => writeStoredTheme('dark')).not.toThrow();
  });

  it('falls back to light when matchMedia is unavailable', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(getSystemTheme()).toBe('light');
  });

  it('applies the theme to the document root', () => {
    applyTheme('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.theme).toBe('dark');
    applyTheme('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe('light');
  });

  describe('without a window or document', () => {
    it('reads nothing, writes nothing and reports light', () => {
      const setItem = vi.spyOn(Storage.prototype, 'setItem');
      vi.stubGlobal('window', undefined);
      expect(readStoredTheme()).toBeNull();
      writeStoredTheme('dark');
      expect(getSystemTheme()).toBe('light');
      vi.unstubAllGlobals();
      expect(setItem).not.toHaveBeenCalled();
    });

    it('applyTheme is a no-op', () => {
      const root = document.documentElement;
      root.dataset.theme = 'light';
      vi.stubGlobal('document', undefined);
      applyTheme('dark');
      vi.unstubAllGlobals();
      expect(root.dataset.theme).toBe('light');
    });
  });
});
