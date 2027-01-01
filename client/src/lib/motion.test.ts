import { describe, expect, it } from 'vitest';

import { sidePanelSlide } from './motion';

describe('side panel slide', () => {
  it('shows a side panel at once when opening and hides it only after the slide when closing', () => {
    expect(sidePanelSlide(true)).not.toMatch(/invisible|visibility/);
    expect(sidePanelSlide(false)).toMatch(/^invisible /);
    expect(sidePanelSlide(false)).toContain('visibility_0s_var(--motion-slow)');
  });
});
