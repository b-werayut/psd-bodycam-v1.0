export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Frame = Point & Size;
export type Zoom = Point & { scale: number };

export const HOME: Zoom = { x: 0, y: 0, scale: 1 };
export const MAX_ZOOM = 8;
export const HOME_LABEL_HEIGHT = 40;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

export function fitWindow(frame: Frame, bounds: Size): Frame {
  const width = Math.min(bounds.width, Math.max(260, frame.width));
  const height = Math.min(bounds.height, Math.max(174, frame.height));
  return {
    width, height,
    x: clamp(frame.x, 0, bounds.width - width),
    y: clamp(frame.y, 0, bounds.height - height),
  };
}

export function openWindow(slot: Frame, bounds: Size): { frame: Frame; labelAt: 'top' | 'bottom' } {
  const roomBelowLabel = bounds.height - slot.y - HOME_LABEL_HEIGHT;
  const roomAboveLabel = slot.y + slot.height - HOME_LABEL_HEIGHT;
  const width = clamp(slot.width, 340, 600);
  const height = Math.min(width * 9 / 16 + 36, Math.max(roomBelowLabel, roomAboveLabel));
  const labelAt = height <= roomBelowLabel ? 'top' : 'bottom';
  const y = labelAt === 'top' ? slot.y + HOME_LABEL_HEIGHT : roomAboveLabel - height;
  return { labelAt, frame: fitWindow({ x: slot.x + 24, y, width, height }, bounds) };
}

export function limitPan(zoom: Zoom, viewport: Size, aspect: number): Zoom {
  const width = Math.min(viewport.width, viewport.height * aspect);
  const height = width / aspect;
  const dx = Math.max(0, (width * zoom.scale - viewport.width) / 2);
  const dy = Math.max(0, (height * zoom.scale - viewport.height) / 2);
  return { scale: zoom.scale, x: clamp(zoom.x, -dx, dx), y: clamp(zoom.y, -dy, dy) };
}

export function zoomAt(previous: Zoom, step: number, anchor: Point, viewport: Size, aspect: number): Zoom {
  const scale = clamp(previous.scale + step, 1, MAX_ZOOM);
  const ratio = scale / previous.scale;
  return limitPan({
    scale,
    x: anchor.x - (anchor.x - previous.x) * ratio,
    y: anchor.y - (anchor.y - previous.y) * ratio,
  }, viewport, aspect);
}
