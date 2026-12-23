import { describe, expect, it } from 'vitest';

import {
  DURATION,
  EASE,
  LAYOUT_TRANSITION,
  OFFSET,
  STAGGER,
  itemVariants,
  pageVariants,
  sidePanelSlide,
  staggerDelay,
  tileVariants,
} from './motion';

describe('motion tokens', () => {
  it('clamps the stagger delay between the first and the last step', () => {
    expect(staggerDelay(-3)).toBe(0);
    expect(staggerDelay(0)).toBe(0);
    expect(staggerDelay(2)).toBeCloseTo(2 * STAGGER.step);
    expect(staggerDelay(50)).toBeCloseTo(STAGGER.maxSteps * STAGGER.step);
  });

  it('shows a side panel at once when opening and hides it only after the slide when closing', () => {
    expect(sidePanelSlide(true)).not.toMatch(/invisible|visibility/);
    expect(sidePanelSlide(false)).toMatch(/^invisible /);
    expect(sidePanelSlide(false)).toContain('visibility_0s_320ms');
  });

  it('enters a page from below and settles in place', () => {
    expect(pageVariants.hidden).toEqual({ opacity: 0, y: OFFSET.page });
    expect(pageVariants.visible).toMatchObject({
      opacity: 1,
      y: 0,
      transition: { duration: DURATION.base, ease: EASE.out },
    });
  });

  it('scales tiles in and out', () => {
    expect(tileVariants.hidden).toEqual({ opacity: 0, scale: 0.94 });
    expect(tileVariants.exit).toMatchObject({
      opacity: 0,
      transition: { duration: DURATION.exit },
    });
    expect(LAYOUT_TRANSITION).toEqual({ duration: 0.38, ease: EASE.inOut });
  });

  it('staggers list items by their index', () => {
    const visible = itemVariants.visible as (index: number) => { transition: { delay: number } };
    expect(visible(3).transition.delay).toBeCloseTo(staggerDelay(3));
    expect(visible(3)).toMatchObject({ opacity: 1, y: 0 });
    expect(itemVariants.hidden).toEqual({ opacity: 0, y: OFFSET.item });
  });
});
