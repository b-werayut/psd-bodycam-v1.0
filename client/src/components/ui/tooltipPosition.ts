export type TooltipBox = { left: number; top: number; width: number; height: number };
export type TooltipSize = { width: number; height: number };

const GAP = 6;
const MARGIN = 8;

export function tooltipPosition(anchor: TooltipBox, bubble: TooltipSize, viewport: TooltipSize): { left: number; top: number } {
  const below = anchor.top + anchor.height + GAP;
  const fitsBelow = below + bubble.height + MARGIN <= viewport.height;
  const centered = anchor.left + anchor.width / 2 - bubble.width / 2;
  return {
    left: Math.max(MARGIN, Math.min(centered, viewport.width - bubble.width - MARGIN)),
    top: fitsBelow ? below : Math.max(MARGIN, anchor.top - bubble.height - GAP),
  };
}
