import { describe, expect, it } from 'vitest';
import { fitWindow, HOME, HOME_LABEL_HEIGHT, limitPan, openWindow, zoomAt } from './wallGeometry';

const size = { width: 400, height: 300 };

describe('live wall camera geometry', () => {
  it('zooms about the cursor and returns to the center at 1×', () => {
    const cursor = { x: 80, y: -40 };
    const first = zoomAt(HOME, 1, cursor, size, 4 / 3);
    expect(first).toEqual({ x: -80, y: 40, scale: 2 });
    expect(zoomAt(first, 1, cursor, size, 4 / 3)).toEqual({ x: -160, y: 80, scale: 3 });
    expect(zoomAt(first, -5, cursor, size, 4 / 3)).toEqual(HOME);
    expect(zoomAt(HOME, 9, cursor, size, 4 / 3).scale).toBe(8);
  });

  it('accounts for black bars when panning landscape or portrait video', () => {
    const pan = { x: 400, y: -300, scale: 2 };
    expect(limitPan(pan, size, 16 / 9)).toEqual({ x: 200, y: -75, scale: 2 });
    expect(limitPan(pan, size, 9 / 16)).toEqual({ x: 0, y: -150, scale: 2 });
  });

  it('keeps a floating window reachable when moving, shrinking or resizing the grid', () => {
    const frame = { width: 130, height: 60, x: -10, y: 300 };
    expect(fitWindow(frame, size)).toEqual({ width: 260, height: 174, x: 0, y: 126 });
    expect(fitWindow({ ...size, x: 50, y: 80 }, frame)).toEqual({ width: 130, height: 60, x: 0, y: 0 });
  });

  it.each([
    ['four screens, first row', { x: 8, y: 8, width: 432, height: 380 }, { width: 886, height: 782 }, 'top'],
    ['nine screens, last row', { x: 592, y: 523, width: 286, height: 251 }, { width: 886, height: 782 }, 'bottom'],
    ['sixteen screens, first row', { x: 8, y: 8, width: 213, height: 187 }, { width: 886, height: 782 }, 'top'],
    ['sixteen screens, last row', { x: 665, y: 587, width: 213, height: 187 }, { width: 886, height: 782 }, 'bottom'],
    ['one screen in a short browser window', { x: 8, y: 8, width: 870, height: 364 }, { width: 886, height: 380 }, 'top'],
  ] as const)('opens a floating window clear of the label left in its slot: %s', (_, slot, bounds, labelAt) => {
    const opened = openWindow(slot, bounds);
    const { frame } = opened;
    expect(opened.labelAt).toBe(labelAt);
    expect(fitWindow(frame, bounds)).toEqual(frame);
    if (labelAt === 'top') expect(frame.y).toBeGreaterThanOrEqual(slot.y + HOME_LABEL_HEIGHT);
    else expect(frame.y + frame.height).toBeLessThanOrEqual(slot.y + slot.height - HOME_LABEL_HEIGHT);
  });
});
