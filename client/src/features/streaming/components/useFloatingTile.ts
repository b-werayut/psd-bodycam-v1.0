import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { fitWindow, openWindow, type Frame } from '../wallGeometry';

export function useFloatingTile(expanded: boolean, slotNo: number) {
  const tile = useRef<HTMLElement>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [labelAt, setLabelAt] = useState<'top' | 'bottom'>('top');
  const gesture = useRef<{ start: Frame; x: number; y: number; resize: boolean; pointer: number } | null>(null);
  const floating = !!frame && !expanded;
  const grid = () => tile.current?.closest<HTMLElement>('.live-wall-grid');

  useLayoutEffect(() => { setFrame(null); }, [slotNo]);

  useLayoutEffect(() => {
    const container = grid();
    if (!floating || !container) return;
    const observer = new ResizeObserver(() => {
      const bounds = container.getBoundingClientRect();
      if (bounds.width && bounds.height) setFrame((prev) => prev && fitWindow(prev, bounds));
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [floating]);

  const toggle = () => {
    if (frame) return setFrame(null);
    const bounds = grid()?.getBoundingClientRect();
    const rect = tile.current?.getBoundingClientRect();
    if (!bounds || !rect) return;
    const opened = openWindow({
      width: rect.width, height: rect.height,
      x: rect.left - bounds.left, y: rect.top - bounds.top,
    }, bounds);
    setLabelAt(opened.labelAt);
    setFrame(opened.frame);
  };

  const handle = (resize: boolean) => !frame ? {} : ({
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0 || gesture.current) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      gesture.current = { start: frame, x: event.clientX, y: event.clientY, resize, pointer: event.pointerId };
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const drag = gesture.current;
      if (!drag || drag.pointer !== event.pointerId) return;
      const bounds = grid()?.getBoundingClientRect();
      if (!bounds) return;
      const { start } = drag;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      setFrame(fitWindow(drag.resize
        ? { ...start, width: Math.min(bounds.width - start.x, start.width + dx), height: Math.min(bounds.height - start.y, start.height + dy) }
        : { ...start, x: start.x + dx, y: start.y + dy }, bounds));
    },
    onLostPointerCapture() { gesture.current = null; },
    onPointerUp() { gesture.current = null; },
    onPointerCancel() { gesture.current = null; },
  });

  return {
    tile, floating, toggle, labelAt,
    style: frame && floating ? { left: frame.x, top: frame.y, width: frame.width, height: frame.height } : undefined,
    move: handle(false),
    resize: handle(true),
  };
}
