import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { en } from '@/i18n/locales/en';
import { th } from '@/i18n/locales/th';
import { LanguageSwitcher } from './LanguageSwitcher';

function indicator(container: HTMLElement) {
  return container.querySelector('[data-slot="language-indicator"]');
}

describe('LanguageSwitcher', () => {
  it('switches to English and back, moving the indicator', () => {
    const { container } = render(
      <LanguageProvider>
        <LanguageSwitcher />
      </LanguageProvider>,
    );
    expect(indicator(container)).toHaveAttribute('data-surface', 'default');
    expect(indicator(container)).toHaveAttribute('data-language', 'th');
    expect(screen.getByRole('button', { name: th['language.thaiSelected'] })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: th['language.switchToEnglish'] }));
    expect(indicator(container)).toHaveAttribute('data-language', 'en');
    expect(indicator(container)).toHaveClass('translate-x-9');
    expect(screen.getByRole('button', { name: en['language.englishSelected'] })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: en['language.switchToThai'] }));
    expect(indicator(container)).toHaveAttribute('data-language', 'th');
  });

  it('passes the glass surface to the indicator', () => {
    const { container } = render(
      <LanguageProvider>
        <LanguageSwitcher surface="glass" />
      </LanguageProvider>,
    );
    expect(indicator(container)).toHaveAttribute('data-surface', 'glass');
  });
});
