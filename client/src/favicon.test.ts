import { describe, expect, it } from 'vitest';

import indexHtml from '../index.html?raw';

describe('application favicon', () => {
  it('publishes the PSD signal favicon', () => {
    const document = new DOMParser().parseFromString(indexHtml, 'text/html');
    const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');

    expect(favicon?.type).toBe('image/svg+xml');
    expect(favicon?.getAttribute('sizes')).toBe('any');
    expect(favicon?.getAttribute('href')).toBe(
      '/src/assets/logo/psd-signal-favicon.svg',
    );
  });
});
