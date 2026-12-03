import { describe, expect, it } from 'vitest';

import { cameraMarkerIcon } from './cameraMarkerIcon';

describe('cameraMarkerIcon', () => {
  it('uses the online pin for an online camera and marks a selected one', () => {
    const html = String(cameraMarkerIcon({ state: 'online', stale: false, selected: true }).options.html);
    expect(html).toContain('data-state="online"');
    expect(html).toContain('data-selected');
    expect(html).not.toContain('data-stale');
    expect(html).toContain('bodycam-online');
  });

  it.each(['offline', 'unknown'] as const)('uses the offline pin for a %s camera and flags a stale fix', (state) => {
    const html = String(cameraMarkerIcon({ state, stale: true }).options.html);
    expect(html).toContain(`data-state="${state}"`);
    expect(html).toContain('data-stale');
    expect(html).not.toContain('data-selected');
    expect(html).toContain('bodycam-offline');
  });

  it('returns the same icon for the same look so markers are not redrawn', () => {
    const first = cameraMarkerIcon({ state: 'offline', stale: false });
    expect(cameraMarkerIcon({ state: 'offline', stale: false, selected: false })).toBe(first);
    expect(cameraMarkerIcon({ state: 'offline', stale: true })).not.toBe(first);
  });
});
