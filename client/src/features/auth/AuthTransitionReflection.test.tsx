import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthTransitionReflection, preloadAuthReflection } from './AuthTransitionReflection';

const state = vi.hoisted(() => ({ reduced: false, render: vi.fn() }));
vi.mock('motion/react', () => ({ useReducedMotion: () => state.reduced }));
vi.mock('./renderAuthReflection', () => ({ renderAuthReflection: state.render }));

async function settleImport() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); }); }

describe('AuthTransitionReflection', () => {
  beforeEach(() => { state.reduced = false; state.render.mockReset(); });
  afterEach(() => {
    vi.restoreAllMocks(); vi.resetModules();
    vi.doMock('./renderAuthReflection', () => ({ renderAuthReflection: state.render }));
  });

  it('skips all reflection work for reduced motion or an idle panel', async () => {
    state.reduced = true;
    const { container, rerender } = render(<AuthTransitionReflection view="login" phase="enter" durationMs={1000} />);
    expect(container.querySelector('canvas')).toBeNull();
    state.reduced = false;
    rerender(<AuthTransitionReflection view="login" phase={null} durationMs={1000} />);
    await settleImport();
    expect(container.querySelector('canvas')).toHaveAttribute('aria-hidden', 'true');
    expect(state.render).not.toHaveBeenCalled();
  });

  it('starts each phase in the correct direction and cleans up on phase change and unmount', async () => {
    const dispose = vi.fn(); const release = vi.fn();
    state.render.mockReturnValue({ dispose, release });
    const { rerender, unmount } = render(<AuthTransitionReflection view="setup" phase="enter" durationMs={1000} />);
    await settleImport();
    expect(state.render).toHaveBeenLastCalledWith(expect.any(HTMLCanvasElement), 1, expect.any(Number), 1000);
    rerender(<AuthTransitionReflection view="login" phase="exit" durationMs={500} />);
    await settleImport();
    expect(dispose).toHaveBeenCalledOnce();
    expect(state.render).toHaveBeenLastCalledWith(expect.any(HTMLCanvasElement), -1, expect.any(Number), 500);
    unmount();
    expect(dispose).toHaveBeenCalledTimes(2);
    expect(release).toHaveBeenCalledOnce();
  });

  it('handles unavailable WebGL without cleanup callbacks', async () => {
    const { unmount } = render(<AuthTransitionReflection view="login" phase="enter" durationMs={1000} />);
    await settleImport(); unmount();
    expect(state.render).toHaveBeenCalledOnce();
  });

  it('does not start a renderer after unmount or after the animation deadline', async () => {
    const { unmount } = render(<AuthTransitionReflection view="login" phase="enter" durationMs={1000} />);
    unmount(); await settleImport();
    expect(state.render).not.toHaveBeenCalled();
    render(<AuthTransitionReflection view="setup" phase="enter" durationMs={0} />);
    await settleImport();
    expect(state.render).not.toHaveBeenCalled();
  });

  it('ignores a failed optional import during preloading and animation', async () => {
    vi.doMock('./renderAuthReflection', () => { throw new Error('optional renderer unavailable'); });
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList);
    preloadAuthReflection();
    render(<AuthTransitionReflection view="login" phase="enter" durationMs={1000} />);
    await settleImport();
    expect(state.render).not.toHaveBeenCalled();
  });

  it('preloads the renderer only when motion is allowed', async () => {
    const matchMedia = vi.spyOn(window, 'matchMedia');
    matchMedia.mockReturnValue({ matches: true } as MediaQueryList);
    preloadAuthReflection();
    matchMedia.mockReturnValue({ matches: false } as MediaQueryList);
    preloadAuthReflection(); await settleImport();
    expect(state.render).not.toHaveBeenCalled();
  });
});
