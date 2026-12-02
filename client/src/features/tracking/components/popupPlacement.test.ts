import { describe, expect, it } from 'vitest';

import { popupPlacement } from './popupPlacement';

describe('popup placement above the selected pin', () => {
  it.each([
    { x: 710, y: 100 },
    { x: 15, y: 500 },
    { x: 360, y: 350 },
  ])('keeps the card above the pin and within the horizontal viewport at $x,$y', (anchor) => {
    const card = { width: 257, height: 267 };
    const viewport = { width: 728, height: 664 };
    const placement = popupPlacement(anchor, card, viewport);
    const left = anchor.x - Math.round(card.width / 2) + placement.offsetX;
    const top = anchor.y + placement.offsetY - card.height;
    expect(left).toBeGreaterThanOrEqual(12);
    expect(top + card.height).toBeLessThan(anchor.y);
    expect(left + card.width).toBeLessThanOrEqual(viewport.width - 12);
  });

  it('does not flip the card below a pin near the top of a short viewport', () => {
    const placement = popupPlacement({ x: 195, y: 190 }, { width: 257, height: 267 }, { width: 390, height: 400 });
    expect(190 + placement.offsetY).toBeLessThan(190);
  });
});
