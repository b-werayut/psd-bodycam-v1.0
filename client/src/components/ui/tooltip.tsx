import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { tooltipPosition } from './tooltipPosition';

const OPEN_DELAY_MS = 400;
const CLOSE_DELAY_MS = 120;
const ANCHOR = '[data-tooltip]';

type OpenTooltip = { anchor: HTMLElement; text: string };

function isElement(target: EventTarget | null): target is Element {
  return target !== null && 'closest' in target;
}

function anchorOf(target: EventTarget | null): HTMLElement | null {
  return isElement(target) ? target.closest<HTMLElement>(ANCHOR) : null;
}

export function TooltipLayer({ root = document }: { root?: Document }) {
  const [open, setOpen] = useState<OpenTooltip | null>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const bubbleRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let hovered: HTMLElement | null = null;
    let pressed: HTMLElement | null = null;
    let openTimer: number | undefined;
    let closeTimer: number | undefined;

    function show(anchor: HTMLElement) {
      const text = anchor.dataset.tooltip;
      setOpen(text ? { anchor, text } : null);
    }

    function hide() {
      window.clearTimeout(openTimer);
      window.clearTimeout(closeTimer);
      hovered = null;
      setOpen(null);
    }

    function onPointerOver(event: PointerEvent) {
      if (event.pointerType === 'touch') return;
      const anchor = anchorOf(event.target);
      const onBubble = isElement(event.target) && bubbleRef.current?.contains(event.target);
      window.clearTimeout(closeTimer);
      if (onBubble || (anchor && anchor === hovered)) return;
      if (anchor !== pressed) pressed = null;
      window.clearTimeout(openTimer);
      if (!anchor || anchor === pressed) {
        if (hovered) closeTimer = window.setTimeout(hide, CLOSE_DELAY_MS);
        return;
      }
      const delay = hovered ? 0 : OPEN_DELAY_MS;
      hovered = anchor;
      openTimer = window.setTimeout(() => show(anchor), delay);
    }

    function onPointerDown(event: PointerEvent) {
      pressed = anchorOf(event.target);
      hide();
    }

    function onFocusIn(event: FocusEvent) {
      const anchor = anchorOf(event.target);
      if (anchor?.matches(':focus-visible')) show(anchor);
    }

    root.addEventListener('pointerover', onPointerOver);
    root.addEventListener('pointerdown', onPointerDown, true);
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', hide);
    root.addEventListener('keydown', hide, true);
    root.addEventListener('scroll', hide, true);
    return () => {
      hide();
      root.removeEventListener('pointerover', onPointerOver);
      root.removeEventListener('pointerdown', onPointerDown, true);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', hide);
      root.removeEventListener('keydown', hide, true);
      root.removeEventListener('scroll', hide, true);
    };
  }, [root]);

  useLayoutEffect(() => {
    if (!open || !bubbleRef.current) return;
    const { clientWidth: width, clientHeight: height } = root.documentElement;
    setPosition(tooltipPosition(open.anchor.getBoundingClientRect(), bubbleRef.current.getBoundingClientRect(), { width, height }));
  }, [open, root]);

  if (!open) return null;
  return createPortal(
    <div
      ref={bubbleRef}
      data-slot="tooltip"
      aria-hidden="true"
      style={position}
      className="pointer-events-auto fixed z-tooltip w-max max-w-72 rounded-md bg-foreground px-2 py-1 text-caption font-medium text-background shadow-md transition-none [overflow-wrap:anywhere] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-base"
    >
      {open.text}
    </div>,
    root.body,
  );
}
