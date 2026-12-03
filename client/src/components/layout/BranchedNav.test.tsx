import { act, fireEvent, render, screen } from '@testing-library/react';
import { LayoutDashboard, Map, Video } from 'lucide-react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { th } from '@/i18n/locales/th';
import { translate } from '@/i18n/translate';
import { BranchedNav, type BranchedNavGroup } from './BranchedNav';
import { FOLDED_GROUPS_STORAGE_KEY } from './branchedNavRules';

const groups: BranchedNavGroup[] = [
  {
    id: 'overview',
    labelKey: 'navigation.group.overview',
    items: [{ labelKey: 'navigation.dashboard', icon: LayoutDashboard, group: 'overview', to: '/', permissions: [], end: true }],
  },
  {
    id: 'operations',
    labelKey: 'navigation.group.operations',
    items: [
      { labelKey: 'navigation.tracking', icon: Map, group: 'operations', to: '/tracking', permissions: [], end: true },
      { labelKey: 'navigation.playback', icon: Video, group: 'operations', permissions: [] },
    ],
  },
];

function renderNav(path: string, onNavigate = vi.fn()) {
  const view = render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[path]}>
        <BranchedNav groups={groups} rowHeight={40} onNavigate={onNavigate} />
      </MemoryRouter>
    </LanguageProvider>,
  );
  const marker = view.container.querySelector<HTMLSpanElement>('.branched-nav__marker');
  if (!marker) throw new Error('marker missing');
  return { ...view, marker };
}

function head(labelKey: 'navigation.group.overview' | 'navigation.group.operations') {
  return screen.getByRole('button', { name: th[labelKey] });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BranchedNav', () => {
  it('renders an item without a route as a disabled link', () => {
    renderNav('/');
    const disabled = screen.getByRole('link', {
      name: translate('th', 'navigation.itemUnavailable', { label: th['navigation.playback'] }),
    });
    expect(disabled).toHaveAttribute('aria-disabled', 'true');
    expect(disabled).toHaveAttribute('title', th['navigation.unavailable']);
  });

  it('folds and unfolds a group, remembering it and taking its links out of the tab order', () => {
    renderNav('/');
    const operations = head('navigation.group.operations');
    const tracking = screen.getByRole('link', { name: th['navigation.tracking'] });

    fireEvent.click(operations);
    expect(operations).toHaveAttribute('aria-expanded', 'false');
    expect(tracking).toHaveAttribute('tabindex', '-1');
    expect(JSON.parse(window.localStorage.getItem(FOLDED_GROUPS_STORAGE_KEY) ?? '[]')).toEqual(['operations']);

    fireEvent.click(operations);
    expect(operations).toHaveAttribute('aria-expanded', 'true');
    expect(tracking).not.toHaveAttribute('tabindex');
  });

  it('unfolds the active group even when it was stored as folded', () => {
    window.localStorage.setItem(FOLDED_GROUPS_STORAGE_KEY, '["operations"]');
    renderNav('/tracking');
    expect(head('navigation.group.operations')).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows the marker next to the active group, moves it on navigation and hides it when folded', () => {
    const onNavigate = vi.fn();
    const { marker } = renderNav('/tracking', onNavigate);
    expect(marker).toHaveAttribute('data-on');
    expect(marker.style.top).toBe('-8px');

    fireEvent.click(screen.getByRole('link', { name: th['navigation.dashboard'] }));
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(marker).toHaveAttribute('data-on');

    fireEvent.click(head('navigation.group.overview'));
    expect(marker).not.toHaveAttribute('data-on');
  });

  it('hides the marker when no group is active', () => {
    const { marker } = renderNav('/settings');
    expect(marker).not.toHaveAttribute('data-on');
    expect(marker.style.transition).toBe('');
  });

  it('re-places the marker on resizes after the first observation and stops observing on unmount', () => {
    const callbacks: ResizeObserverCallback[] = [];
    const disconnect = vi.fn();
    const observe = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          callbacks.push(callback);
        }
        observe = observe;
        unobserve() {}
        disconnect = disconnect;
      },
    );
    const { marker, unmount, container } = renderNav('/tracking');
    expect(observe).toHaveBeenCalledWith(container.querySelector('.branched-nav'));
    const callback = callbacks[callbacks.length - 1];
    const observer = {} as ResizeObserver;

    marker.style.top = '99px';
    act(() => callback([], observer));
    expect(marker.style.top).toBe('99px');
    act(() => callback([], observer));
    expect(marker.style.top).toBe('-8px');
    expect(marker.style.transition).toBe('');

    unmount();
    expect(disconnect).toHaveBeenCalled();
    expect(() => callback([], observer)).not.toThrow();
  });

  it('works where ResizeObserver is not available', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const { marker } = renderNav('/tracking');
    expect(marker).toHaveAttribute('data-on');
  });
});
