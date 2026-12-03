import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TalkWaveform } from './TalkWaveform';
import { WAVE_PUSH_EVERY_FRAMES } from './waveformLevels';

type FakeContext = {
  fillStyle: string;
  globalAlpha: number;
  clearRect: ReturnType<typeof vi.fn>;
  beginPath: ReturnType<typeof vi.fn>;
  rect: ReturnType<typeof vi.fn>;
  fill: ReturnType<typeof vi.fn>;
  roundRect?: ReturnType<typeof vi.fn>;
};

function fakeContext(withRoundRect: boolean): FakeContext {
  const ctx: FakeContext = {
    fillStyle: '',
    globalAlpha: 1,
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    fill: vi.fn(),
  };
  if (withRoundRect) ctx.roundRect = vi.fn();
  return ctx;
}

let callbacks: FrameRequestCallback[];
let requestFrame: ReturnType<typeof vi.fn>;
let cancelFrame: ReturnType<typeof vi.fn>;
let getContext: ReturnType<typeof vi.spyOn>;
let colors: string[];

function runFrames(count: number, startAt = 1000, stepMs = 16): void {
  for (let i = 0; i < count; i += 1) {
    const callback = callbacks[callbacks.length - 1];
    callback(startAt + i * stepMs);
  }
}

beforeEach(() => {
  callbacks = [];
  requestFrame = vi.fn((callback: FrameRequestCallback) => {
    callbacks.push(callback);
    return callbacks.length;
  });
  cancelFrame = vi.fn();
  vi.stubGlobal('requestAnimationFrame', requestFrame);
  vi.stubGlobal('cancelAnimationFrame', cancelFrame);
  vi.spyOn(performance, 'now').mockReturnValue(1000);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 30,
    height: 10,
  } as DOMRect);
  colors = [];
  let shade = 0;
  vi.spyOn(window, 'getComputedStyle').mockImplementation(() => {
    shade += 1;
    const color = `rgb(${shade}, 0, 0)`;
    colors.push(color);
    return { color } as CSSStyleDeclaration;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function useContext(ctx: FakeContext | null): void {
  getContext = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(ctx as never);
}

describe('TalkWaveform', () => {
  it('renders a decorative canvas and does not animate while inactive', () => {
    useContext(fakeContext(true));
    const { container } = render(<TalkWaveform active={false} muted={false} readLevel={() => 1} />);

    const canvas = container.querySelector('canvas');
    expect(canvas?.getAttribute('aria-hidden')).toBe('true');
    expect(canvas?.className).toBe('voice-pill__wave');
    expect(getContext).not.toHaveBeenCalled();
    expect(requestFrame).not.toHaveBeenCalled();
  });

  it('skips animation when the browser has no requestAnimationFrame', () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    useContext(fakeContext(true));

    render(<TalkWaveform active muted={false} readLevel={() => 1} />);

    expect(getContext).not.toHaveBeenCalled();
  });

  it('skips animation when the canvas has no 2d context', () => {
    useContext(null);

    render(<TalkWaveform active muted={false} readLevel={() => 1} />);

    expect(getContext).toHaveBeenCalledWith('2d');
    expect(requestFrame).not.toHaveBeenCalled();
  });

  it('draws rounded bars at the capped pixel ratio and stops drawing bars that scrolled off the left edge', () => {
    vi.stubGlobal('devicePixelRatio', 3);
    const ctx = fakeContext(true);
    useContext(ctx);
    const readLevel = vi.fn(() => 1);
    const { container } = render(<TalkWaveform active muted={false} readLevel={readLevel} />);
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;

    runFrames(WAVE_PUSH_EVERY_FRAMES);

    expect(canvas.width).toBe(60);
    expect(canvas.height).toBe(20);
    expect(ctx.clearRect).toHaveBeenLastCalledWith(0, 0, 60, 20);
    expect(ctx.roundRect).toHaveBeenCalledTimes(1);
    const [x, y, barWidth, barHeight, radius] = ctx.roundRect?.mock.calls[0] as number[];
    expect(x).toBe(54);
    expect(barWidth).toBe(4);
    expect(radius).toBe(2);
    expect(barHeight).toBeGreaterThan(4);
    expect(y).toBeCloseTo((20 - barHeight) / 2, 6);
    expect(ctx.fillStyle).toBe(colors[colors.length - 1]);
    expect(colors).toHaveLength(2);
    expect(ctx.globalAlpha).toBe(1);
    expect(readLevel).toHaveBeenCalledTimes(WAVE_PUSH_EVERY_FRAMES);
    expect(ctx.rect).not.toHaveBeenCalled();

    runFrames(WAVE_PUSH_EVERY_FRAMES * 15, 2000);
    ctx.roundRect?.mockClear();
    runFrames(1, 5000);

    expect(ctx.roundRect).toHaveBeenCalledTimes(10);
    expect(canvas.width).toBe(60);
  });

  it('falls back to plain rects at pixel ratio 1, draws the floor while muted, and cancels the frame on unmount', () => {
    vi.stubGlobal('devicePixelRatio', 0);
    const ctx = fakeContext(false);
    useContext(ctx);
    const readLevel = vi.fn(() => 1);
    const { container, rerender, unmount } = render(
      <TalkWaveform active muted readLevel={readLevel} />,
    );
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;

    runFrames(WAVE_PUSH_EVERY_FRAMES);

    expect(canvas.width).toBe(30);
    expect(canvas.height).toBe(10);
    expect(readLevel).not.toHaveBeenCalled();
    expect(ctx.rect).toHaveBeenCalledTimes(1);
    const [, , barWidth, barHeight] = ctx.rect.mock.calls[0] as number[];
    expect(barWidth).toBe(2);
    expect(barHeight).toBe(2);

    rerender(<TalkWaveform active muted={false} readLevel={readLevel} />);
    runFrames(1, 3000);
    expect(readLevel).toHaveBeenCalledTimes(1);

    const lastFrame = requestFrame.mock.results[requestFrame.mock.results.length - 1].value as number;
    unmount();

    expect(cancelFrame).toHaveBeenCalledWith(lastFrame);
  });
});
