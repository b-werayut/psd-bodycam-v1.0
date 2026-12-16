import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'motion/react';

import type { AuthFormView } from './AuthFormCard';

export function preloadAuthReflection() {
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    void import('./renderAuthReflection').catch(() => undefined);
  }
}

export function AuthTransitionReflection({
  view,
  phase,
  durationMs,
}: {
  view: AuthFormView;
  phase: 'enter' | 'exit' | null;
  durationMs: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const releaseContextRef = useRef<(() => void) | undefined>(undefined);
  const reducedMotion = useReducedMotion();

  useEffect(() => () => releaseContextRef.current?.(), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!phase || reducedMotion || !canvas) return;

    let cancelled = false;
    let dispose: (() => void) | undefined;
    const startedAt = performance.now();

    void import('./renderAuthReflection').then(({ renderAuthReflection }) => {
      if (!cancelled && performance.now() - startedAt < durationMs) {
        const reflection = renderAuthReflection(canvas, view === 'setup' ? 1 : -1, startedAt, durationMs);
        dispose = reflection?.dispose;
        releaseContextRef.current = reflection?.release;
      }
    }).catch(() => undefined);

    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [durationMs, phase, reducedMotion, view]);

  return reducedMotion ? null : <canvas ref={canvasRef} aria-hidden="true" className="auth-form-reflection" />;
}
