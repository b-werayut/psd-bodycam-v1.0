import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipLayer } from './tooltip';

const bubble = () => document.querySelector('[data-slot="tooltip"]');
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

function over(target: Element | Document, pointerType = 'mouse') {
  const event = new MouseEvent('pointerover', { bubbles: true });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  fireEvent(target, event);
}

function renderTools() {
  return render(
    <>
      <button type="button" aria-label="ดูสด" data-tooltip="ดูสด"><svg data-testid="live-icon" /></button>
      <button type="button" aria-label="แก้ไข" data-tooltip="แก้ไข" />
      <button type="button" aria-label="ไม่มีคำอธิบาย" data-tooltip="" />
      <p>ข้อความ</p>
      <TooltipLayer />
    </>,
  );
}

describe('TooltipLayer', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('names an icon control after a short pause and leaves the accessible name to the control', () => {
    renderTools();
    over(screen.getByTestId('live-icon'));
    wait(399);
    expect(bubble()).toBeNull();
    wait(1);
    expect(bubble()).toHaveTextContent('ดูสด');
    expect(bubble()).toHaveAttribute('aria-hidden', 'true');
  });

  it('stays while the pointer is on the control or on the bubble, and leaves shortly after', () => {
    renderTools();
    over(screen.getByTestId('live-icon'));
    wait(400);
    over(screen.getByText('ข้อความ'));
    wait(100);
    over(bubble()!);
    wait(500);
    expect(bubble()).toHaveTextContent('ดูสด');
    over(screen.getByRole('button', { name: 'ดูสด' }));
    wait(500);
    expect(bubble()).toHaveTextContent('ดูสด');
    over(document);
    wait(119);
    expect(bubble()).not.toBeNull();
    wait(1);
    expect(bubble()).toBeNull();
  });

  it('moves to the next control at once while one is open', () => {
    renderTools();
    over(screen.getByRole('button', { name: 'ดูสด' }));
    wait(400);
    over(screen.getByRole('button', { name: 'แก้ไข' }));
    wait(0);
    expect(bubble()).toHaveTextContent('แก้ไข');
  });

  it('fades in at its control and never slides over from another one', () => {
    renderTools();
    over(screen.getByRole('button', { name: 'ดูสด' }));
    wait(400);
    expect(bubble()).toHaveClass('motion-safe:animate-in', 'motion-safe:fade-in-0', 'transition-none');
  });

  it('does not open for a pointer that only passes by, a touch, or a control without text', () => {
    renderTools();
    over(screen.getByRole('button', { name: 'ดูสด' }));
    wait(200);
    over(screen.getByText('ข้อความ'));
    wait(1000);
    expect(bubble()).toBeNull();
    over(screen.getByRole('button', { name: 'ดูสด' }), 'touch');
    wait(1000);
    expect(bubble()).toBeNull();
    over(screen.getByRole('button', { name: 'ไม่มีคำอธิบาย' }));
    wait(1000);
    expect(bubble()).toBeNull();
    over(screen.getByText('ข้อความ'));
    wait(1000);
    expect(bubble()).toBeNull();
  });

  it('gets out of the way once the control is pressed, until the pointer has left it', () => {
    renderTools();
    const live = screen.getByRole('button', { name: 'ดูสด' });
    over(live);
    wait(400);
    fireEvent.pointerDown(live);
    expect(bubble()).toBeNull();
    over(screen.getByTestId('live-icon'));
    wait(1000);
    expect(bubble()).toBeNull();
    over(screen.getByText('ข้อความ'));
    over(live);
    wait(400);
    expect(bubble()).toHaveTextContent('ดูสด');
  });

  it('opens at once on keyboard focus and closes with Escape, blur or scrolling', () => {
    renderTools();
    const live = screen.getByRole('button', { name: 'ดูสด' });
    const focusVisible = vi.spyOn(live, 'matches').mockReturnValue(true);
    act(() => live.focus());
    expect(bubble()).toHaveTextContent('ดูสด');
    fireEvent.keyDown(live, { key: 'Escape' });
    expect(bubble()).toBeNull();
    act(() => live.blur());
    act(() => live.focus());
    expect(bubble()).not.toBeNull();
    fireEvent.scroll(document);
    expect(bubble()).toBeNull();
    act(() => live.blur());
    act(() => live.focus());
    act(() => live.blur());
    expect(bubble()).toBeNull();
    focusVisible.mockReturnValue(false);
    act(() => live.focus());
    expect(bubble()).toBeNull();
  });

  it('stops listening when it leaves the page', () => {
    const { unmount } = renderTools();
    const live = screen.getByRole('button', { name: 'ดูสด' });
    unmount();
    document.body.append(live);
    over(live);
    wait(1000);
    expect(bubble()).toBeNull();
    live.remove();
  });
});
