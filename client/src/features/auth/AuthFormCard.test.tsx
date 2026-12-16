import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { AuthFormCard } from './AuthFormCard';

const motion = vi.hoisted(() => ({ reduced: false, present: true, attachRef: true, props: new Map<string, Record<string, unknown>>() }));
vi.mock('./AuthTransitionReflection', () => ({ AuthTransitionReflection: () => null }));
vi.mock('motion/react', async () => {
  const React = await import('react');
  return {
    useReducedMotion: () => motion.reduced,
    useIsPresent: () => motion.present,
    AnimatePresence: ({ children }: { children: ReactNode }) => children,
    m: { div: React.forwardRef<HTMLDivElement, Record<string, unknown>>((props, ref) => {
      motion.props.set(String(props.className), props);
      return React.createElement('div', {
        ref: motion.attachRef ? ref : null,
        className: props.className as string,
        style: props.style as React.CSSProperties,
        'aria-hidden': props['aria-hidden'] as boolean,
        'aria-busy': props['aria-busy'] as boolean,
      }, props.children as ReactNode);
    }) },
  };
});

function panelProps() { return motion.props.get('auth-form-panel')!; }
function complete(definition: string) { act(() => (panelProps().onAnimationComplete as (value: string) => void)(definition)); }
function card(view: 'login' | 'setup', switched = true, focusTarget = '#target') {
  return <AuthFormCard view={view} hasSwitched={switched} focusTarget={focusTarget}><input id="target" aria-label="target" /></AuthFormCard>;
}

describe('AuthFormCard motion lifecycle', () => {
  beforeEach(() => { motion.reduced = false; motion.present = true; motion.attachRef = true; motion.props.clear(); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('keeps the incoming form busy until entry completes, then focuses its input', () => {
    const { container } = render(card('setup'));
    const panel = container.querySelector('.auth-form-panel')!;
    expect(panel).toHaveAttribute('aria-busy', 'true');
    expect(panel).toHaveStyle({ pointerEvents: 'none' });
    complete('exit');
    expect(panel).toHaveAttribute('aria-busy', 'true');
    complete('visible');
    expect(panel).not.toHaveAttribute('aria-busy');
    expect(panel).toHaveStyle({ pointerEvents: 'auto' });
    expect(screen.getByRole('textbox')).toHaveFocus();
  });

  it('does not move focus for the initial form or for a missing target', () => {
    const { rerender } = render(card('login', false));
    complete('visible');
    expect(screen.getByRole('textbox')).not.toHaveFocus();
    rerender(card('setup', true, '#missing'));
    complete('visible');
    expect(screen.getByRole('textbox')).not.toHaveFocus();
  });

  it('blurs only focus inside the outgoing form and ignores late animation completions', () => {
    const { rerender, container } = render(card('login'));
    screen.getByRole('textbox').focus();
    motion.present = false;
    rerender(card('login', true, '#another-target'));
    expect(screen.getByRole('textbox', { hidden: true })).not.toHaveFocus();
    expect(container.querySelector('.auth-form-panel')).toHaveAttribute('aria-hidden', 'true');
    complete('visible');
    expect(container.querySelector('.auth-form-panel')).toHaveAttribute('aria-busy', 'true');
    motion.present = true;
    rerender(card('login'));
    motion.present = false;
    rerender(card('login', true, '#missing'));
    expect(document.body).toHaveFocus();
  });

  it('focuses immediately for reduced motion and tolerates a missing focus target', () => {
    motion.reduced = true;
    const { rerender, container } = render(card('setup'));
    expect(screen.getByRole('textbox')).toHaveFocus();
    expect(container.querySelector('.auth-form-panel')).not.toHaveAttribute('aria-busy');
    rerender(card('setup', true, '#missing'));
    const variants = panelProps().variants as { exit: (direction: number) => { transition: { duration: number } } };
    expect(variants.exit(1).transition.duration).toBe(0);
  });

  it('measures panel height and disconnects the observer on unmount', () => {
    let notify: ResizeObserverCallback;
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class { constructor(callback: ResizeObserverCallback) { notify = callback; } observe() {} disconnect = disconnect; });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(430);
    const { unmount } = render(card('setup'));
    act(() => notify([], {} as ResizeObserver));
    const scene = [...motion.props.entries()].find(([key]) => key.includes('auth-form-scene'))![1];
    expect(scene.animate).toEqual({ height: 430 });
    unmount();
    expect(disconnect).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it('sets the initial card height immediately and animates height only after switching forms', () => {
    const sceneProps = () => [...motion.props.entries()].find(([key]) => key.includes('auth-form-scene'))![1];
    const { rerender } = render(card('login', false));
    expect(sceneProps().transition).toMatchObject({ duration: 0 });

    rerender(card('setup'));
    expect(sceneProps().transition).toMatchObject({ duration: 1 });

    motion.reduced = true;
    rerender(card('login'));
    expect(sceneProps().transition).toMatchObject({ duration: 0 });
  });

  it('tolerates a detached panel ref', () => {
    motion.attachRef = false;
    render(card('login'));
    complete('visible');
    expect(screen.getByRole('textbox')).not.toHaveFocus();
  });

  it('uses opposing depth directions and a one-second entry with a gentle finish', () => {
    render(card('login'));
    const variants = panelProps().variants as {
      enter: (direction: number) => { rotateY: number; opacity: number };
      exit: (direction: number) => { rotateY: number; transition: { duration: number } };
      visible: { transition: { duration: number; delay: number } };
    };
    expect(variants.enter(1)).toMatchObject({ rotateY: 7, opacity: 0 });
    expect(variants.enter(-1).rotateY).toBe(-7);
    expect(variants.exit(1).rotateY).toBe(-6);
    expect(variants.exit(-1).transition.duration).toBe(0.5);
    expect(variants.visible.transition.duration + variants.visible.transition.delay).toBe(1);
  });
});
