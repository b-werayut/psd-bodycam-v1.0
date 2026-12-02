type Point = { x: number; y: number };
type Size = { width: number; height: number };

export const CAMERA_POPUP_OFFSET = 60;

export function popupPlacement(anchor: Point, card: Size, viewport: Size) {
  const margin = 12;
  const naturalLeft = anchor.x - Math.round(card.width / 2);
  const left = Math.max(margin, Math.min(naturalLeft, viewport.width - card.width - margin));
  const offsetX = left - naturalLeft;
  return { offsetX, offsetY: -CAMERA_POPUP_OFFSET };
}
