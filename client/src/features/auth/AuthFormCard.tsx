import { AnimatePresence, m, useIsPresent, useReducedMotion } from 'motion/react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { EASE } from '@/lib/motion';
import { AuthTransitionReflection } from './AuthTransitionReflection';

export type AuthFormView = 'login' | 'setup';

const TRANSITION_DURATION = 1;
const EXIT_DURATION = 0.5;
const ENTER_DELAY = 0.12;
const ENTER_EASE = [0.22, 0.8, 0.32, 1] as const;

function FormPanel({
  children,
  view,
  animateEntry,
  onHeight,
  focusTarget,
}: {
  children: ReactNode;
  view: AuthFormView;
  animateEntry: boolean;
  onHeight: (height: number) => void;
  focusTarget: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const isPresent = useIsPresent();
  const [ready, setReady] = useState(!animateEntry || Boolean(reducedMotion));

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    if (!isPresent) {
      if (document.activeElement instanceof HTMLElement && panel.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      return;
    }
    const measure = () => onHeight(panel.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    if (animateEntry && reducedMotion) panel.querySelector<HTMLElement>(focusTarget)?.focus({ preventScroll: true });
    return () => observer.disconnect();
  }, [animateEntry, focusTarget, isPresent, onHeight, reducedMotion]);

  return (
    <m.div
      ref={panelRef}
      className="auth-form-panel"
      aria-hidden={!isPresent || undefined}
      aria-busy={!ready || undefined}
      style={{ pointerEvents: isPresent && ready ? 'auto' : 'none' }}
      onAnimationComplete={(definition) => {
        if (definition !== 'visible' || !isPresent) return;
        setReady(true);
        if (animateEntry) panelRef.current?.querySelector<HTMLElement>(focusTarget)?.focus({ preventScroll: true });
      }}
      custom={view === 'setup' ? 1 : -1}
      initial={animateEntry && !reducedMotion ? 'enter' : false}
      animate="visible"
      exit="exit"
      variants={{
        enter: (direction: number) => ({
          y: 6, z: -100, rotateY: direction * 7, scale: 0.965, opacity: 0, filter: 'blur(8px)',
        }),
        visible: {
          y: 0, z: 0, rotateY: 0, scale: 1, opacity: 1, filter: 'blur(0px)',
          transition: animateEntry && !reducedMotion ? {
            duration: TRANSITION_DURATION - ENTER_DELAY,
            delay: ENTER_DELAY,
            ease: ENTER_EASE,
            opacity: { duration: 0.65, delay: ENTER_DELAY, ease: EASE.fade },
          } : { duration: 0 },
        },
        exit: (direction: number) => ({
          y: 3, z: -70, rotateY: direction * -6, scale: 0.97, opacity: 0, filter: 'blur(6px)',
          transition: { duration: reducedMotion ? 0 : EXIT_DURATION, ease: EASE.fade },
        }),
      }}
    >
      <section
        role="region"
        aria-labelledby={view === 'setup' ? 'setup-title' : 'login-title'}
        className="auth-glass-panel auth-glass-panel--clear auth-login-card auth-login-card--premium auth-login-card--thin-glass auth-form-card relative isolate min-w-0 w-full max-w-[430px] overflow-hidden rounded-2xl border backdrop-blur-2xl backdrop-saturate-150"
      >
        {children}
        <AuthTransitionReflection
          view={view}
          phase={isPresent ? (animateEntry ? 'enter' : null) : 'exit'}
          durationMs={(isPresent ? TRANSITION_DURATION : EXIT_DURATION) * 1000}
        />
      </section>
    </m.div>
  );
}

export function AuthFormCard({
  view,
  hasSwitched,
  focusTarget,
  children,
}: {
  view: AuthFormView;
  hasSwitched: boolean;
  focusTarget: string;
  children: ReactNode;
}) {
  const [height, setHeight] = useState(0);
  const reducedMotion = useReducedMotion();
  const panel = (
    <FormPanel key={view} view={view} animateEntry={hasSwitched} onHeight={setHeight} focusTarget={focusTarget}>
      {children}
    </FormPanel>
  );

  return (
    <m.div
      data-auth-view={view}
      className="auth-form-scene relative min-w-0 w-full max-w-[430px]"
      initial={false}
      animate={{ height: height || 'auto' }}
      transition={{ duration: hasSwitched && !reducedMotion ? TRANSITION_DURATION : 0, ease: ENTER_EASE }}
    >
      <m.div
        key={`shadow-${view}`}
        aria-hidden="true"
        className="auth-form-cast-shadow"
        initial={{ opacity: 0 }}
        animate={hasSwitched && !reducedMotion
          ? { opacity: [0, 0.12, 0], scaleX: [1, 0.94, 1], y: [0, 5, 0] }
          : { opacity: 0 }}
        transition={{ duration: TRANSITION_DURATION, times: [0, 0.4, 1], ease: EASE.inOut }}
      />
      {reducedMotion ? panel : (
        <AnimatePresence initial={false} mode="sync" custom={view === 'setup' ? 1 : -1}>
          {panel}
        </AnimatePresence>
      )}
    </m.div>
  );
}
