import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HorizontalScrollRegion } from './horizontal-scroll-region';

function setSize(element: HTMLElement, sizes: { scrollWidth: number; clientWidth: number; scrollLeft: number }) {
  for (const [key, value] of Object.entries(sizes)) {
    Object.defineProperty(element, key, { configurable: true, value });
  }
}

function fades(container: HTMLElement) {
  return {
    start: container.querySelector('[data-slot="scroll-fade-start"]') !== null,
    end: container.querySelector('[data-slot="scroll-fade-end"]') !== null,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('HorizontalScrollRegion', () => {
  it('shows fades on the sides that still have content and forwards scroll events', () => {
    const onScroll = vi.fn();
    const { container } = render(
      <HorizontalScrollRegion label="ตาราง" onScroll={onScroll}>
        <table />
      </HorizontalScrollRegion>,
    );
    const viewport = screen.getByLabelText('ตาราง');
    expect(viewport).toHaveAttribute('data-overflow', 'false');
    expect(viewport).not.toHaveAttribute('tabindex');

    setSize(viewport, { scrollWidth: 500, clientWidth: 200, scrollLeft: 0 });
    fireEvent(window, new Event('resize'));
    expect(viewport).toHaveAttribute('data-overflow', 'true');
    expect(viewport).toHaveAttribute('tabindex', '0');
    expect(fades(container)).toEqual({ start: false, end: true });

    setSize(viewport, { scrollWidth: 500, clientWidth: 200, scrollLeft: 150 });
    fireEvent.scroll(viewport);
    expect(fades(container)).toEqual({ start: true, end: true });

    setSize(viewport, { scrollWidth: 500, clientWidth: 200, scrollLeft: 300 });
    fireEvent.scroll(viewport);
    expect(fades(container)).toEqual({ start: true, end: false });
    expect(onScroll).toHaveBeenCalledTimes(2);

    setSize(viewport, { scrollWidth: 200, clientWidth: 200, scrollLeft: 0 });
    fireEvent.scroll(viewport);
    expect(viewport).toHaveAttribute('data-overflow', 'false');
    expect(fades(container)).toEqual({ start: false, end: false });
  });

  it('goes back to the first row when it shows other rows, not when the same rows refresh', () => {
    const region = (scrollKey: string, rows: string) => (
      <HorizontalScrollRegion label="ตาราง" scrollKey={scrollKey}>
        <p>{rows}</p>
      </HorizontalScrollRegion>
    );
    const { rerender } = render(region('page-1', 'ออนไลน์'));
    const viewport = screen.getByLabelText('ตาราง');
    viewport.scrollTo = vi.fn();

    rerender(region('page-1', 'ออฟไลน์'));
    expect(viewport.scrollTo).not.toHaveBeenCalled();

    rerender(region('page-2', 'ออฟไลน์'));
    expect(viewport.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0 });
  });

  it('leaves the end side bare when a pinned column already marks it', () => {
    const { container } = render(
      <HorizontalScrollRegion label="ตาราง" endFade={false}>
        <table />
      </HorizontalScrollRegion>,
    );
    const viewport = screen.getByLabelText('ตาราง');
    setSize(viewport, { scrollWidth: 500, clientWidth: 200, scrollLeft: 150 });
    fireEvent(window, new Event('resize'));
    expect(viewport).toHaveAttribute('data-overflow', 'true');
    expect(fades(container)).toEqual({ start: true, end: false });
  });

  it('reserves no scrollbar gutter beside the table', () => {
    render(<HorizontalScrollRegion label="ตาราง"><table /></HorizontalScrollRegion>);
    expect(screen.getByLabelText('ตาราง').className).not.toContain('scrollbar-gutter');
  });

  it('keeps a given tab index and works without ResizeObserver or children', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    render(<HorizontalScrollRegion label="ว่าง" tabIndex={-1} />);
    const viewport = screen.getByLabelText('ว่าง');
    expect(viewport).toHaveAttribute('tabindex', '-1');

    setSize(viewport, { scrollWidth: 500, clientWidth: 200, scrollLeft: 0 });
    fireEvent.scroll(viewport);
    expect(viewport).toHaveAttribute('data-overflow', 'true');
    expect(viewport).toHaveAttribute('tabindex', '-1');
  });

  it('observes the viewport and its first child for size changes', () => {
    const observed: Element[] = [];
    let notify: () => void = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          notify = callback;
        }
        observe(target: Element) {
          observed.push(target);
        }
        disconnect() {}
      },
    );
    const { unmount } = render(
      <HorizontalScrollRegion label="ตาราง">
        <div data-testid="content" />
      </HorizontalScrollRegion>,
    );
    const viewport = screen.getByLabelText('ตาราง');
    expect(observed).toEqual([viewport, screen.getByTestId('content')]);

    setSize(viewport, { scrollWidth: 500, clientWidth: 200, scrollLeft: 0 });
    fireEvent(window, new Event('resize'));
    act(() => notify());
    expect(viewport).toHaveAttribute('data-overflow', 'true');
    unmount();
  });
});
