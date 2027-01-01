import { describe, expect, it } from 'vitest';

import { tooltipPosition } from './tooltipPosition';

const viewport = { width: 400, height: 300 };
const bubble = { width: 100, height: 24 };

describe('tooltipPosition', () => {
  it('centres the bubble under its control', () => {
    expect(tooltipPosition({ left: 150, top: 40, width: 36, height: 36 }, bubble, viewport)).toEqual({ left: 118, top: 82 });
  });

  it('goes above when there is no room below', () => {
    expect(tooltipPosition({ left: 150, top: 260, width: 36, height: 36 }, bubble, viewport)).toEqual({ left: 118, top: 230 });
  });

  it.each([
    ['left', { left: 0, top: 40, width: 20, height: 20 }, 8],
    ['right', { left: 380, top: 40, width: 20, height: 20 }, 292],
  ])('stays inside the %s edge of the window', (_edge, anchor, left) => {
    expect(tooltipPosition(anchor, bubble, viewport).left).toBe(left);
  });

  it('never leaves the top of a window that is too short for it', () => {
    expect(tooltipPosition({ left: 150, top: 10, width: 36, height: 36 }, bubble, { width: 400, height: 60 }).top).toBe(8);
  });
});
