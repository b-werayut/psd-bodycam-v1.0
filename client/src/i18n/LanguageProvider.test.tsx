import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from './LanguageProvider';
import { useLanguage } from './useLanguage';

function Probe() {
  const { language, setLanguage, toggleLanguage, t } = useLanguage();
  return (
    <div>
      <output aria-label="language">{language}</output>
      <output aria-label="text">{t('common.loading')}</output>
      <button type="button" onClick={() => setLanguage('en')}>
        English
      </button>
      <button type="button" onClick={toggleLanguage}>
        Toggle
      </button>
    </div>
  );
}

function renderProbe() {
  return render(
    <LanguageProvider>
      <Probe />
    </LanguageProvider>,
  );
}

describe('LanguageProvider', () => {
  it('defaults to Thai and sets html lang', () => {
    renderProbe();
    expect(screen.getByLabelText('language').textContent).toBe('th');
    expect(document.documentElement.lang).toBe('th');
  });

  it('setLanguage persists and updates html lang', () => {
    renderProbe();
    fireEvent.click(screen.getByRole('button', { name: 'English' }));

    expect(window.localStorage.getItem('bodycam.language')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByLabelText('language').textContent).toBe('en');
  });

  it('switches back via a storage event', () => {
    renderProbe();
    fireEvent.click(screen.getByRole('button', { name: 'English' }));

    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'bodycam.language', newValue: 'th' }),
      );
    });

    expect(screen.getByLabelText('language').textContent).toBe('th');
    expect(document.documentElement.lang).toBe('th');
  });

  it('reads the stored language', () => {
    window.localStorage.setItem('bodycam.language', 'en');
    renderProbe();
    expect(screen.getByLabelText('language').textContent).toBe('en');
  });

  it('toggles between Thai and English and translates accordingly', () => {
    renderProbe();
    fireEvent.click(screen.getByRole('button', { name: 'Toggle' }));
    expect(screen.getByLabelText('language').textContent).toBe('en');
    expect(screen.getByLabelText('text').textContent).toBe('Loading data');
    fireEvent.click(screen.getByRole('button', { name: 'Toggle' }));
    expect(screen.getByLabelText('language').textContent).toBe('th');
  });

  it('ignores storage events for other keys or unknown languages', () => {
    renderProbe();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'other', newValue: 'en' }));
      window.dispatchEvent(new StorageEvent('storage', { key: 'bodycam.language', newValue: 'fr' }));
    });
    expect(screen.getByLabelText('language').textContent).toBe('th');
  });

  describe('with unavailable storage', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('defaults to Thai when storage cannot be read', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('denied');
      });
      renderProbe();
      expect(screen.getByLabelText('language').textContent).toBe('th');
    });

    it('still switches language when storage cannot be written', () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('quota');
      });
      renderProbe();
      fireEvent.click(screen.getByRole('button', { name: 'English' }));
      expect(screen.getByLabelText('language').textContent).toBe('en');
    });

    it('useLanguage throws outside LanguageProvider', () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      expect(() => renderHook(() => useLanguage())).toThrow('useLanguage must be used within LanguageProvider');
    });
  });
});
